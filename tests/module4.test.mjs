import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { schemaTemplate, byteMeter, enrichEanRow, parseWizardScan, wizardPrice } from '../js/domain/editor_tools.js';
import { getNaklSchema, getPriceSchema } from '../js/domain/models.js';
import { ProfileManager } from '../js/domain/network_profiles.js';
import { JNVLP_REGIONAL_REGISTRY } from '../js/domain/jnvlp_regions.js';
import { DbfDoctorEngine } from '../js/engine/dbf_doctor_engine.js';
import { GS1BarcodeValidator } from '../js/engine/pharma_math.js';
import { WebDBFEngine } from '../js/engine/dbf_engine.js';
import { HistoryManager } from '../js/engine/history_manager.js';
import { GridController } from '../js/ui/grid_controller.js';
import { FormatRegistry } from '../js/domain/formats/format_registry.js';
import { ReconcilerService as Reconcile } from '../js/services/reconciler_service.js';
import { SQLiteWasmService as SQL, classifyConsoleSql } from '../js/services/sqlite_wasm_service.js';
import { UniversalImporter } from '../js/services/universal_importer.js';
const ids = new Map();
function el(value='') { return {value,children:[],dataset:{},listeners:{},classList:{toggle(){},contains(){return false;}},appendChild(x){this.children.push(x);},replaceChildren(...x){this.children=x;},addEventListener(k,f){this.listeners[k]=f;},textContent:'',innerHTML:''}; }
globalThis.document = {addEventListener(){},getElementById:id=>ids.get(id)||null,createElement:()=>el()};
globalThis.localStorage = {getItem:()=>null,setItem(){}};
globalThis.window = {};
const { PharmaGateWebOS } = await import('../js/app.js');
const proto = PharmaGateWebOS.prototype;
const ean='460700356001'+GS1BarcodeValidator.calculateModulo10('460700356001');
const gtin='0'+ean;
const product={name:'Препарат',firm:'Завод',cntr:'Германия',nds:0};
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

// Adapter drives a real SQLite engine. It mirrors only the sql.js methods used
// by the console; WASM/IndexedDB browser acceptance is separate.
function realAdapter() {
    const engine = new DatabaseSync(':memory:');
    return {engine,
        run(sql,params=[]) { if(params.length) engine.prepare(sql).run(...params); else engine.exec(sql); },
        exec(sql,params=[]) { const st=engine.prepare(sql); st.setReturnArrays(true); const columns=st.columns().map(c=>c.name); const values=st.all(...params); return columns.length?[{columns,values}]:[]; },
        prepare(sql) {
            const st=engine.prepare(sql);st.setReturnArrays(true);let iter,current,params=[];
            return {bind(p){params=p;},getColumnNames(){return st.columns().map(c=>c.name);},step(){iter??=st.iterate(...params);const r=iter.next();current=r.value;return !r.done;},get(){return current;},getAsObject(){return Object.fromEntries(st.columns().map((c,i)=>[c.name,current[i]]));},run(p){st.run(...p);},free(){iter?.return();}};
        },getRowsModified(){return engine.prepare('SELECT changes() AS n').get().n;},export(){return new Uint8Array([1,2,3]);}
    };
}
async function usingSql(fn){ const old={db:SQL.db,SQL:SQL.SQL,save:SQL._saveDatabaseToIndexedDB};const db=realAdapter();SQL.db=db;SQL.SQL={};let saves=0;SQL._saveDatabaseToIndexedDB=async()=>{saves++;};try{SQL._createTables();await fn(db,()=>saves);}finally{db.engine.close();SQL.db=old.db;SQL.SQL=old.SQL;SQL._saveDatabaseToIndexedDB=old.save;} }

