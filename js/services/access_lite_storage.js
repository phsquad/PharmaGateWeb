import { assertLiteSize, makeLiteTable } from '../domain/access_lite_table.js';
import { EdgeCaseGuard } from '../engine/edge_case_guard.js';
import { WebDBFEngine } from '../engine/dbf_engine.js';
import { SQLiteWasmService } from './sqlite_wasm_service.js';

export class AccessLiteStore {
    constructor(indexedDB=globalThis.indexedDB) {this.indexedDB=indexedDB;}

    open(){
        if(!this.connection)this.connection=new Promise((resolve,reject)=>{
            if(!this.indexedDB){reject(Error('Локальное хранилище Баз и Форм недоступно.'));return;}
            const request=this.indexedDB.open('pharmagate-access-lite',1);
            request.onupgradeneeded=()=>request.result.createObjectStore('tables',{keyPath:'id'});
            request.onsuccess=()=>{
                const db=request.result;
                db.onversionchange=()=>{db.close();this.connection=null;};
                resolve(db);
            };
            request.onerror=()=>reject(request.error);
        }).catch(error=>{this.connection=null;throw error;});
        return this.connection;
    }

    async list(){
        const db=await this.open();
        return new Promise((resolve,reject)=>{
            const tx=db.transaction('tables','readonly');
            const result=tx.objectStore('tables').getAll();
            tx.oncomplete=()=>resolve(result.result);
            tx.onabort=()=>reject(tx.error??Error('Не удалось прочитать таблицы.'));
        });
    }

    async save(tables){
        const db=await this.open();
        return new Promise((resolve,reject)=>{
            const tx=db.transaction('tables','readwrite');
            const store=tx.objectStore('tables');
            const saved=tables.map(table=>({...table,revision:table.revision+1}));
            let conflict;
            tables.forEach((table,i)=>{
                const current=store.get(table.id);
                current.onsuccess=()=>{
                    if((current.result?.revision??0)!==table.revision){
                        conflict=Error('Таблица изменена в другой вкладке. Откройте её заново из локального хранилища.');
                        tx.abort();
                        return;
                    }
                    store.put(saved[i]);
                };
            });
            tx.oncomplete=()=>resolve(saved);
            tx.onabort=()=>reject(conflict??tx.error??Error('Не удалось сохранить таблицы.'));
        });
    }
}

const quote=name=>'"'+name.replaceAll('"','""')+'"';
const sqlRows=(db,sql,params)=>db.exec(sql,params)[0]?.values??[];

function sqliteTable(db,name,source){
    const columns=sqlRows(db,'SELECT name,type FROM pragma_table_info(?)',[name]).map(([name,type])=>({name,type}));
    const identifier=quote(name);
    assertLiteSize(sqlRows(db,'SELECT count(*) FROM '+identifier)[0][0],columns.length);
    return makeLiteTable({name,source,columns,rows:sqlRows(db,'SELECT * FROM '+identifier)});
}

function excelTable(book,name,source,XLSX){
    const sheet=book.Sheets[name];
    const range=sheet['!ref']&&XLSX.utils.decode_range(sheet['!ref']);
    if(!range)throw Error('Лист «'+name+'» пуст.');
    assertLiteSize(range.e.r-range.s.r,range.e.c-range.s.c+1);
    const [header=[],...rows]=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null,blankrows:true});
    const columns=Array.from({length:range.e.c-range.s.c+1},(_,i)=>({
        name:String(header[i]??'').trim()||'Поле '+(i+1),
        type:rows.some(row=>row[i] instanceof Date)?'date':''
    }));
    const barcodeIndexes=columns.flatMap(({name},i)=>/ean|gtin|barcode|штрих.?код/i.test(name)?[i]:[]);
    for(const [index,row] of rows.entries())for(const i of barcodeIndexes){
        const cell=sheet[XLSX.utils.encode_cell({r:range.s.r+index+1,c:range.s.c+i})];
        if(typeof row[i]==='number')row[i]=/^\d+$/.test(cell?.w??'')?cell.w:String(row[i]);
    }
    return makeLiteTable({name,source,columns,rows:rows.filter(row=>row.some(value=>value!==null&&value!==''))});
}

export async function readLiteFile(file,{choose,accessWorker,XLSX=globalThis.XLSX}){
    EdgeCaseGuard.file(file);
    const ext=file.name.split('.').at(-1).toLowerCase();
    const buffer=await file.arrayBuffer();
    const source=file.name;
    if(ext==='dbf'){
        const {fields,records}=WebDBFEngine.readDBF(buffer);
        return [makeLiteTable({name:source.replace(/\.dbf$/i,''),source,columns:fields,rows:records})];
    }
    if(ext==='xlsx'){
        const book=XLSX.read(buffer,{type:'array',cellDates:true});
        const names=await choose(book.SheetNames);
        return names.map(name=>excelTable(book,name,source,XLSX));
    }
    if(ext==='mdb'||ext==='accdb'){
        const info=await accessWorker('inspect',buffer);
        const available=info.tables.filter(table=>!table.error&&table.columns.length);
        if(!available.length)throw Error(info.tables.find(table=>table.error)?.error??'В базе нет доступных локальных таблиц.');
        const names=await choose(available.map(table=>table.name));
        const drafts=[];
        for(const name of names){
            const table=available.find(item=>item.name===name);
            assertLiteSize(table.rowCount,table.columns.length);
            const rows=await accessWorker('read',buffer,name);
            if(rows.length!==table.rowCount)throw Error('Число записей Access не совпало с результатом инспекции.');
            drafts.push(makeLiteTable({name,source,columns:table.columns,rows}));
        }
        return drafts;
    }
    if(['sqlite','sqlite3','db'].includes(ext)){
        await SQLiteWasmService.initDatabase();
        if(!SQLiteWasmService.SQL)throw Error('Локальный SQLite WASM недоступен.');
        const db=new SQLiteWasmService.SQL.Database(new Uint8Array(buffer));
        try{
            const names=sqlRows(db,"SELECT name FROM sqlite_master WHERE type='table' AND substr(name,1,7)<>'sqlite_' ORDER BY name").flat();
            return (await choose(names)).map(name=>sqliteTable(db,name,source));
        }finally{db.close();}
    }
    throw Error('Выберите MDB, ACCDB, DBF, XLSX или базу SQLite.');
}

export async function readLiteErp(choose){
    const db=await SQLiteWasmService.initDatabase();
    if(!SQLiteWasmService.SQL)throw Error('Локальный SQLite WASM недоступен.');
    const native=sqlRows(db,"SELECT name FROM sqlite_master WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,14)<>'access_import_' ORDER BY name").flat();
    const imported=SQLiteWasmService.listAccessTables();
    const options=new Map(native.map(name=>[name,()=>sqliteTable(db,name,'SQLite Mini-ERP')]));
    for(const table of imported){
        const label=`Access · ${table.name} · ${table.sourceFile} (#${table.id})`;
        options.set(label,()=>{
            assertLiteSize(table.rowCount,table.columns.length);
            const rows=[];
            for(let offset=0;offset<table.rowCount;offset+=10000)
                rows.push(...SQLiteWasmService.readImportedAccessTable(table.id,{limit:10000,offset}).records);
            return makeLiteTable({name:table.name,source:`SQLite · ${table.sourceFile}`,columns:table.columns,rows});
        });
    }
    return (await choose([...options.keys()])).map(name=>options.get(name)());
}
