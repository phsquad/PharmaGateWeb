import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { inspectAccessHeader, createAccessReaderApi, AccessWasmDriver, inspectAccessDatabase } from '../js/services/access_wasm_driver.js';
import { accessSqlValue, accessText, makeAccessDbf, makeAccessWorkbook, selectAccessFormat } from '../js/services/access_transfer.js';
import { WebDBFEngine } from '../js/engine/dbf_engine.js';
import { SQLiteWasmService as SQL } from '../js/services/sqlite_wasm_service.js';
import { ColumnMapperModal } from '../js/ui/column_mapper_modal.js';

// Header-only fixtures validate dispatch, NOT the Jet/ACE page decoder.
function header(v = 1) {
    const buffer = new ArrayBuffer((v === 0 ? 2048 : 4096) * 3);
    const b = new Uint8Array(buffer); b[1] = 1; b.set(new TextEncoder().encode(v < 2 ? 'Standard Jet DB' : 'Standard ACE DB'), 4); b[20] = v;
    return buffer;
}
const c = (name, type = 'text') => ({name, type, size: 20, nullable: true});
const columns = [c('NAME'), c('PRICE', 'currency'), c('N', 'long'), c('Когда', 'datetime'), c('OK', 'boolean'), c('Пусто')];
const rows = [{ NAME: 'Лекарство', PRICE: '123.4500', N: 0, 'Когда': new Date('2026-04-03T11:25:00Z'), OK: false, 'Пусто': null }];
const table = { name: 'Прайс', columns, rowCount: rows.length };
function readerFor(tables, password = null) {
    return {
        getPassword: () => password,
        getTableNames: opts => opts.linkedTables ? ['External'] : Object.keys(tables),
        getTable: name => {
            const t = tables[name]; if (t.error) throw t.error;
            return { rowCount: 999, getColumns: () => t.columns, getData: () => t.rows };
        }
    };
}
const apiFor = reader => createAccessReaderApi(async () => ({openAccessReader: () => reader}));

