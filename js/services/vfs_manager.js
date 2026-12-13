/** Local virtual filesystem. One IndexedDB transaction for tree and content writes. */
export const SYSTEM_FOLDERS=Object.freeze([{id:'root',name:'Файлы студии',parent:null},{id:'incoming',name:'Входящие накладные',parent:'root'},{id:'prices',name:'Прайс-листы сетей',parent:'root'},{id:'refusals',name:'Дефектура и отказы',parent:'root'},{id:'databases',name:'Базы Access / SQLite',parent:'root'},{id:'prints',name:'Готовые акты и печать',parent:'root'},{id:'trash',name:'Корзина',parent:'root'}].map(f=>Object.freeze({...f,kind:'folder',system:true,created:0,modified:0})));
const fixed=new Set(SYSTEM_FOLDERS.map(f=>f.id));
const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const validName=value=>{const s=String(value??'').trim();if(!s||s.length>240||/[\\/\x00-\x1f]/.test(s)||s==='.'||s==='..')throw Error('Недопустимое имя файла или папки');return s;};
export function isUnder(nodes,id,parent){const m=nodes instanceof Map?nodes:new Map(nodes.map(n=>[n.id,n]));const seen=new Set();while(id!=null&&!seen.has(id)){if(id===parent)return true;seen.add(id);id=m.get(id)?.parent;}return false;}
export function classifyFolder(name,type=''){const x=String(name).toLowerCase();if(type==='price'||/прайс|price|остат/.test(x))return 'prices';if(type==='otkaz'||/отказ|otkaz|дефект/.test(x))return 'refusals';if(/\.(mdb|accdb|sqlite3?|db)$/i.test(x)||type==='database')return 'databases';if(type==='print'||/\.(pdf|html)$/i.test(x))return 'prints';return 'incoming';}
function folder(m,id){const n=m.get(id);if(!n||n.kind!=='folder')throw Error('Папка не найдена');return n;}
function available(m,parent,name,except){if([...m.values()].some(n=>n.parent===parent&&n.id!==except&&n.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru')))throw Error('В папке уже есть объект с таким именем');}
function unique(m,parent,name){let n=name,i=2;const dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';while([...m.values()].some(x=>x.parent===parent&&x.name.toLocaleLowerCase('ru')===n.toLocaleLowerCase('ru')))n=stem.slice(0,200)+` (${i++})`+ext;return n;}
export function mutateTree(nodes,action){
    const m=new Map(nodes.map(n=>[n.id,{...n}])),changed=new Map(),deleted=[];const at=action.at??Date.now();const set=n=>{m.set(n.id,n);changed.set(n.id,n);return n;};
    const target=()=>{const n=m.get(action.id);if(!n||fixed.has(n.id))throw Error('Системный объект защищён');return n;};
    const dest=id=>{folder(m,id);if(isUnder(m,id,'trash'))throw Error('Нельзя записывать в корзину');return id;};
    let result;
    switch(action.type){
      case 'create':{const parent=dest(action.parent),name=validName(action.name);if(m.has(action.id))throw Error('Идентификатор уже существует');available(m,parent,name);result=set({id:action.id,parent,name,kind:'folder',created:at,modified:at});break;}
      case 'put':{const existing=m.get(action.id);if(existing){if(existing.kind!=='file'||fixed.has(existing.id)||isUnder(m,existing.id,'trash'))throw Error('Документ защищён или находится в корзине');result=set({...existing,modified:at,size:action.size,meta:{...existing.meta,...action.meta}});}else{const parent=dest(action.parent);result=set({id:action.id,parent,name:unique(m,parent,validName(action.name)),kind:'file',created:at,modified:at,size:action.size,tag:'',meta:action.meta||{}});}break;}
      case 'rename':{const n=target(),name=validName(action.name);available(m,n.parent,name,n.id);result=set({...n,name,modified:at});break;}
      case 'move':{const n=target(),parent=dest(action.parent);if(isUnder(m,parent,n.id))throw Error('Нельзя переместить папку в себя или потомка');available(m,parent,n.name,n.id);result=set({...n,parent,originalParent:null,modified:at});break;}
      case 'trash':{const n=target();if(isUnder(m,n.id,'trash'))throw Error('Объект уже в корзине');result=set({...n,parent:'trash',originalParent:n.parent,originalName:n.name,name:unique(m,'trash',n.name),modified:at});break;}
      case 'restore':{const n=target();if(n.parent!=='trash')throw Error('Выберите объект непосредственно в корзине');let parent=m.get(n.originalParent)?.kind==='folder'&&!isUnder(m,n.originalParent,'trash')?n.originalParent:'root';result=set({...n,parent,name:unique(m,parent,n.originalName||n.name),originalName:null,originalParent:null,modified:at});break;}
      case 'purge':{const n=target();if(!isUnder(m,n.id,'trash'))throw Error('Окончательное удаление только из корзины');for(const id of m.keys())if(isUnder(m,id,n.id))deleted.push(id);break;}
      case 'tag':{const n=target();if(!['','blue','green','amber','rose','violet'].includes(action.tag))throw Error('Неизвестный тег');result=set({...n,tag:action.tag,modified:at});break;}
      case 'meta':{const n=target();if(n.kind!=='file')throw Error('Не файл');result=set({...n,meta:{...n.meta,...action.meta},modified:at});break;}
      default:throw Error('Неизвестная операция');
    }
    return {changed:[...changed.values()],deleted,result};
}
const text=v=>String(v??'').toLocaleLowerCase('ru');
export function queryNodes(nodes,{parent='root',search='',sort='modified',direction=-1,tag='',status=''}={}){
    const q=text(search).trim();const key=n=>sort==='size'?n.size||0:sort==='network'?text(n.meta?.network):sort==='status'?text(n.meta?.status):sort==='type'?text(n.meta?.type||n.kind):sort==='name'?text(n.name):n.modified;
    return nodes.filter(n=>n.id!=='root'&&(q?(isUnder(nodes,parent,'trash')?isUnder(nodes,n.id,'trash'):!isUnder(nodes,n.id,'trash'))&&(text(n.name+' '+(n.meta?.network||'')+' '+(n.meta?.type||'')).includes(q)):n.parent===parent)&&(!tag||n.tag===tag)&&(!status||n.meta?.status===status)).sort((a,b)=>{if(a.kind!==b.kind)return a.kind==='folder'?-1:1;const x=key(a),y=key(b);return direction*(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'ru',{numeric:true}))||a.id.localeCompare(b.id);});
}
export class VFSManager {
    constructor({name='pharmagate-studio-vfs-v1',indexedDB=globalThis.indexedDB}={}){this.name=name;this.idb=indexedDB;this.promise=null;this.listeners=new Set();}
    subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
    db(){if(!this.promise)this.promise=new Promise((resolve,reject)=>{if(!this.idb){reject(Error('IndexedDB недоступна'));return;}const r=this.idb.open(this.name,1);r.onupgradeneeded=()=>{const d=r.result,n=d.createObjectStore('nodes',{keyPath:'id'});d.createObjectStore('bodies');SYSTEM_FOLDERS.forEach(f=>n.put(f));};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('База файлов заблокирована другой вкладкой'));r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();this.promise=null;};resolve(db);};}).catch(e=>{this.promise=null;throw e;});return this.promise;}
    async list(){const db=await this.db();return new Promise((resolve,reject)=>{const tx=db.transaction('nodes','readonly'),r=tx.objectStore('nodes').getAll();tx.oncomplete=()=>resolve(r.result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Не удалось прочитать VFS'));});}
    async get(id){const db=await this.db();return new Promise((resolve,reject)=>{const tx=db.transaction(['nodes','bodies'],'readonly'),n=tx.objectStore('nodes').get(id),b=tx.objectStore('bodies').get(id);tx.oncomplete=()=>resolve(n.result?{...n.result,body:b.result}:null);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Не удалось открыть файл'));});}
    // Consistent read of metadata and bodies, including trash. System nodes are recreated locally.
    async exportTree(){const db=await this.db();return new Promise((resolve,reject)=>{const tx=db.transaction(['nodes','bodies'],'readonly'),n=tx.objectStore('nodes').getAll(),b=tx.objectStore('bodies').getAll(),k=tx.objectStore('bodies').getAllKeys();tx.oncomplete=()=>{const bodies=new Map(k.result.map((key,i)=>[key,b.result[i]]));resolve(n.result.filter(x=>!fixed.has(x.id)).map(x=>({...x,body:bodies.get(x.id)})));};tx.onabort=tx.onerror=()=>reject(tx.error||Error('Не удалось прочитать VFS'));});}
    async importTree(entries,name,{registerRollback}={}){
        const source=new Map(entries.map(n=>[n.id,n]));if(source.size!==entries.length)throw Error('Повтор ID VFS');
        for(const n of entries){validName(n.name);if(fixed.has(n.id)||!['file','folder'].includes(n.kind)||n.kind==='file'&&!(n.body instanceof Blob))throw Error('Некорректный архив VFS');let id=n.parent;const seen=new Set([n.id]);while(!fixed.has(id)){if(seen.has(id)||source.get(id)?.kind!=='folder')throw Error('Цикл или отсутствующая папка VFS');seen.add(id);id=source.get(id).parent;}}
        const db=await this.db(),rootId=uid(),ids=new Map([...entries.map(n=>[n.id,uid()]),...SYSTEM_FOLDERS.map(n=>[n.id,n.id==='root'?rootId:uid()])]);
        await new Promise((resolve,reject)=>{const tx=db.transaction(['nodes','bodies'],'readwrite'),nodes=tx.objectStore('nodes'),bodies=tx.objectStore('bodies'),r=nodes.getAll();let failure;r.onsuccess=()=>{try{const m=new Map(r.result.map(n=>[n.id,n])),at=Date.now();nodes.add({id:rootId,parent:'root',name:unique(m,'root',validName(name)),kind:'folder',created:at,modified:at});for(const f of SYSTEM_FOLDERS.filter(f=>f.id!=='root'))nodes.add({id:ids.get(f.id),parent:rootId,name:f.name,kind:'folder',created:at,modified:at});for(const entry of entries){const {body,system,originalParent,...n}=entry;const node={...n,id:ids.get(n.id),parent:ids.get(n.parent),originalParent:ids.get(originalParent)||null};nodes.add(node);if(n.kind==='file')bodies.add(body,node.id);}}catch(e){failure=e;tx.abort();}};tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(failure||tx.error||Error('Не удалось импортировать дерево'));});
        if (registerRollback) registerRollback(async () => {
            await new Promise((resolve, reject) => {
                const tx = db.transaction(['nodes', 'bodies'], 'readwrite');
                const nodes = tx.objectStore('nodes'), bodies = tx.objectStore('bodies');
                for (const id of ids.values()) {
                    nodes.delete(id);
                    bodies.delete(id);
                }
                tx.oncomplete = resolve;
                tx.onabort = () => reject(tx.error || Error('Не удалось удалить незавершённый импорт VFS'));
            });
            for (const fn of this.listeners) try { fn({type:'rollbackImport'}, {id:rootId}); } catch (error) { console.error(error); }
        });
        for(const fn of this.listeners)try{fn({type:'importTree'},{id:rootId});}catch(e){console.error(e);}return rootId;
    }
    async change(action,body){const db=await this.db();const result=await new Promise((resolve,reject)=>{const tx=db.transaction(['nodes','bodies'],'readwrite'),n=tx.objectStore('nodes'),b=tx.objectStore('bodies'),r=n.getAll();let out,err; r.onsuccess=()=>{try{out=mutateTree(r.result,action);out.changed.forEach(x=>n.put(x));out.deleted.forEach(id=>{n.delete(id);b.delete(id);});if(action.type==='put')b.put(body,action.id);}catch(e){err=e;tx.abort();}};tx.oncomplete=()=>resolve(out.result);tx.onabort=tx.onerror=()=>reject(err||tx.error||Error('Ошибка записи IndexedDB'));});for(const fn of this.listeners)try{fn(action,result);}catch(e){console.error(e);}return result;}
    createFolder(parent,name){return this.change({type:'create',parent,name,id:uid()});}
    putFile(body,{id=uid(),name=body?.name,parent=classifyFolder(name),meta={}}={}){if(!(body instanceof Blob))throw Error('Ожидается Blob');return this.change({type:'put',id,name,parent,size:body.size,meta},body);}
    rename(id,name){return this.change({type:'rename',id,name});} move(id,parent){return this.change({type:'move',id,parent});} trash(id){return this.change({type:'trash',id});} restore(id){return this.change({type:'restore',id});} purge(id){return this.change({type:'purge',id});} tag(id,tag){return this.change({type:'tag',id,tag});} metadata(id,meta){return this.change({type:'meta',id,meta});}
}