test('Templates: canonical NAKL, PRICE, profile field descriptors; no shared mutable fields',()=>{
    for(const key of ['neofarm','katren','stolichki']){const t=schemaTemplate(key);assert.equal(t.driverId,'nakl');assert.equal(t.profileKey,key);assert.deepEqual(t.schema.fields.map(({name,type,length,decimal})=>({name,type,length,decimal})),ProfileManager.getDbfFields(key,getNaklSchema()));}
    assert.deepEqual(schemaTemplate('price').schema,getPriceSchema());assert.equal(schemaTemplate('price').schema.fields.length,11);
    const t=schemaTemplate('stolichki');t.schema.fields[0].length=2;assert.notEqual(schemaTemplate('stolichki').schema.fields[0].length,2);assert.throws(()=>schemaTemplate('bad'));
});
test('Byte meter thresholds 69/70/95/96/120; real encoded and numeric formatted lengths',()=>{
    for(const [n,tone] of [[0,'green'],[69,'green'],[70,'yellow'],[95,'yellow'],[96,'red'],[120,'red']]){const m=byteMeter({maxActualLength:n},100);assert.equal(m.tone,tone);assert.equal(m.width,Math.min(n,100));assert.equal(m.percent,n);}
    const schema={fields:[{name:'T',type:'C',length:4},{name:'N',type:'N',length:3,decimal:2}]};
    const report=DbfDoctorEngine.analyzeSchemaVsData(schema,[{T:'Абвгд',N:1}]);assert.equal(report[0].maxActualLength,5);assert.equal(report[0].status,'OVERFLOW');assert.equal(report[1].maxActualLength,4);assert.equal(report[1].status,'OVERFLOW');
    assert.equal(DbfDoctorEngine.analyzeSchemaVsData(schema,[{T:'Абвгд ',N:1}],'cp1251')[0].maxActualLength,5);
});
test('Designer confirmation: cancellation leaves schema/records, draft is isolated and rendered',()=>{
    const tbody=el();ids.set('schemaDesignerTableBody',tbody);const app=Object.assign(Object.create(proto),{schema:getNaklSchema(),records:[{NAME:'<img src=x>'}],driver:FormatRegistry.getById('nakl'),activeProfileKey:'neofarm'});
    const previous=app.schema;globalThis.confirm=()=>false;assert.equal(app._loadSchemaTemplate('price'),false);assert.equal(app.schema,previous);assert.equal(app._schemaTemplateDraft,undefined);
    globalThis.confirm=()=>true;assert.equal(app._loadSchemaTemplate('price'),true);assert.equal(app.schema,previous);assert.equal(app._designerSchema().name,'price');assert.match(tbody.innerHTML,/role="meter"/);assert.match(tbody.innerHTML,/data-tone="green"/);assert.deepEqual(app.records,[{NAME:'<img src=x>'}]);ids.clear();
});
test('EAN lookup validates checksum and placeholders, skips existing NAME, supports zero VAT',()=>{
    let calls=0;const lookup=x=>{calls++;assert.equal(x,ean);return product;};const schema=getNaklSchema();
    for(const row of [{EAN13:'0000000000000',NAME:''},{EAN13:'123',NAME:''},{EAN13:ean,NAME:'Ручное имя'}]){assert.equal(enrichEanRow(row,lookup,schema),row);}
    assert.equal(calls,0);const r=enrichEanRow({EAN13:ean,NAME:' ',NDS:10,PRICE2:110,QNT:2},lookup,schema);assert.equal(calls,1);assert.equal(r.NAME,product.name);assert.equal(r.FIRM,product.firm);assert.equal(r.CNTR,product.cntr);assert.equal(r.NDS,0);assert.equal(r.PRICE2N,110);assert.equal(r.SUMSTR,220);assert.equal(r.SUMSNDS,0);
    const empty={EAN13:ean,NAME:''};assert.equal(enrichEanRow(empty,()=>null,schema),empty);
});
test('Grid edit with view ID out of visual order: EAN and all enriched values in one ROW_PATCH, Undo/Redo',()=>{
    const history=new HistoryManager(),schema=getNaklSchema(),driver=FormatRegistry.getById('nakl');
    const first={NAME:'First',EAN13:''}, second={NAME:'',EAN13:'',FIRM:'-',CNTR:'Россия',NDS:10,PRICE2:110,QNT:2};
    const grid=new GridController({}, {driver,onEanLookup:(r,s)=>enrichEanRow(r,()=>product,s),onDataChanged:(r,p)=>history.pushPatch(p)});grid.schema=schema;grid.records=[first,second];grid._viewRevision=7;
    grid.updateIssues=()=>{};grid._clearPulse=()=>{};let view={...second,__pg_view_row:'7:1',EAN13:ean};const row={getData:()=>view,getPosition:()=>1,update(x){view={...view,...x};return Promise.resolve();}};
    grid._handleCellEdit({getRow:()=>row,getField:()=> 'EAN13',getValue:()=>ean});assert.equal(grid.records[0],first);assert.equal(grid.records[1].NAME,product.name);assert.equal(history.depth,1);assert.equal(history.undoStack[0].index,1);assert.equal(history.undoStack[0].type,'ROW_PATCH');assert(!Object.hasOwn(grid.records[1],'__pg_view_row'));
    assert.deepEqual(history.undo(grid.records).records[1],second);assert.equal(history.redo(grid.records).records[1].NAME,product.name);
    grid._viewRevision=8;grid._handleCellEdit({getRow:()=>row,getField:()=> 'EAN13',getValue:()=>ean});assert.equal(history.depth,1);
});
test('SQLite lookup exact match, duplicate barcode is ambiguous, zero VAT survives bulk insert',async()=>usingSql(async db=>{
    db.run('INSERT INTO products(codepst,name,ean13,nds) VALUES(?,?,?,?)',['a','A',ean,0]);assert.equal(SQL.lookupByEan13(ean).nds,0);assert.equal(SQL.lookupByEan13('1'+ean),null);assert.equal(SQL.lookupByEan13('0000000000000'),null);
    db.run('INSERT INTO products(codepst,name,ean13) VALUES(?,?,?)',['b','B',ean]);assert.equal(SQL.lookupByEan13(ean),null);
    db.run('DELETE FROM products');SQL.bulkInsertProducts([{CODEPST:'a',NAME:'Test',EAN13:ean,NDS:0}]);assert.equal(SQL.lookupByEan13(ean).nds,0);
}));
test('SQL classification: comments, quoted semicolons, multiple statements and mutation guard',()=>{
    assert.equal(classifyConsoleSql("-- comment\n SELECT 'a;b' AS [x;y]; /* tail */").readOnly,true);assert.equal(classifyConsoleSql('/*a*/ delete FROM products').readOnly,false);
    for(const sql of ['SELECT 1; DELETE FROM products','PRAGMA query_only=OFF','ATTACH DATABASE \'x\' AS y','/* broken','SELECT \'abc',';SELECT 1'])assert.throws(()=>classifyConsoleSql(sql));
});
test('Actual SQLite: SELECT/CTE, zero rows retains columns, output cap, query_only blocks CTE mutation',async()=>usingSql(async(db,saves)=>{
    db.run("INSERT INTO products(codepst,name,nds) VALUES ('1','A',0),('2','B',10),('3','C',10)");
    const r=await SQL.executeConsoleSql('WITH x AS (SELECT nds FROM products) SELECT nds,COUNT(*) AS n FROM x GROUP BY nds ORDER BY nds');assert.deepEqual(r.columns,['nds','n']);assert.deepEqual(r.rows,[[0,1],[10,2]]);assert.equal(saves(),0);
    const empty=await SQL.executeConsoleSql('SELECT name AS a, name AS a FROM products WHERE 0');assert.deepEqual(empty.columns,['a','a']);assert.deepEqual(empty.rows,[]);
    const limited=await SQL.executeConsoleSql('SELECT name FROM products ORDER BY id',{limit:2});assert(limited.truncated);assert.equal(limited.rows.length,2);
    await assert.rejects(SQL.executeConsoleSql('WITH x AS (SELECT 1) DELETE FROM products'));assert.equal(db.exec('SELECT COUNT(*) FROM products')[0].values[0][0],3);assert.equal(db.exec('PRAGMA query_only')[0].values[0][0],0);
}));
test('Actual SQLite: no confirmation no change; UPDATE/DELETE commit; protected DROP rollback; Access catalog refresh',async()=>usingSql(async(db,saves)=>{
    db.run("INSERT INTO products(codepst,name) VALUES ('1','A')");await assert.rejects(SQL.executeConsoleSql('DELETE FROM products'),/подтверждение/);assert.equal(db.exec('SELECT COUNT(*) FROM products')[0].values[0][0],1);
    const u=await SQL.executeConsoleSql("UPDATE products SET name='B'",{confirmed:true});assert.equal(u.changed,1);assert(u.persisted);assert.equal(saves(),1);
    await assert.rejects(SQL.executeConsoleSql('DROP TABLE products',{confirmed:true}),/служебных/);assert.equal(db.exec('SELECT name FROM products')[0].values[0][0],'B');
    const imp=await SQL.importAccessTable('f.accdb',{name:'Imported',columns:[{name:'x',type:'text'}],rowCount:2},[{x:'a'},{x:'b'}]);
    await SQL.executeConsoleSql(`DELETE FROM access_import_${imp.id} WHERE _row=1`,{confirmed:true});assert.equal(SQL.listAccessTables()[0].rowCount,1);
    await assert.rejects(SQL.executeConsoleSql('DELETE FROM access_import_catalog',{confirmed:true}),/Каталог/);assert.equal(SQL.listAccessTables().length,1);
    await SQL.executeConsoleSql(`DROP TABLE access_import_${imp.id}`,{confirmed:true});assert.equal(SQL.listAccessTables().length,0);
    await SQL.executeConsoleSql('DELETE FROM products',{confirmed:true});assert.equal(db.exec('SELECT COUNT(*) FROM products')[0].values[0][0],0);
}));
test('App SQL button cancellation does not call service; SQL result uses unique safe keys and empty output',async()=>{
    ids.set('erpSqlInput',el('DELETE FROM products'));ids.set('erpSqlStatus',el());ids.set('btnExecuteErpSql',el());globalThis.confirm=()=>false;let ready=0;
    const app=Object.assign(Object.create(proto),{_ensureErpReady:async()=>{ready++;},_showToast(){},_erpGridBuilt:true,erpGrid:{setColumns(c){this.columns=c;},setData(d){this.rows=d;}}});
    await app._executeErpSql();assert.equal(ready,0);assert.match(ids.get('erpSqlStatus').textContent,/Отменено/);
    app._erpSqlResult={columns:['<img>','<img>'],rows:[[1,null]],truncated:false};app._renderErpSqlResult();assert.deepEqual(app.erpGrid.columns.map(c=>c.field),['c0','c1']);assert.equal(app.erpGrid.columns[0].title,'&lt;img&gt;');assert.deepEqual(app.erpGrid.rows,[{c0:'1',c1:'NULL'}]);ids.clear();
});
const ord=(code,q,p=10,num=123)=>({CODEPST:code,NAME:'Товар '+code,QNT:q,PRICE:p,NUMZ:num,DATEZ:'2026-12-01',PODR:'Аптека',PODRCD:'001'});
const delivery=(code,q,p=10)=>({CODEPST:code,NAME:'Товар '+code,QNT:q,PRICE2:p});
test('Reconcile: split lots, duplicated order lines, shortage once, price differences and surplus',()=>{
    const r=Reconcile.reconcile([ord('A',6),ord('A',6),ord('B',3),ord('C',2)],[delivery('A',4),delivery('A',5,11),delivery('B',5),delivery('D',1)]);
    const shortage=r.discrepancies.filter(x=>x.badge==='Недостача');assert.deepEqual(shortage.map(x=>[x.code,x.ordered,x.delivered,x.difference]),[['A',6,3,-3],['C',2,0,-2]]);assert.deepEqual(r.otkazRecords.map(x=>[x.CODEPST,x.QNT]),[['A',3],['C',2]]);assert.equal(r.totalRefusedSum,50);
    const over=r.discrepancies.filter(x=>x.badge==='Излишек');assert.deepEqual(over.map(x=>[x.code,x.ordered,x.delivered,x.difference]),[['D',0,1,1],['B',3,5,2]]);assert(r.discrepancies.some(x=>x.type==='PRICE_MISMATCH'&&x.actualPrice===11));assert.equal(r.fulfillmentRatePercent,50);
});
test('Reconcile: conflicting identifiers not silently matched; fractions, exact match, invalid quantities',()=>{
    const a=ord('A',0.3);a.EAN13=ean;const b=delivery('B',0.3);b.EAN13=ean;assert.equal(Reconcile.reconcile([a],[b]).otkazRecords[0].QNT,0.3);
    assert.equal(Reconcile.reconcile([ord('A',0.3)],[delivery('A',0.1),delivery('A',0.2)]).discrepancies.length,0);
    assert.throws(()=>Reconcile.reconcile([ord('A',-1)],[]),/количество/);assert.throws(()=>Reconcile.reconcile([{CODEPST:'A',PRICE:10}],[]));
});
test('otkaz.dbf real write/read: eight fields, CP866, correct shortfalls, no price-only or surplus rows',()=>{
    const rep=Reconcile.reconcile([ord('A',10,10.25),ord('B',2),ord('C',3)],[delivery('A',7,11),delivery('B',4),delivery('C',3,20)]);
    const bytes=Reconcile.saveOtkazDBF(rep.otkazRecords);const result=WebDBFEngine.readDBF(bytes);
    assert.equal(result.languageByte,0x26);assert.deepEqual(result.fields.map(f=>f.name),['NUMZ','DATEZ','CODEPST','DATEEXP','PODR','QNT','PRICE','PODRCD']);assert.equal(result.records.length,1);
    const r=result.records[0];assert.equal(r.CODEPST,'A');assert.equal(Number(r.QNT),3);assert.equal(Number(r.PRICE),10.25);assert.equal(Number(r.NUMZ),123);assert.equal(r.PODR,'Аптека');
    for(const bad of [{NUMZ:null},{QNT:0.001},{CODEPST:'x'.repeat(37)},{PRICE:123456789}])assert.throws(()=>Reconcile.saveOtkazDBF([{...rep.otkazRecords[0],...bad}]));
});
test('Order importer does not invent order ID/date; real JSON input preserves explicit metadata',async()=>{
    const data=new TextEncoder().encode(JSON.stringify([{CODEPST:'A',QNT:2,PRICE:10,NAME:'A'}])).buffer;
    const report=await UniversalImporter.importFile(data,'order.json',null,{order:true});assert.equal(report.mappedRecords[0].NUMZ,undefined);assert.equal(report.mappedRecords[0].DATEZ,undefined);assert.equal(report.mappedRecords[0].QNT,2);
    const r=await UniversalImporter.importFile(new TextEncoder().encode(JSON.stringify({NUMZ:73,DATEZ:'2026-12-01',ITEMS:[{CODEPST:'A',QNT:2,PRICE:10}]})).buffer,'order.json',null,{order:true});assert.equal(r.mappedRecords[0].NUMZ,73);
});
const serial='Ab17Cd91EfG12';const crypto='aB'.repeat(22);const dm=`01${gtin}21${serial}\x1d17280200\x1d10LOT1\x1d91abcd\x1d92${crypto}`;
test('DataMatrix AIs parsed only at boundaries; case, day 00, crypto, batch and EAN',()=>{
    const r=parseWizardScan(']d2'+dm);assert.equal(r.kind,'dm');assert.equal(r.gtin,gtin);assert.equal(r.serial,serial);assert.equal(r.expDate,'2028-02-29');assert.equal(r.batchLot,'LOT1');assert.equal(r.cryptoTail,crypto);assert.equal(r.ean,ean);
    const simple=parseWizardScan(`01${gtin}21${serial}`);assert.equal(simple.kind,'dm');assert.equal(simple.expDate,'');assert.equal(simple.cryptoTail,'');assert.equal(parseWizardScan(ean).kind,'ean');assert.equal(parseWizardScan(dm.replace('280200','280231')).kind,'invalid');assert.equal(parseWizardScan('01'+'9'.repeat(14)+'21'+serial).kind,'invalid');
});
test('Wizard markup net/gross, zero VAT/zero price, unverified limit vs verified fixture',()=>{
    const args={price1:100,markup:20,nds:10,regprc:100,region:'77'};const r=wizardPrice(args);assert.equal(r.net,120);assert.equal(r.gross,132);assert.equal(r.status,'estimate-exceeded');assert.equal(r.limit,115);
    assert.equal(wizardPrice({...args,region:''}).status,'unverified');assert.equal(wizardPrice({...args,regprc:0,nds:0}).gross,120);assert.equal(wizardPrice({...args,price1:0,regprc:0}).gross,0);assert.equal(wizardPrice({...args,markup:''}),null);assert.equal(wizardPrice({...args,markup:-1}),null);
    const config=JNVLP_REGIONAL_REGISTRY['77'];const saved={...config};try{Object.assign(config,{sourceVerified:true,calculationVerified:true,sourceUrl:'https://example.test/fixture',sourceAct:'TEST ONLY',validFrom:'2000-01-01',validTo:null});assert.equal(wizardPrice(args).status,'exceeded');assert.equal(wizardPrice({...args,markup:10}).status,'ok');}finally{for(const k of Object.keys(config))delete config[k];Object.assign(config,saved);}
});
test('Wizard UI: parsed tags, price updates, saved marked row, no synthetic expiry, one package',()=>{
    for(const [id,value] of Object.entries({wizardScannerInput:dm,wizardScanBadges:'',wizardScanStatus:'',wzEan13:'',wzSer:'',wzGdate:'',wzPrice1:'100',wzMarkup:'20',wzNds:'10',wzRegprc:'0',wzRegion:'',wzPrice2:'',wzMarkupStatus:'',wzName:'Test',wzCodepst:'A',wzQnt:'2',btnWizardAddRow:''}))ids.set(id,el(value));
    const records=[];const app=Object.assign(Object.create(proto),{driver:FormatRegistry.getById('nakl'),records,metaHeader:{},mainGrid:{addRow(r){records.push(r);return r;}},_showToast(){},closeApp(){}});
    app._bindCreateWizard();assert.equal(ids.get('wizardScanBadges').children.length,4);assert.equal(ids.get('wzGdate').value,'2028-02-29');assert.equal(ids.get('wzPrice2').value,'132.00');ids.get('btnWizardAddRow').listeners.click();assert.equal(records.length,0);
    ids.get('wzQnt').value='1';ids.get('btnWizardAddRow').listeners.click();assert.equal(records.length,1);assert.equal(records[0].PRICE1,100);assert.equal(records[0].PRICE2,132);assert.equal(records[0].PRICE2N,120);assert.equal(records[0].MARK,1);assert.deepEqual(records[0].RAW_CIS_ARRAY,[`01${gtin}21${serial}`]);assert.equal(records[0].DATEMADE,null);assert.equal(ids.get('wizardScannerInput').value,'');ids.clear();
});
test('M4 DOM IDs, all previous PWA paths, CSS selectors, no CDN',()=>{
    const html=read('index.html'),sw=read('sw.js'),css=read('css/webos_theme.css');const all=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(all).size,all.length);
    for(const id of ['schemaDesignerTableBody','schemaTemplateSelect','erpGridContainer','erpSqlPanel','erpSqlInput','btnExecuteErpSql','btnRefreshReconcile','btnSaveOtkazDbf','wizardScannerInput','wizardScanBadges','wzPrice1','wzMarkup','wzPrice2','wzRegprc','wzRegion','accessExplorerModal','gridQuickFilters'])assert(all.includes(id));
    assert.match(sw,/pharmagate-pwa-v2026\.2\.20/);for(const path of ['js/domain/editor_tools.js','js/services/access_wasm_driver.js','js/vendor/access_reader.bundle.js','js/workers/access_worker.js','js/engine/subsystem_kernel.js'])assert(sw.includes(`'./${path}'`));assert.match(css,/\.m4-meter\[data-tone="red"\]/);assert.doesNotMatch(html,/<script[^>]+src="https?:/);
});

test('One-click otkaz export recalculates against current document; no stale deficit or duplicate log',()=>{
    const button=el();ids.set('btnSaveOtkazDbf',button);ids.set('btnSaveReconcileActExcel',el());
    const app=Object.assign(Object.create(proto),{orderRecords:[ord('A',5)],records:[delivery('A',4)],currentReconciliation:{otkazRecords:[{QNT:99}]},reconcilerGrid:{setColumns(c){this.columns=c;},setData(d){this.rows=d;}},_showToast(){}});
    const download=WebDBFEngine.downloadAsFile,log=SQL.logDefectura;let got=null;
    try{
        SQL.logDefectura=()=>{throw Error('must not log during export');};WebDBFEngine.downloadAsFile=(bytes,name)=>{got={bytes,name};};app._bindReconciliation();button.listeners.click();
        assert.equal(got.name,'otkaz.dbf');assert.equal(Number(WebDBFEngine.readDBF(got.bytes).records[0].QNT),1);assert(app.reconcilerGrid.columns.some(c=>c.field==='difference'));
        app.records=[delivery('A',5)];got=null;button.listeners.click();assert.equal(got,null);
    }finally{WebDBFEngine.downloadAsFile=download;SQL.logDefectura=log;ids.clear();}
});
