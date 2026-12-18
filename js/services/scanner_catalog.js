import { EdgeCaseGuard } from '../engine/edge_case_guard.js';
/** Local catalogue and opt-in public lookups. Only GTIN/EAN leaves the device. */
import { WebDBFEngine } from '../engine/dbf_engine.js';
import { UpdXmlImporter } from './upd_xml_importer.js';
import { AccessWasmDriver } from './access_wasm_driver.js';
import { SQLiteWasmService } from './sqlite_wasm_service.js';
import { RU_PHARMA_CATALOG, RU_BASE_SOURCE, RU_UNCONFIRMED } from '../data/ru_pharma_catalog.js';
import { registryMapping, registryProducts, searchProducts } from '../domain/scanner_registry.js';
import { PUBLIC_PROVIDERS, gatewayProviders, codeVariants, bounded } from './scanner_online.js';
import { mapProduct, suggestMapping, productKeys, lookupRows } from '../domain/scanner_engine.js';
import { parseCSV, decodeCsv } from '../engine/csv_engine.js';
export { parseCSV };
function matrixToRows(matrix) { const maps=matrix.slice(0,20).map(row=>Object.values(registryMapping(row.map(String))));const hasName=m=>m.includes('NAME')||m.includes('TRADE');let i=maps.findIndex(m=>hasName(m)&&m.some(k=>['EAN13','GTIN','BARCODE'].includes(k)));if(i<0)i=maps.findIndex(m=>hasName(m)&&m.some(k=>['INN','FORM','REGNO','FIRM'].includes(k)));if(i<0)i=maps.findIndex(hasName);const idx=Math.max(0,i);const headers=(matrix[idx]||[]).map((v,j)=>String(v??'').trim()||`Колонка ${j+1}`);EdgeCaseGuard.table(headers,[{}]);return matrix.slice(idx+1).filter(row=>row.some(v=>v!=null&&v!=='')).map(row=>Object.fromEntries(headers.map((h,j)=>[h,row[j]??'']))); }
export async function readCatalogFile(file,{encoding='auto',chooseTable=async names=>names[0]}={}) {
    EdgeCaseGuard.file(file);
    const ext=file.name.split('.').pop().toLowerCase(),buffer=await file.arrayBuffer();let rows;
    if(ext==='dbf') rows=WebDBFEngine.readDBF(buffer,encoding==='auto'?'auto':encoding).records;
    else if(ext==='xml')rows=UpdXmlImporter.parse(buffer).records;
    else if(['xlsx','xls'].includes(ext)){if(!globalThis.XLSX)throw Error('Локальный SheetJS не загружен');const wb=XLSX.read(buffer,{type:'array',cellDates:true});const name=wb.SheetNames.length===1?wb.SheetNames[0]:await chooseTable(wb.SheetNames);if(!name)throw Error('Отменено');rows=matrixToRows(XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:'',raw:true}));}
    else if(['mdb','accdb'].includes(ext)){const info=await AccessWasmDriver.inspectAccessDatabase(buffer);const name=await chooseTable(info.tables.filter(t=>!t.error).map(t=>t.name));if(!name)throw Error('Таблица не выбрана');rows=await AccessWasmDriver.readAccessTable(buffer,name);}
    else if(ext==='json'){const value=JSON.parse(new TextDecoder().decode(buffer));rows=Array.isArray(value)?value:value.LINES||value.ITEMS||value.PRODUCTS||value.records||value.items||value.products;}
    else if(ext==='csv'){rows=matrixToRows(parseCSV(decodeCsv(buffer,encoding)));}
    else throw Error('Формат не поддерживается');
    if(!Array.isArray(rows)||!rows.length||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Нет табличных записей');EdgeCaseGuard.table([...new Set(rows.slice(0,100).flatMap(Object.keys))],rows);return rows;
}
export class ScannerStore {
    constructor(name='pharmagate-scanner-v1'){this.promise=null;this.name=name;}
    db(){if(!this.promise)this.promise=new Promise((resolve,reject)=>{if(!globalThis.indexedDB)return reject(Error('IndexedDB недоступна'));const r=indexedDB.open(this.name,1);r.onupgradeneeded=()=>{r.result.createObjectStore('catalog');r.result.createObjectStore('cache');};r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();this.promise=null;};resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('IndexedDB заблокирована'));}).catch(e=>{this.promise=null;throw e;});return this.promise;}
    async run(store,mode,fn){const db=await this.db();return new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);let req;try{req=fn(tx.objectStore(store));}catch(e){reject(e);return;}tx.oncomplete=()=>resolve(req?.result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Ошибка IndexedDB'));});}
    get(store,key){return this.run(store,'readonly',s=>s.get(key));}
    put(store,key,value){return this.run(store,'readwrite',s=>s.put(value,key));}
    all(store){return this.run(store,'readonly',s=>s.getAll());}
    clear(store){return this.run(store,'readwrite',s=>s.clear());}
}
export class ScannerCatalog {
    constructor({store=new ScannerStore(),providers=PUBLIC_PROVIDERS,fetcher=globalThis.fetch?.bind(globalThis)}={}){this.store=store;this.providers=[...providers];this.fetcher=fetcher;this.rows=[];this.index=new Map();this.demo=[];this.seed=RU_PHARMA_CATALOG;this.seedIndex=new Map();for(const r of this.seed)for(const k of productKeys(r))this.seedIndex.set(k,r);this.gateways=[];}
    registerProvider(provider){if(!provider?.name||typeof provider.lookup!=='function')throw Error('Провайдеру требуются name и lookup');this.providers.push(provider);}
    rebuild(){this.index.clear();for(const r of this.rows)for(const key of productKeys(r)){const list=this.index.get(key)||[];list.push(r);this.index.set(key,list);}}
    async restore(){const groups=await this.store.all('catalog');this.rows=groups.flat();this.rebuild();return this.rows.length;}
    async import(rows,mapping,source){const products=rows.map(r=>({...mapProduct(r,mapping),catalogSource:source})).filter(r=>productKeys(r).length&&r.NAME);if(!products.length)throw Error('Нет строк с наименованием и корректным кодом');await this.store.put('catalog',source,products);this.rows=this.rows.filter(r=>r.catalogSource!==source).concat(products);this.rebuild();return {accepted:products.length,skipped:rows.length-products.length};}
    configureOnline(config){this.gateways=gatewayProviders(config);}
    async importRegistry(rows,mapping,source){const products=registryProducts(rows,mapping).map(p=>({...p,registryImport:true,catalogSource:source}));if(!products.length)throw Error('Нет строк с наименованием');await this.store.put('catalog',source,products);this.rows=this.rows.filter(r=>r.catalogSource!==source).concat(products);this.rebuild();return {accepted:products.length,withCode:products.filter(p=>!p.registryOnly).length,skipped:rows.length-products.length};}
    search(query,{current=[],limit=24}={}){let erp=[];if(String(query).trim().length>=2&&SQLiteWasmService.db){try{erp=SQLiteWasmService.searchProductsPaginated(query,Math.min(limit*3,100),0).records.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k.toUpperCase(),v])));}catch{/* ERP may be unavailable */}}return searchProducts([[this.rows.filter(r=>!r.registryImport),r=>'Локальная база · '+r.catalogSource],[current,'Открытый документ'],[erp,'Mini-ERP'],[this.rows.filter(r=>r.registryImport),r=>'Локальная база · '+r.catalogSource],[this.seed,RU_BASE_SOURCE]],query,limit);}
    async searchOnline(query,{signal}={}){if(!this.fetcher||String(query).trim().length<3||/^\d+$/.test(query))return [];const all=await Promise.allSettled(this.providers.filter(p=>p.search).map(p=>bounded(async s=>(await p.search(query,this.fetcher,s)).map(product=>({product,source:p.name+' · открытая база'})),6000,signal)));return all.flatMap(r=>r.status==='fulfilled'?r.value:[]).slice(0,24);}
    async clear(){await this.store.clear('catalog');this.rows=[];this.rebuild();this.demo=[];}
    async lookup(scan,{current=[],online=false,demo=false,signal}={}){
        signal?.throwIfAborted();
        const indexed=(this.index.get(scan.key)||[]);const primary=indexed.filter(r=>!r.registryImport);const local=primary.length?primary:indexed;if(demo){const r=lookupRows(this.demo,scan.key);if(r)return {product:r,source:'ДЕМО · учебная база'};return {product:{},source:'ДЕМО · неизвестный товар'};}
        if(local.length>1)return {product:{},source:`Локальная база: неоднозначно (${local.length})`,ambiguous:true};if(local.length)return {product:local[0],source:`Локальная база · ${local[0].catalogSource}`};
        const open=lookupRows(current,scan.key,{allowIdenticalProducts:true});if(open?.ambiguous)return {product:{},source:`Открытый документ: неоднозначно (${open.count})`,ambiguous:true};if(open)return {product:open,source:'Открытый документ'};
        if(scan.ean?.length===13&&!SQLiteWasmService.SQL){const row=SQLiteWasmService.lookupByEan13(scan.ean);if(row)return {product:Object.fromEntries(Object.entries(row).map(([k,v])=>[k.toUpperCase(),v])),source:'Mini-ERP · оперативная память'};}
        if(scan.gtin&&SQLiteWasmService.SQL&&SQLiteWasmService.db){try{const db=SQLiteWasmService.db;const stmt=db.prepare('SELECT * FROM products WHERE gtin = ? OR ean13 = ? LIMIT 2');try{stmt.bind([scan.gtin,scan.ean||(/^0\d{13}$/.test(scan.gtin)?scan.gtin.slice(1):scan.gtin)]);const hits=[];while(stmt.step())hits.push(stmt.getAsObject());if(hits.length>1)return {product:{},source:'SQLite Mini-ERP: неоднозначно',ambiguous:true};if(hits.length){const p=hits[0];return {product:Object.fromEntries(Object.entries(p).map(([k,v])=>[k.toUpperCase(),v])),source:'SQLite Mini-ERP'};}}finally{stmt.free();}}catch{/* fallback DB may not support query */}}
        const base=this.seedIndex.get(scan.key);if(base)return {product:base,source:RU_BASE_SOURCE};
        const reported=RU_UNCONFIRMED[scan.gtin?.replace(/^0/,'')];
        if(!scan.gtin)return {product:{},source:'Не найдено локально'};
        const code=scan.gtin;let cached;try{cached=await this.store.get('cache',code)||await this.store.get('cache',scan.ean||code);}catch{}if(!reported&&cached&&Date.now()-cached.at<7*86400000)return {...cached.result,source:cached.result.source+' · кэш'};
        const missing=source=>reported?{product:{...reported,NAME:reported.NAME+' (код не подтверждён)'},source:'Код сообщён пользователем · не подтверждён',ambiguous:true}:{product:{},source};
        if(!online||!this.fetcher)return missing('Не найдено локально · веб-поиск выключен');
        const jobs=[...this.providers,...this.gateways].flatMap(p=>(p.variants?codeVariants(scan):[scan.ean||scan.gtin]).map(c=>({p,c})));
        const found=await Promise.allSettled(jobs.map(({p,c})=>bounded(s=>p.lookup(c,this.fetcher,s),6500,signal)));
        signal?.throwIfAborted();
        const hits=found.flatMap((r,i)=>r.status==='fulfilled'&&r.value?.NAME?[{product:r.value,source:jobs[i].p.name+' · '+(jobs[i].p.sourceLabel||'открытая база (не подтверждает статус МДЛП)')}]:[]);
        if(hits.length){if(reported)return {product:{...reported,NAME:reported.NAME+' (код не подтверждён)'},source:'Код сообщён пользователем · веб-совпадения не подтверждены',ambiguous:true,alternatives:hits.map(h=>({NAME:h.product.NAME,source:h.source}))};const result=hits[0];const names=new Set(hits.map(h=>h.product.NAME.toLocaleLowerCase('ru').replace(/[^\p{L}\p{N}]+/gu,'')));if(names.size>1)return {product:{},source:'Веб-источники расходятся: '+[...new Set(hits.map(h=>h.source))].join('; '),ambiguous:true,alternatives:hits.map(h=>({NAME:h.product.NAME,source:h.source}))};result.alternatives=hits.slice(1).map(h=>({NAME:h.product.NAME,source:h.source}));try{await this.store.put('cache',code,{at:Date.now(),result});}catch{}return result;}
        return missing(found.some(r=>r.status==='rejected')?'Нет результата; часть источников недоступна':'Не найдено в открытых базах');
    }
}
export {ScannerCatalog as ScannerCatalogService};