test('Header: Jet3, Jet4, ACE12–17; проверка сигнатуры, размера и версии', () => {
    for (let v=0; v<=6; v++) { assert.equal(inspectAccessHeader(header(v)).version, v); assert.equal(inspectAccessHeader(header(v)).pageSize, v ? 4096 : 2048); }
    assert.throws(() => inspectAccessHeader(new ArrayBuffer(4)), { code: 'CORRUPT' });
    assert.throws(() => inspectAccessHeader(new ArrayBuffer(4096)), { code: 'FORMAT' });
    assert.throws(() => inspectAccessHeader(header().slice(0,-1)), { code: 'CORRUPT' });
    assert.throws(() => inspectAccessHeader(header(7)), { code: 'UNSUPPORTED' });
    assert(AccessWasmDriver.isAccessFile('FILE.ACCDB')); assert(AccessWasmDriver.isAccessFile('x.mDb')); assert(!AccessWasmDriver.isAccessFile('x.mdb.zip'));
});
test('Контракт инспекции: уникальные таблицы, системные исключены, число фактических записей, пустая схема данных', async () => {
    const api = apiFor(readerFor({ 'Прайс': {columns, rows}, 'Empty': {columns, rows:[]}, 'mSySObjects': {columns, rows}, 'USysX': {columns, rows}, '~tmp': {columns, rows} }));
    const result = await api.inspectAccessDatabase(header());
    assert.deepEqual(result.tables.map(t => [t.name,t.rowCount]), [['Прайс',1],['Empty',0]]);
    assert.equal(result.tables[1].columns.length, columns.length); assert.deepEqual(result.linkedTables,['External']);
});
test('Контракт чтения: null, false, 0, Date, binary, bigint и точное имя поля', async () => {
    const value = new Uint8Array([0,255]); const source = Object.fromEntries([...Object.entries(rows[0]), ['__proto__','safe'], ['binary',value], ['big',1234567890123456789n]]);
    const api=apiFor(readerFor({ X: {columns:[...columns,c('__proto__'),c('binary','binary'),c('big','bigint')],rows:[source]} }));
    const [out]=await api.readAccessTable(header(),'X');
    assert.equal(out.N,0); assert.equal(out.OK,false); assert.equal(out['Пусто'],null); assert.equal(out.PRICE,'123.4500');
    assert.equal(out['__proto__'],'safe'); assert(Object.hasOwn(out,'__proto__')); assert.equal(out.big,1234567890123456789n);
    assert.deepEqual(out.binary,value); assert.notStrictEqual(out.binary,value); assert.notStrictEqual(out['Когда'],rows[0]['Когда']);
    await assert.rejects(api.readAccessTable(header(),'External'), {code:'TABLE_NOT_FOUND'});
});
test('Контракт ошибок: защищённая база, неподдерживаемое шифрование, повреждённый каталог', async () => {
    await assert.rejects(apiFor(readerFor({},'pw')).inspectAccessDatabase(header()), {code:'PROTECTED'});
    const errorApi = message => createAccessReaderApi(async () => ({openAccessReader(){throw new Error(message);}}));
    await assert.rejects(errorApi('Wrong password').inspectAccessDatabase(header()), {code:'PROTECTED'});
    await assert.rejects(errorApi('Unsupported jet version').inspectAccessDatabase(header()), {code:'UNSUPPORTED'});
    await assert.rejects(errorApi('Unexpected page type').inspectAccessDatabase(header()), {code:'CORRUPT'});
});
test('Контракт: повреждение одной таблицы не выдаёт ноль; сложные поля недоступны для импорта', async () => {
    const api = apiFor(readerFor({ Bad:{error:new Error('bad page')}, Good:{columns,rows}, Complex:{columns:[c('Id','long'),c('Attachment','complex')],rows:[{Id:1,Attachment:5}]} }));
    const info = await api.inspectAccessDatabase(header(2));
    assert.equal(info.tables[0].rowCount,null); assert.equal(info.tables[0].errorCode,'CORRUPT');
    assert.equal(info.tables[1].rowCount,1); assert.equal(info.tables[2].rowCount,1); assert(info.tables[2].error);
    await assert.rejects(api.readAccessTable(header(2),'Complex'),{code:'UNSUPPORTED'});
    await assert.rejects(apiFor(readerFor({X:{columns:[c('missing')],rows:[{}]}})).readAccessTable(header(),'X'),{code:'CORRUPT'});
});
test('Реальный драйвер: повреждённый заголовок отклоняется до загрузки vendor', async () => {
    await assert.rejects(inspectAccessDatabase(new ArrayBuffer(0)),{code:'CORRUPT'});
});
test('FormatRegistry: накладная, прайс, дефектура, русский заголовок', () => {
    assert.equal(selectAccessFormat({name:'x',columns:[c('NAME'),c('NDOC'),c('PRICE')]},[], 'x.mdb').id,'nakl');
    assert.equal(selectAccessFormat({name:'x',columns:[c('name'),c('price')]},[], 'x.mdb').id,'price');
    assert.equal(selectAccessFormat({name:'x',columns:[c('DATEEXP'),c('PODR')]},[], 'x.accdb').id,'otkaz');
    assert.equal(selectAccessFormat({name:'Прайс',columns:[c('Наименование'),c('Цена')]},[], 'x.mdb').id,'price');
});
test('DBF: реальная запись и обратное чтение с CP1251, имена-алиасы, пустая таблица', () => {
    const {buffer,aliases}=makeAccessDbf(columns,rows);
    const parsed=WebDBFEngine.readDBF(buffer,'cp1251');
    assert.equal(parsed.records.length,1); assert.equal(parsed.records[0].NAME,'Лекарство'); assert.equal(parsed.records[0].PRICE,'123.4500'); assert.equal(parsed.records[0].N,0);
    assert.equal(parsed.records[0][aliases[3].dbf],'2026-04-03T11:25:00.000Z'); assert.equal(parsed.records[0].OK,false);
    const empty=WebDBFEngine.readDBF(makeAccessDbf(columns,[]).buffer,'cp1251'); assert.equal(empty.records.length,0); assert.equal(empty.fields.length,columns.length);
});
test('DBF: отказ от переполнения, бинарных данных, потери CP1251 и пробелов; уникальные имена', () => {
    for (const val of ['x'.repeat(255),'😀',' x','a\nb',new Uint8Array([1])]) assert.throws(()=>makeAccessDbf([c('X')],[{X:val}]));
    const result=makeAccessDbf([c('Русское имя'),c('COL0001'),c('name'),c('NAME')],[]); assert.equal(new Set(result.aliases.map(a=>a.dbf)).size,4); assert.equal(result.aliases[1].dbf,'COL0001');
});
test('XLSX контракт: сохранение точности, строк с формулами, даты, нуля, false, пустого листа', () => {
    const fake={utils:{book_new:()=>({}),aoa_to_sheet:a=>a,book_append_sheet:(b,s,n)=>Object.assign(b,{s,n})}};
    const cc=[...columns,c('Big'),c('F'),c('Bin')];
    const wb=makeAccessWorkbook(fake,'a/b',cc,[{...rows[0],Big:9007199254740991,F:'=2+2',Bin:new Uint8Array([1,255])}]);
    assert.equal(wb.n,'a_b'); assert.deepEqual(wb.s[0],cc.map(x=>x.name)); assert.deepEqual(wb.s[1],['Лекарство','123.4500',0,'2026-04-03T11:25:00.000Z',false,null,'9007199254740991','=2+2','0x01ff']);
    assert.equal(makeAccessWorkbook(fake,'Empty',columns,[]).s.length,1); assert.throws(()=>makeAccessWorkbook(fake,'X',[c('X')],[{X:'x'.repeat(32768)}]));
});