// Separate IndexedDB store: agent ledger is not a pharmacy catalogue or SessionVault.
import { AGENT_COLUMNS, agentRows, agentIndex, agentNumbers, agentLayout, agentBonus, registryAgentNumbers } from '../domain/scanner_engine.js';
// 2026.3.5: placeholder addresses and endpoint-scoped, opt-in credential storage.
export const AGENT_DEFAULT_URL = 'https://google.com';
const AGENT_KEY_STORAGE = 'pg35_agent_key';
export function agentSavedURL(value){return typeof value==='string'&&value.trim()?value.trim():AGENT_DEFAULT_URL;}
export function agentShareURL(page,exec='',token='',target=null){
    const u=new URL(page);u.search='';u.hash='';u.searchParams.set('mode','agent');
    if(exec)u.searchParams.set('exec',agentBridgeURL(exec));
    if(target){const t=googleSheetTarget(target.url,target.sheet);u.searchParams.set('sheet',t.id);u.searchParams.set('tab',t.sheet);}
    if(!exec&&!target)throw Error('Укажите таблицу и вкладку или Apps Script /exec');
    if(token){if(!exec||typeof token!=='string'||token.length<24)throw Error('Для ссылки нужен Apps Script и AGENT_TOKEN от 24 символов');u.hash=new URLSearchParams({token}).toString();}
    return u.href;
}
export function agentInviteTarget(params){
    const id=params.get('sheet'),tab=params.get('tab');if(id===null&&tab===null)return null;
    if(!id||! /^[A-Za-z0-9_-]+$/.test(id)||id.length>200||id==='e')throw Error('В ссылке приглашения неверный идентификатор таблицы');
    const url='https://docs.google.com/spreadsheets/d/'+id+'/edit';const target=googleSheetTarget(url,tab??'Лист1');return {url,sheet:target.sheet};
}
function readAgentKey(storage,exec){
    try{const entry=JSON.parse(globalThis[storage].getItem(AGENT_KEY_STORAGE));return entry?.exec===exec&&typeof entry.token==='string'?entry.token:'';}catch{return '';}
}
export function loadAgentKey(value){
    let exec;try{exec=agentBridgeURL(value);}catch{return {token:'',remember:false};}
    const local=readAgentKey('localStorage',exec),session=readAgentKey('sessionStorage',exec),token=session||local;
    return {token,remember:Boolean(token&&local===token)};
}
export function persistAgentKey(value,token,remember=false){
    let exec;try{exec=agentBridgeURL(value);}catch{if(token)return false;}
    const entry=exec&&token?JSON.stringify({exec,token}):null;
    let ok=true;
    for(const [storage,keep] of [['sessionStorage',true],['localStorage',remember]]){
        try{const store=globalThis[storage];if(keep&&entry)store.setItem(AGENT_KEY_STORAGE,entry);else store.removeItem(AGENT_KEY_STORAGE);}catch{ok=false;}
    }
    return ok;
}
export function agentExportURL(value){
    if(agentSavedURL(value)===AGENT_DEFAULT_URL)throw Error('Укажите ссылку на Google Таблицу или CSV/XLSX вместо тестового адреса');
    const u=new URL(value);if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))throw Error('Требуется HTTPS');
    if(u.hostname==='docs.google.com'){
        const m=u.pathname.match(/^\/spreadsheets\/d\/([^/]+)(?:\/.*)?$/);
        if(m&&m[1]!=='e'){const gid=u.searchParams.get('gid')||new URLSearchParams(u.hash.slice(1)).get('gid');u.pathname=`/spreadsheets/d/${m[1]}/export`;u.search='?format=csv';if(gid)u.searchParams.set('gid',gid);u.hash='';}
    }return u.href;
}
export function agentBridgeURL(value){let u;try{u=new URL(value);}catch{}if(!u||u.origin!=='https://script.google.com'||u.username||u.password||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u.pathname))throw Error('Укажите HTTPS URL Apps Script /exec вместо тестового адреса');u.hash='';u.search='';return u.href;}
export function agentStore(key,value,dbName='pharmagate-agent-2026',extra=null,expectedRevision) {
    return new Promise((resolve,reject)=>{
        const req=indexedDB.open(dbName,1);
        req.onupgradeneeded=()=>req.result.createObjectStore('state');
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{
            const db=req.result;
            const tx=db.transaction('state',value===undefined?'readonly':'readwrite');
            const store=tx.objectStore('state');
            let failure,operation;
            const revisionKey='pg90_draft_revision';
            if(Array.isArray(key)&&value===undefined)operation=key.map(name=>store.get(name));
            else if(value===undefined)operation=store.get(key);
            else {
                const save=()=>{
                    operation=store.put(value,key);
                    for(const [name,v] of Object.entries(extra??{}))store.put(v,name);
                };
                if(expectedRevision===undefined)save();
                else{
                    const check=store.get(revisionKey);
                    check.onsuccess=()=>{
                        if((check.result??0)!==expectedRevision){
                            failure=Object.assign(Error('Ведомость изменена в другой вкладке. Откройте её заново перед записью.'),{code:'PG_DRAFT_CONFLICT'});
                            tx.abort();
                            return;
                        }
                        save();
                        store.put(expectedRevision+1,revisionKey);
                    };
                }
            }
            tx.oncomplete=()=>{db.close();resolve(Array.isArray(operation)?operation.map(op=>op.result):operation?.result);};
            tx.onabort=()=>{db.close();reject(failure||tx.error||Error('Не удалось записать ведомость'));};
        };
    });
}
export async function fetchAgentRegistry(url){
    const response=await fetch(agentExportURL(url),{cache:'no-store',signal:AbortSignal.timeout(25000)});if(!response.ok)throw Error('HTTP '+response.status);if(/text\/html/i.test(response.headers?.get?.('content-type')||''))throw Error('Получена HTML-страница вместо CSV/XLSX. Проверьте доступ к таблице и ссылку экспорта.');const buffer=await response.arrayBuffer();if(buffer.byteLength>25*1024*1024)throw Error('Реестр больше 25 МБ');
    const bytes=new Uint8Array(buffer);let matrix;
    if(bytes[0]===80&&bytes[1]===75||bytes[0]===208&&bytes[1]===207){if(!globalThis.XLSX)throw Error('Локальный SheetJS не загружен');const wb=XLSX.read(buffer,{type:'array'});matrix=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames.includes('Лист1')?'Лист1':wb.SheetNames[0]],{header:1,defval:'',raw:false});}
    else matrix=parseCSV(decodeCsv(buffer));const rows=agentRows(matrix);agentIndex(rows);return rows;
}
export async function pushAgentRegistry(url,token,rows){
    const response=await fetch(agentBridgeURL(url),{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({token,rows}),redirect:'follow',signal:AbortSignal.timeout(35000)});
    if(!response.ok)throw Error('HTTP '+response.status);const data=await response.json();if(!data.ok||!Array.isArray(data.rows))throw Error(data.error||'Нет подтверждения записи');agentIndex(data.rows);return data;
}
export function agentCSV(rows){const cell=v=>'"'+String(typeof v==='number'?v:/^\s*[=+\-@\t\r]/.test(String(v??''))?"'"+v:v??'').replaceAll('"','""')+'"';return '\uFEFF'+[AGENT_COLUMNS.map(cell).join(';'),...rows.map(r=>AGENT_COLUMNS.map(k=>cell(r[k])).join(';'))].join('\r\n');}