// Real SQLite engine (Node 22), with sql.js interface adapter only for this test.
function sqliteAdapter() {
    const db=new DatabaseSync(':memory:');
    return { db, run(sql,p=[]) { if(p.length) db.prepare(sql).run(...p); else db.exec(sql); }, exec(sql,p=[]) { const st=db.prepare(sql); st.setReturnArrays(true); const values=st.all(...p); return values.length ? [{values}] : []; }, prepare(sql) {const st=db.prepare(sql); return {run:p=>st.run(...p),free(){}};}, export:()=>new Uint8Array([1,2,3]) };
}
test('SQLite: реальные DDL/DML, транзакция, точные типы, BLOB, повторный импорт и пустая таблица', async () => {
    const original={db:SQL.db,SQL:SQL.SQL,save:SQL._saveDatabaseToIndexedDB};
    const adapter=sqliteAdapter(); SQL.db=adapter; SQL.SQL={}; let saved=0; SQL._saveDatabaseToIndexedDB=async buffer=>{saved++;assert.equal(buffer.byteLength,3);};
    try {
        adapter.run('CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT)'); adapter.run("INSERT INTO products VALUES (1,'original')");
        const cols=[...columns,c('blob','binary'),c('big','bigint')];
        const data=[{...rows[0],blob:new Uint8Array([0,255]),big:1234567890123456789n}];
        const t={name:'x"; DROP TABLE products;--',columns:cols,rowCount:1};
        const res=await SQL.importAccessTable('f.accdb',t,data); assert.equal(res.rowCount,1); assert(res.persisted);
        assert.equal(SQL.listAccessTables()[0].name,t.name); const r=SQL.readImportedAccessTable(res.id).records[0];
        assert.equal(r.NAME,'Лекарство'); assert.equal(r.PRICE,'123.4500'); assert.equal(r.N,0); assert.equal(r.OK,0); assert.equal(r['Пусто'],null); assert.deepEqual(r.blob,data[0].blob); assert.equal(r.big,'1234567890123456789');
        assert.equal(SQL.readImportedAccessTable(res.id,{query:'Лекарство'}).totalCount,1); assert.equal(SQL.readImportedAccessTable(res.id,{query:"' OR 1=1 --"}).totalCount,0);
        assert.equal(SQL.readImportedAccessTable(res.id,{offset:1}).records.length,0);
        const second=await SQL.importAccessTable('f.accdb',t,data); assert.notEqual(second.id,res.id);
        const empty=await SQL.importAccessTable('f.accdb',{...t,rowCount:0},[]); assert.equal(SQL.readImportedAccessTable(empty.id).totalCount,0);
        assert.equal(adapter.exec('SELECT name FROM products')[0].values[0][0],'original'); assert.equal(saved,3);
        await assert.rejects(SQL.importAccessTable('f.accdb',t,[{...data[0],NAME:{invalid:true}}])); assert.equal(SQL.listAccessTables().length,3); assert.equal(saved,3);
    } finally {adapter.db.close(); SQL.db=original.db; SQL.SQL=original.SQL; SQL._saveDatabaseToIndexedDB=original.save;}
});
test('SQLite: fallback отклоняется вместо ложного успеха; преобразование типов', async () => {
    const original={db:SQL.db,SQL:SQL.SQL}; SQL.db={}; SQL.SQL=null;
    try {await assert.rejects(SQL.importAccessTable('x',table,rows),/SQLite WASM/);} finally {SQL.db=original.db;SQL.SQL=original.SQL;}
    assert.equal(accessSqlValue(false),0); assert.equal(accessSqlValue(null),null); assert.equal(accessSqlValue(2n),'2'); assert.equal(accessText(new Uint8Array([255])),'0xff');
});