// 2026.3.7: official Google OAuth token model, optional and memory-only.
export const GOOGLE_SHEETS_CLIENT_ID = '191587868809-5gso2mbc6edfp54ec4ghmmd45dkncdfu.apps.googleusercontent.com';
export const GOOGLE_SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
export const GOOGLE_GIS_URL = 'https://accounts.google.com/gsi/client';
let gisLoading;
export function loadAgentGIS(){
    if(globalThis.google?.accounts?.oauth2?.initTokenClient)return Promise.resolve();
    if(!gisLoading)gisLoading=new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src=GOOGLE_GIS_URL;script.async=true;script.referrerPolicy='no-referrer';
        const finish=(error)=>{clearTimeout(timer);script.onload=script.onerror=null;if(error){script.remove();reject(error);}else resolve();};
        const timer=setTimeout(()=>finish(Error('Google Identity Services: время загрузки истекло. Проверьте сеть или используйте Apps Script.')),15000);
        script.onload=()=>finish(globalThis.google?.accounts?.oauth2?.initTokenClient?null:Error('Google Identity Services недоступен'));
        script.onerror=()=>finish(Error('Не удалось загрузить Google Identity Services. Проверьте интернет или используйте Apps Script.'));
        document.head.append(script);
    }).catch(e=>{gisLoading=undefined;throw e;});
    return gisLoading;
}
export function googleSheetTarget(value,name='Лист1'){
    let u;try{u=new URL(value);}catch{}
    if(u?.origin==='https://docs.google.com'&&(/\/pubhtml(?:\/|$)/.test(u.pathname)||/\/spreadsheets\/d\/e\//.test(u.pathname)))throw Error('Это опубликованная ссылка /pubhtml. Откройте исходную Google Таблицу и скопируйте ссылку /edit.');
    const m=u?.pathname.match(/^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if(!u||u.origin!=='https://docs.google.com'||u.username||u.password||!m||m[1]==='e')throw Error('Вставьте обычную ссылку https://docs.google.com/spreadsheets/d/…/edit');
    const sheet=String(name??'').trim();if(!sheet||sheet.length>100||/[\u0000-\u001f]/.test(sheet))throw Error('Введите имя вкладки Google Таблицы (до 100 символов)');
    const base=`https://sheets.googleapis.com/v4/spreadsheets/${m[1]}/values/`;
    const prefix="'"+sheet.replaceAll("'","''")+"'!";
    return {id:m[1],sheet,key:JSON.stringify(['google',m[1],sheet]),metaURL:`https://sheets.googleapis.com/v4/spreadsheets/${m[1]}?fields=spreadsheetId,properties(title)`,rowURL:(row,last=row)=>base+encodeURIComponent(prefix+'A'+row+':H'+last)+'?valueInputOption=USER_ENTERED',readURL:base+encodeURIComponent(prefix+'A1:H')+'?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING',appendURL:base+encodeURIComponent(prefix+'A:H')+':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',appendFrom:row=>base+encodeURIComponent(prefix+'A'+Math.max(1,row)+':H')+':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS'};
}
export function googleAgentRows(matrix){const rows=agentRows(matrix??[]);agentIndex(rows);return rows;}
export function googleAgentSnapshot(matrix){const layout=agentLayout(matrix??[]),rows=agentRows(matrix??[],layout);agentIndex(rows);return {rows,layout};}
export function planGoogleAgentAppend(existing,pending,layout={indices:AGENT_COLUMNS.map((_,i)=>i)}){
    if(!Array.isArray(pending)||pending.length>1000)throw Error('Отправляйте не более 1000 строк за раз');
    const seen=new Set(agentIndex(existing).keys()),accepted=[],acceptedIndexes=[],conflicts=new Set(),values=[];
    for(const [index,r] of pending.entries()){
        const nums=agentNumbers(r['Номер']);const bonus=agentBonus(r['Бонус']);
        if(!nums.length||!['Агент','ФИО','Препарат'].every(k=>String(r[k]??'').trim())||!/^\d{4}-\d{2}-\d{2}$/.test(String(r['Дата']))||String(r['Бонус']??'').trim()===''||!Number.isFinite(bonus)||bonus<0)throw Error('Некорректная строка визита: проверьте дату, номера, препарат, агента, ФИО и бонус');
        const duplicates=nums.filter(n=>seen.has(n));if(duplicates.length){duplicates.forEach(n=>conflicts.add(n));continue;}
        const row={...r,'Номер':nums.join(','),'Кол-во':nums.length,'Бонус':bonus};
        // USER_ENTERED: force every string to literal text (including QR lists, dates and formula-like comments).
        const cells=AGENT_COLUMNS.map(k=>{const v=row[k];if(typeof v==='number')return v;const text=String(v??'');if(text.length>20000)throw Error('Ячейка больше 20 000 символов');return text?"'"+text:'';});
        nums.forEach(n=>seen.add(n));accepted.push(row);acceptedIndexes.push(index);const ordered=Array(8).fill('');layout.indices.forEach((column,i)=>ordered[column]=cells[i]);values.push(ordered);
    }
    return {accepted,acceptedIndexes,conflicts:[...conflicts],values};
}
export class GoogleAgentSheets {
    #token='';#expires=0;#epoch=0;#timer;#fetcher;#onChange;#renewable=false;#renewing=null;#pushing=false;
    constructor({fetcher=globalThis.fetch?.bind(globalThis),onChange=()=>{}}={}){this.#fetcher=fetcher;this.#onChange=onChange;}
    get connected(){return Boolean(this.#token&&Date.now()<this.#expires);}
    clear(message='Вход не выполнен. Офлайн-ведомость доступна.'){
        this.#epoch++;this.#token='';this.#expires=0;this.#renewable=false;this.#renewing=null;clearTimeout(this.#timer);this.#onChange(message,false);
    }
    authorize(prompt='select_account'){
        const oauth=globalThis.google?.accounts?.oauth2;if(!oauth?.initTokenClient)return Promise.reject(Error('Google Identity Services ещё не загружен'));
        if(prompt==='select_account')this.clear('Открываем окно Google…');const epoch=this.#epoch;
        return new Promise((resolve,reject)=>{
            let settled=false;const finish=error=>{if(settled)return;settled=true;clearTimeout(timeout);if(error)reject(error);else resolve();};
            const timeout=setTimeout(()=>{if(epoch===this.#epoch)this.clear('Вход не завершён. Повторите попытку.');finish(Error('Google: время входа истекло'));},120000);
            try{
                const client=oauth.initTokenClient({client_id:GOOGLE_SHEETS_CLIENT_ID,scope:GOOGLE_SHEETS_SCOPE,include_granted_scopes:false,
                    callback:r=>{if(settled)return;if(epoch!==this.#epoch)return finish(Error('Вход отменён'));if(r.error||!r.access_token)return finish(Error(['popup_blocked_by_browser','popup_failed_to_open'].includes(r.error)?'Google: всплывающее окно заблокировано браузером. Разрешите popup и нажмите «Войти через Google».':'Google: доступ не предоставлен. Проверьте согласие и настройки OAuth.'));
                        if(!String(r.scope??'').split(/\s+/).includes(GOOGLE_SHEETS_SCOPE))return finish(Error('Google: не предоставлено разрешение на чтение и запись Sheets'));
                        const seconds=Number(r.expires_in);if(!Number.isFinite(seconds)||seconds<=10)return finish(Error('Google: некорректный срок действия ключа'));
                        clearTimeout(this.#timer);this.#token=r.access_token;this.#renewable=true;this.#expires=Date.now()+seconds*1000;this.#timer=setTimeout(()=>{if(epoch===this.#epoch){this.#token='';this.#onChange('Срок доступа Google истёк. При следующем запросе попробуем обновить токен.',false);}},Math.min(seconds*1000,2147483647));this.#timer?.unref?.();
                        this.#onChange('Google: доступ разрешён до '+new Date(this.#expires).toLocaleTimeString()+'. Обновите реестр.',true);finish();},
                    error_callback:r=>finish(Error(['popup_failed_to_open','popup_blocked_by_browser'].includes(r?.type)?'Google: всплывающее окно заблокировано. Разрешите его и повторите вход.':r?.type==='popup_closed'?'Google: окно входа закрыто.':'Google: не удалось открыть окно авторизации.'))});
                client.requestAccessToken({prompt});
            }catch{finish(Error('Google: не удалось запустить авторизацию. Проверьте OAuth Client ID и разрешённый origin.'));}
        });
    }
    get sessionVersion(){return this.#epoch;}
    get expiresIn(){return Math.max(0,Math.floor((this.#expires-Date.now())/1000));}
    async ensureAccess(){
        if(this.connected&&this.expiresIn>=60)return;
        if(!this.#renewable)throw Error('Войдите через Google для работы с таблицей');
        if(!this.#renewing){const epoch=this.#epoch;this.#renewing=(async()=>{
            try{await this.authorize('');}catch(e){
                if(epoch!==this.#epoch)throw e;
                if(globalThis.navigator?.userActivation?.isActive){await this.authorize('select_account');}
                else throw Error(e.message+' Нажмите «Войти через Google», затем повторите действие.');
            }
        })().finally(()=>{this.#renewing=null;});}
        await this.#renewing;
        if(!this.connected)throw Error('Google: токен не обновлён. Войдите снова.');
    }
    async #request(url,body,method=body?'POST':'GET',expectedEpoch=null){
        await this.ensureAccess();
        if(expectedEpoch!==null&&expectedEpoch!==this.#epoch)throw Error('Google: аккаунт или сеанс изменился. Обновите реестр перед записью.');
        const endpoint=new URL(url);if(endpoint.origin!=='https://sheets.googleapis.com'||!(endpoint.pathname==='/v4/spreadsheets'||endpoint.pathname.startsWith('/v4/spreadsheets/')))throw Error('Недопустимый адрес Google Sheets API');
        const token=this.#token,epoch=this.#epoch;let response;
        try{response=await this.#fetcher(url,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});}catch{throw Error('Google Sheets: сеть недоступна или превышено время запроса');}
        if(epoch!==this.#epoch)throw Error('Google: сеанс изменился во время запроса');
        if(response.status===401){this.clear('Google: доступ истёк или отозван. Войдите снова.');throw Object.assign(Error('Google Sheets HTTP 401: повторите вход'),{httpStatus:401});}
        if(!response.ok){const hints={400:'неверное имя вкладки или диапазон; проверьте точное название вкладки и формат таблицы',403:'нет прав редактора для записи или доступа к таблице; проверьте аккаунт, разрешения OAuth и включение Sheets API',404:'таблица не найдена или нет доступа',429:'лимит запросов; повторите позже'};let detail;try{detail=(await response.json())?.error;}catch{}if(epoch!==this.#epoch)throw Error('Google: сеанс изменился во время запроса');const reasons=[...(Array.isArray(detail?.errors)?detail.errors:[]),...(Array.isArray(detail?.details)?detail.details:[])].map(x=>String(x?.reason||''));const permissionDenied=response.status===403&&(!detail?.status||detail.status==='PERMISSION_DENIED')&&!reasons.some(r=>/quota|rate.?limit|accessNotConfigured|service_disabled|api.?key|billing|scope.?insufficient|insufficient.?scope/i.test(r));throw Object.assign(Error('Google Sheets HTTP '+response.status+': '+(hints[response.status]||'ошибка API')),{httpStatus:response.status,apiStatus:detail?.status,permissionDenied});}
        let data;try{data=await response.json();}catch{throw Error('Google Sheets: получен некорректный ответ API');}if(epoch!==this.#epoch)throw Error('Google: сеанс изменился во время запроса');return data;
    }
    // Reuse the scanner session. No Drive scope or separate token storage.
    async studioSheets(id, tables, readOnly=false) {
        if(!/^[A-Za-z0-9_-]+$/.test(id)) throw Error('Проверьте ссылку на книгу');
        await this.ensureAccess();
        const epoch=this.#epoch, base='https://sheets.googleapis.com/v4/spreadsheets/'+id;
        const request=(suffix,body)=>this.#request(base+suffix,body,body?'POST':'GET',epoch);
        const meta=await request('?fields=sheets(properties(sheetId,title))');
        const sheets=new Map(meta.sheets.map(s=>[s.properties.title,s.properties.sheetId]));
        const requests=[];
        for(const {title,header,rows} of tables){
            if(typeof title!=='string'||!title.trim()||title.length>100||/[\[\]:*?\/\\\x00-\x1f]/.test(title))
                throw Error('Укажите допустимое имя листа Google (до 100 символов).');
            let sheetId=sheets.get(title), values=[];
            if(sheetId==null){
                if(readOnly) throw Error('В этой книге пока нет копии настроек');
                sheetId=crypto.getRandomValues(new Uint32Array(1))[0]>>>1;
                requests.push({addSheet:{properties:{title,sheetId,gridProperties:{frozenRowCount:1,columnCount:Math.max(26,header.length),rowCount:Math.max(1000,rows.length+1)}}}});
            }else{
                const range="'"+title.replaceAll("'","''")+"'!"+(readOnly?'A:B':'1:1');
                values=(await request('/values/'+encodeURIComponent(range)+'?valueRenderOption=UNFORMATTED_VALUE')).values||[];
                if(values.length && JSON.stringify(values[0])!==JSON.stringify(header))
                    throw Error('Другие столбцы на листе «'+title+'». Проверьте заголовок.');
            }
            if(readOnly)return values.at(-1)?.[1];
            // Literal strings (including leading zeros and '=') must never become formulas.
            const cell=v=>({userEnteredValue:typeof v==='number'&&Number.isFinite(v)?{numberValue:v}:{stringValue:String(v??'')}});
            requests.push({appendCells:{sheetId,fields:'userEnteredValue',
                rows:(values.length?rows:[header,...rows]).map(row=>({values:row.map(cell)}))}});
        }
        // Headers, invoice summary and detail rows commit together.
        return request(':batchUpdate',{requests});
    }
    async snapshot(target){const data=await this.#request(target.readURL);if(!data||typeof data!=='object'||(!Array.isArray(data.values)&&!(data.values===undefined&&typeof data.range==='string')))throw Error('Google Sheets: неверная структура реестра');return googleAgentSnapshot(data.values);}
    async read(target){return (await this.snapshot(target)).rows;}
    // Metadata does not expose Drive editor capabilities under the existing Sheets-only scope.
    async metadata(target){const data=await this.#request(target.metaURL);if(data?.spreadsheetId!==target.id||typeof data.properties?.title!=='string')throw Error('Google: неверные метаданные таблицы');return data.properties.title;}
    async create(title,{onCreated=()=>{}}={}){
        if(this.#pushing)throw Error('Другая запись уже выполняется');this.#pushing=true;try{
        title=String(title??'').trim();if(!title||title.length>200||/[\u0000-\u001f]/.test(title))throw Error('Введите название таблицы (1–200 символов)');
        let data;try{data=await this.#request('https://sheets.googleapis.com/v4/spreadsheets',{properties:{title},sheets:[{properties:{title:'Лист1',gridProperties:{rowCount:1000,columnCount:8,frozenRowCount:1}}}]});}catch(e){throw Object.assign(Error(e.message+'. Таблица могла быть создана. Проверьте Google Диск перед повтором.'),{httpStatus:e.httpStatus,permissionDenied:e.permissionDenied});}
        if(!validSheetId42(data?.spreadsheetId))throw Error('Google не вернул ID новой таблицы. Проверьте Google Диск перед повтором.');
        const target=googleSheetTarget(sheetURL42(data.spreadsheetId),'Лист1');const name=typeof data.properties?.title==='string'?data.properties.title:title;
        const epoch=this.#epoch;
        try{await onCreated({target,title:name});const ack=await this.#request(target.rowURL(1),{majorDimension:'ROWS',values:[AGENT_COLUMNS.map(x=>"'"+x)]},'PUT',epoch);if(ack?.spreadsheetId!==target.id||ack.updatedRows!==1||ack.updatedCells!==8)throw Error('Заголовки не подтверждены');const snapshot=await this.snapshot(target);if(epoch!==this.#epoch)throw Error('Google: сеанс изменился после создания');if(snapshot.layout.fallback||snapshot.layout.headerRow!==1)throw Error('Заголовки не найдены после записи');return {target,title:name,rows:snapshot.rows};}
        catch(e){throw Object.assign(Error(e.message+'. Таблица уже создана: '+sheetURL42(target.id)+'. Проверьте A1:H1, не создавайте её повторно.'),{createdTarget:target,httpStatus:e.httpStatus,permissionDenied:e.permissionDenied});}
        }finally{this.#pushing=false;}
    }
    async updateAgentRow(target,original,changes,{beforeWrite=async()=>{}}={}){
        if(this.#pushing)throw Error('Другая запись уже выполняется');this.#pushing=true;
        const execute=async()=>{const {rows,layout}=await this.snapshot(target),epoch=this.#epoch;const plan=planGoogleRowEdit42(rows,layout,original,changes);if(!plan.changed)return {rows,changed:0};await beforeWrite();let ack;
            try{ack=await this.#request(target.rowURL(plan.row),{majorDimension:'ROWS',values:[plan.values]},'PUT',epoch);if(ack?.spreadsheetId!==target.id||ack.updatedRows!==1||!(ack.updatedCells>=plan.changed&&ack.updatedCells<=8))throw Error('Google не подтвердил точный объём изменения');}
            catch(e){throw Object.assign(Error(e.message+'. Изменение могло сохраниться. Сначала обновите реестр, не повторяйте запись.'),{uncertainWrite:true,httpStatus:e.httpStatus,permissionDenied:e.permissionDenied});}
            try{const fresh=await this.read(target);if(epoch!==this.#epoch)throw Error('Google: сеанс изменился после записи');return {rows:fresh,changed:plan.changed};}catch(e){return {rows:null,changed:plan.changed,refreshError:e.message};}
        };try{return await (globalThis.navigator?.locks?.request?navigator.locks.request('pg37:'+target.key,execute):execute());}finally{this.#pushing=false;}
    }
    async push(target,pending,{beforeWrite=async()=>{}}={}){
        if(this.#pushing)throw Error('Отправка уже выполняется');this.#pushing=true;
        const execute=async()=>{
            const {rows:before,layout}=await this.snapshot(target),epoch=this.#epoch,plan=planGoogleAgentAppend(before,pending,layout);
            if(layout.fallback&&!before.length&&pending.length)throw Error('Пустой лист: создайте 8 заголовков в A:H перед записью');
            if(!plan.values.length)return {rows:before,accepted:0,acceptedNumbers:[],acceptedIndexes:[],conflicts:plan.conflicts};
            await beforeWrite();let ack;try{ack=await this.#request(target.appendFrom(layout.headerRow),{majorDimension:'ROWS',values:plan.values},'POST',epoch);}catch(e){const error=Error(e.message+'. Запись могла состояться; ведомость сохранена. Сначала нажмите «Обновить из таблицы».');Object.assign(error,{uncertainWrite:true,httpStatus:e.httpStatus,apiStatus:e.apiStatus,permissionDenied:e.permissionDenied});throw error;}
            if(ack.spreadsheetId!==target.id||ack.updates?.updatedRows!==plan.values.length||![7,8].includes(ack.updates?.updatedColumns)||!(ack.updates?.updatedCells>=plan.values.length*7&&ack.updates?.updatedCells<=plan.values.length*8)){const error=Error('Google не подтвердил точный объём записи. Ведомость сохранена; сначала нажмите «Обновить из таблицы».');error.uncertainWrite=true;throw error;}
            const result={accepted:plan.accepted.length,acceptedIndexes:plan.acceptedIndexes,acceptedNumbers:plan.accepted.flatMap(r=>agentNumbers(r['Номер'])),conflicts:plan.conflicts};
            try{const fresh=await this.read(target);if(epoch!==this.#epoch)throw Error('Google: сеанс изменился после записи');return {...result,rows:fresh};}catch(e){return {...result,rows:null,refreshError:e.message};}
        };
        // Serialize cooperating tabs on this origin only; Sheets append has no cross-device compare-and-swap.
        try{return await (globalThis.navigator?.locks?.request?navigator.locks.request('pg37:'+target.key,execute):execute());}finally{this.#pushing=false;}
    }
}

// 2026.4.2: local, whitelisted sheet directory. No credentials or Drive scope.
export const SAVED_SHEETS_KEY='pg_saved_sheets_v1';
export const SHEET_ACCESS42=Object.freeze({unknown:'⚪ Доступ не проверен',read:'🔵 Чтение доступно · запись не проверена',editor:'🟢 Доступна · Редактор',readonly:'🟡 Только чтение',denied:'🔴 Не видна / Нет доступа'});
export function validSheetId42(id){return typeof id==='string'&&/^[A-Za-z0-9_-]{1,250}$/.test(id)&&id!=='e';}
export function sheetURL42(id){if(!validSheetId42(id))throw Error('Некорректный ID Google Таблицы');return 'https://docs.google.com/spreadsheets/d/'+id+'/edit';}
export function savedSheetEntry42(value){
    if(!value||!validSheetId42(value.spreadsheetId))return null;
    let target;try{target=googleSheetTarget(sheetURL42(value.spreadsheetId),value.sheetName);}catch{return null;}
    const title=typeof value.title==='string'?value.title.trim().slice(0,200):'';
    return {id:target.key,spreadsheetId:target.id,sheetName:target.sheet,title:title||target.id,accessStatus:Object.hasOwn(SHEET_ACCESS42,value.accessStatus)?value.accessStatus:'unknown',rowCount:Number.isSafeInteger(value.rowCount)&&value.rowCount>=0?value.rowCount:0,updatedAt:Number.isFinite(value.updatedAt)&&value.updatedAt>=0&&value.updatedAt<=8640000000000000?value.updatedAt:0};
}
export function normalizeSavedSheets42(values){const map=new Map();for(const raw of Array.isArray(values)?values:[]){const v=savedSheetEntry42(raw);if(v&&(!map.has(v.id)||v.updatedAt>map.get(v.id).updatedAt))map.set(v.id,v);}return [...map.values()];}
export function sheetAccessAfter42(previous,event,error){if(event==='write')return 'editor';if(event==='read')return ['editor','readonly'].includes(previous)?previous:'read';if(event==='error'&&error?.httpStatus===404)return 'denied';if(event==='error'&&error?.httpStatus===403&&error.permissionDenied)return 'denied';if(event==='write-error'&&error?.httpStatus===403&&error.permissionDenied)return 'readonly';if(event==='write-error'&&error?.httpStatus===404)return 'denied';return previous||'unknown';}
export function planGoogleRowEdit42(rows,layout,original,changes){
    if(layout.fallback)throw Error('Редактирование требует точных 8 заголовков в A:H');
    if(!original||!Number.isSafeInteger(original._sourceRow)||original._sourceRow<=layout.headerRow)throw Error('Нет исходного номера строки');
    const current=rows.find(r=>r._sourceRow===original._sourceRow);
    if(!current||AGENT_COLUMNS.some(k=>String(current[k]??'')!==String(original[k]??'')))throw Error('Строка изменена или перемещена в Google. Обновите реестр и повторите редактирование.');
    const index=agentIndex(rows),numbers=registryAgentNumbers(current['Номер']);if(!numbers.length||numbers.some(n=>index.get(n)?.length!==1))throw Error('Номер неоднозначен или повторяется в реестре. Исправьте дубли в Google Таблице.');
    if(!changes||typeof changes!=='object'||Array.isArray(changes))throw Error('Некорректные изменения');
    const allowed=['Препарат','Бонус','ФИО','Комментарии'];const values=Array(8).fill(null);let changed=0;
    for(const [k,v] of Object.entries(changes)){
        if(!allowed.includes(k)||!['string','number'].includes(typeof v))throw Error('Недопустимое поле редактирования');
        if(String(v).trim()===String(current[k]??'').trim())continue;
        const value=k==='Бонус'?agentBonus(v):String(v).trim();if(k!=='Комментарии'&&k!=='Бонус'&&!value)throw Error('Поле '+k+' не может быть пустым');if(k==='Бонус'&&(!Number.isFinite(value)||value<0||value>1e12))throw Error('Бонус вне допустимого диапазона');if(String(value).length>20000)throw Error('Ячейка больше 20 000 символов');
        if(String(value)===String(current[k]??''))continue;
        values[layout.indices[AGENT_COLUMNS.indexOf(k)]]=typeof value==='number'?value:value?"'"+value:'';changed++;
    }
    return {row:current._sourceRow,values,changed};
}
export function filterCloudRows42(rows,query,index=null){
    const q=String(query??'').trim().toLocaleLowerCase('ru');if(!q)return rows;
    let nums=[];try{nums=agentNumbers(q,{maxTotal:1000});}catch{}const matches=new Set();
    if(nums.length){const lookup=index||agentIndex(rows);for(const n of nums)for(const hit of lookup.get(n)||[])matches.add(hit.row);}
    return rows.filter(r=>matches.has(r)||['Номер','ФИО','Агент','Препарат'].some(k=>String(r[k]??'').toLocaleLowerCase('ru').includes(q)));
}
export function summarizeCloudRows42(rows){
    let packages=0,bonus=0,invalidBonus=0,quantityMismatch=0;const byAgent=new Map(),unique=new Set();
    for(const r of rows){const nums=registryAgentNumbers(r['Номер']),count=nums.length;nums.forEach(n=>unique.add(n));if(String(r['Кол-во']??'').trim()&&Number(r['Кол-во'])!==count)quantityMismatch++;
        let cents=0;try{const b=r['Бонус']===''||r['Бонус']==null?0:agentBonus(r['Бонус']);cents=Math.round(b*100);if(!Number.isSafeInteger(cents))throw Error('Бонус вне диапазона');}catch{invalidBonus++;cents=0;}
        packages+=count;bonus+=cents;const name=String(r['Агент']??'').trim()||'Не указан',key=name.toLocaleLowerCase('ru'),item=byAgent.get(key)||{name,packages:0,cents:0};item.packages+=count;item.cents+=cents;byAgent.set(key,item);
    }
    return {packages,unique:unique.size,bonus:bonus/100,invalidBonus,quantityMismatch,agents:[...byAgent.values()].map(({name,packages,cents})=>({name,packages,bonus:cents/100})).sort((a,b)=>b.packages-a.packages||a.name.localeCompare(b.name,'ru'))};
}

// A source-bound draft is parked atomically with the active draft, never silently retargeted.
export function planDraftSwitch42(activeRows,owner,parked,target){
    if(typeof target!=='string'||!target)throw Error('Источник ведомости не выбран');
    if(!Array.isArray(activeRows)||!Array.isArray(parked))throw Error('Повреждены черновики');
    const map=new Map();for(const entry of parked){if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||!Array.isArray(entry[1])||map.has(entry[0]))throw Error('Повреждён список отложенных ведомостей');if(entry[1].length){agentIndex(entry[1]);map.set(entry[0],entry[1]);}}
    if(activeRows.length){if(!owner)throw Error('Не определён исходный реестр ведомости');if(map.has(owner))throw Error('Найдены два черновика одного источника. Экспортируйте текущую ведомость перед сверкой.');if(owner===target)return {rows:activeRows,owner:target,parked:[...map]};map.set(owner,activeRows);}
    const rows=map.get(target)||[];map.delete(target);return {rows,owner:rows.length?target:null,parked:[...map]};
}