class Element {
    constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.open=false;this.disabled=false;this.textContent='';}
    append(...els){this.children.push(...els);} replaceChildren(...els){this.children=els;}
    showModal(){this.open=true;} close(){this.open=false;}
    querySelectorAll(tag){return this.children.flatMap(e=>[...(e.tagName===tag?[e]:[]),...e.querySelectorAll(tag)]);}
}
const ids=new Map(['accessExplorerModal','accessExplorerTables','accessExplorerStatus','accessExplorerFile','accessExplorerClose','winEditorFileBadge','profileSelect'].map(id=>[id,new Element('div')]));
ids.get('accessExplorerModal').append(ids.get('accessExplorerClose'),ids.get('accessExplorerTables'));
globalThis.document={addEventListener(){},getElementById:id=>ids.get(id)||null,createElement:tag=>new Element(tag)};
globalThis.window={TextDecoder: globalThis.TextDecoder};
const { PharmaGateWebOS }=await import('../js/app.js');
function appFor() {
    const app=Object.create(PharmaGateWebOS.prototype); app._showToast=()=>{}; app._runAccessWorker=async action=>action==='inspect'?{format:'Jet 4',tables:[{...table,name:'<img src=x>'},{name:'Bad',columns,rowCount:null,error:'Bad page'}],linkedTables:[]}:rows;
    app.records=[{original:true}]; return app;
}
test('loadFile перехватывает Access до общего Worker, создаёт проводник без изменения EDI', async()=>{
    const app=appFor(); app._parseFileInWorker=()=>assert.fail('wrong worker'); await app.loadFile({name:'f.ACCDB',arrayBuffer:async()=>header(2)});
    assert(ids.get('accessExplorerModal').open); assert.equal(ids.get('accessExplorerTables').children[0].children[0].textContent,'<img src=x>');
    assert.equal(ids.get('accessExplorerTables').children[0].querySelectorAll('button').length,4); assert(ids.get('accessExplorerTables').children[1].querySelectorAll('button').every(b=>b.disabled));
    assert.deepEqual(app.records,[{original:true}]); app._closeAccessExplorer(); assert.equal(app._accessSession,null);
});
test('EDI: отмена маппера возвращает проводник, подтверждение загружает выбранный формат', async()=>{
    const app=appFor(); await app.loadFile({name:'f.mdb',arrayBuffer:async()=>header()});
    const t=app._accessSession.info.tables[0]; const open=ColumnMapperModal.open;
    try {
        ColumnMapperModal.open=async args=>{assert.equal(args.preserveMissing,true);assert(!ids.get('accessExplorerModal').open);return null;};
        await app._accessTableAction(t,'edi'); assert(ids.get('accessExplorerModal').open); assert.deepEqual(app.records,[{original:true}]);
        ColumnMapperModal.open=async()=>[{NAME:'Лекарство',PRICE:'123.4500'}]; app.history={clear(){app.cleared=true;}};app.setFormatDriver=d=>app.driver=d;app._hideFormatHint=()=>{};app._revalidateDocument=()=>{};app.openApp=id=>app.opened=id;
        await app._accessTableAction(t,'edi'); assert.equal(app.driver.id,'price'); assert.equal(app.records[0].NAME,'Лекарство'); assert(app.cleared); assert.equal(app.opened,'winEditor'); assert(!ids.get('accessExplorerModal').open);
    } finally {ColumnMapperModal.open=open;app._closeAccessExplorer();}
});
test('DOM ID, SubsystemKernel, Module2, PWA и локальная сборка',()=>{
    const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');const html=read('index.html'),sw=read('sw.js'),app=read('js/app.js');
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
    for(const id of ['accessExplorerModal','accessExplorerTables','accessExplorerClose','erpAccessTableSelect','gridQuickFilters','gridFontSizeSwitcher','issuesListContainer'])assert(ids.includes(id));
    assert.match(sw,/pharmagate-pwa-v2026\.2\.20/);for(const path of ['js/engine/subsystem_kernel.js','js/services/access_wasm_driver.js','js/services/access_transfer.js','js/workers/access_worker.js','js/vendor/access_reader.bundle.js'])assert(sw.includes(`'./${path}'`));
    assert.match(app,/SubsystemKernel/);assert.match(read('tools/access-build/build.mjs'),/platform: 'browser'/);assert.doesNotMatch(read('js/services/access_wasm_driver.js'),/initMdbTools|mdbtools-wasm|fetch\(/);
});
