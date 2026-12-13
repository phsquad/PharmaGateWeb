import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UpdFns970Generator } from '../js/services/export_service.js';
import { UpdXmlImporter } from '../js/services/upd_xml_importer.js';
import { UniversalImporter } from '../js/services/universal_importer.js';
import { FLKEngine } from '../js/domain/flk_engine.js';
import { getNaklSchema } from '../js/domain/models.js';
import { ReconcilerService } from '../js/services/reconciler_service.js';
import { SessionVault, decodeShift } from '../js/services/session_vault.js';
import { APP_CONFIG } from '../js/engine/app_config.js';
import { DBFFieldDescriptor, WebDBFEngine } from '../js/engine/dbf_engine.js';
import { joinLiteTables, liteCell, liteColumn, makeLiteTable } from '../js/domain/access_lite_table.js';
import { readLiteFile, readLiteErp } from '../js/services/access_lite_storage.js';
import { SQLiteWasmService } from '../js/services/sqlite_wasm_service.js';
import { GoogleAgentSheets, GOOGLE_SHEETS_SCOPE } from '../js/services/scanner_catalog.js';
import { RELEASE_CATEGORIES, RELEASE_HISTORY } from '../js/data/release_history.js';

const root=new URL('../',import.meta.url);
const fixture=name=>readFileSync(new URL('tools/fixtures/release_2026_7_0/'+name,root));
const source=path=>readFileSync(new URL(path,root),'utf8');
const rates=[0,5,7,10,18,20,22];
const doc=UpdXmlImporter.parse(fixture('tax-reference.xml').toString('utf8'));
const exportDetails = {
    TRANSFER_DATE: '2026-12-12', SENDER_EDO_ID: '2BM-TEST-SELLER', RCV_EDO_ID: '2BM-TEST-BUYER',
    SENDER_ADDRESS: 'Тестовый адрес продавца', RCV_ADDRESS: 'Тестовый адрес покупателя',
    SIGNER_LAST: 'Тестов', SIGNER_FIRST: 'Иван'
};
const parties={...doc.metaHeader, ...exportDetails};
const exportRows=doc.records.filter(row=>row.NDS!==18);
const toFile=(data,name)=>new File([data],name);
const choose=async names=>names;

function localLibrary(relative){
    const path=fileURLToPath(new URL(relative,root));
    const module={exports:{}};
    const run=new Function('module','exports','require','__dirname','__filename',readFileSync(path,'utf8'));
    run(module,module.exports,createRequire(path),dirname(path),path);
    return module.exports;
}

test('УПД: исторический импорт и согласованные строки экспорта 5.03 в Windows-1251',()=>{
    assert.deepEqual(doc.records.map(record=>record.NDS),rates);
    assert.throws(()=>UpdFns970Generator.generateXml(doc.records,parties),/18% отсутствует в схеме 5.03/);
    const {xmlString,arrayBuffer}=UpdFns970Generator.generateXml(exportRows,parties);
    const decoded=new TextDecoder('windows-1251').decode(arrayBuffer);
    assert.equal(decoded,xmlString);
    const roundtrip=UpdXmlImporter.parse(arrayBuffer);
    const allowed=rates.filter(rate=>rate!==18);
    assert.deepEqual(roundtrip.records.map(record=>[record.NDS,record.SUMSNDS,record.SUMSTR]),allowed.map(rate=>[rate,rate,100+rate]));
    assert.match(decoded,/<ВсегоОпл СтТовБезНДСВсего="600\.00" СтТовУчНалВсего="664\.00">\s*<СумНалВсего><СумНал>64\.00<\/СумНал>/);
    assert.equal(roundtrip.metaHeader.RCV_NAME,parties.RCV_NAME);
});

test('УПД: отсутствующие или повреждённые реквизиты блокируют выгрузку',async()=>{
    assert.throws(()=>UpdFns970Generator.generateXml(doc.records),/Заполните реквизиты.*Продавец/);
    assert.throws(()=>UpdFns970Generator.generateXml(doc.records,{...parties,SENDER_INN:'7700X00000'}),/ИНН/);
    assert.throws(()=>UpdFns970Generator.generateXml(doc.records,{...parties,RCV_NAME:' '}),/Покупатель/);
    let writes=0;
    await assert.rejects(UpdFns970Generator.downloadXml(doc.records,{},()=>writes++),/Заполните реквизиты/);
    assert.equal(writes,0);
    const encoded=UpdFns970Generator.generateXml(exportRows,{...parties,SENDER_NAME:'Фирма № 7 & 東京'}).arrayBuffer;
    assert.equal(UpdXmlImporter.parse(encoded).metaHeader.SENDER_NAME,'Фирма № 7 & 東京');
});

test('УПД: необязательные реквизиты берутся из документа и читаются обратно',()=>{
    const empty=UpdFns970Generator.generateXml(exportRows,parties).xmlString;
    assert.doesNotMatch(empty,/<ОснПер/);
    assert.match(empty,/<БезДокОснПер>1<\/БезДокОснПер>/);
    const supplied={...parties,SENDER_ADDRESS:'Тестовый адрес',SIGNER_LAST:'Тест',
        SIGNER_FIRST:'Анна',SIGNER_POSITION:'Директор',CONTRACT_NUM:'TEST-70',CONTRACT_DATE:'2026-12-01'};
    const xml=UpdFns970Generator.generateXml(exportRows,supplied).arrayBuffer;
    const {metaHeader}=UpdXmlImporter.parse(xml);
    for(const key of Object.keys(supplied))assert.equal(metaHeader[key],supplied[key],key);
});

test('УПД: неверный налог, неподдерживаемая ставка и несогласованная цена блокируют экспорт',()=>{
    const row=doc.records.at(-1);
    assert.throws(()=>UpdFns970Generator.generateXml([{...row,SUMSNDS:10}],parties),/ожидается 22\.00/);
    assert.throws(()=>UpdFns970Generator.generateXml([{...row,NDS:'22xyz'}],parties),/укажите ставку НДС/);
    assert.throws(()=>UpdFns970Generator.generateXml([{...row,SUMSTR:0}],parties),/сумма строки не согласованы/);
    const xml=UpdFns970Generator.generateXml([{...row,NDS:'22%',SUMSNDS:null}],parties).xmlString;
    assert.match(xml,/НалСт="22%"/);
    assert.match(xml,/<СумНал><СумНал>22\.00<\/СумНал><\/СумНал>/);
});

test('УПД: GTIN и серия без исходного КИЗ не создают код маркировки',()=>{
    const record={...doc.records[0],GTIN:'00000000000000',SER:'TEST',RAW_CIS_ARRAY:[]};
    assert.doesNotMatch(UpdFns970Generator.generateXml([record],parties).xmlString,/<(?:НомСредИдент|КИЗ)>/);
    assert.throws(()=>UpdFns970Generator.generateXml([{...record,RAW_CIS_ARRAY:['некорректный код']}],parties),/исходный код маркировки/);
    const testOnlyCode='010000000000000021TestFixture01';
    const xml=UpdFns970Generator.generateXml([{...record,RAW_CIS_ARRAY:[testOnlyCode]}],parties).arrayBuffer;
    assert.deepEqual(UpdXmlImporter.parse(xml).records[0].RAW_CIS_ARRAY,[testOnlyCode]);
});

test('ФЛК сохраняет явно заданную ставку при пересчёте незаполненной суммы НДС',()=>{
    const input={...doc.records.at(-1),SUMSNDS:0};
    const {repairedRecords:[row]}=FLKEngine.autoRepairRecords(getNaklSchema(),[input],'neofarm');
    assert.equal(row.NDS,22);
    assert.equal(row.SUMSNDS,22);
});

test('Цепочка импорта, ФЛК, сверки, XML-экспорта и восстановления контрольной точки',async t=>{
    const originalDocument=globalThis.document;
    globalThis.document={querySelector:()=>null,querySelectorAll:()=>[],getElementById:()=>null};
    t.after(()=>{globalThis.document=originalDocument;});
    const {mappedRecords:invoice,metaHeader}=await UniversalImporter.importFile(
        toFile(fixture('tax-reference.xml'),'tax-reference.xml'),'tax-reference.xml');
    const {mappedRecords:order}=await UniversalImporter.importFile(
        toFile(fixture('order.csv'),'order.csv'),'order.csv',null,{order:true});
    const schema=getNaklSchema();
    const {repairedRecords:records}=FLKEngine.autoRepairRecords(schema,invoice,'neofarm');
    assert.deepEqual(FLKEngine.validateDocument(schema,records,'neofarm'),[]);
    assert.equal(ReconcilerService.reconcile(order,records).fulfilledUnits,7);
    const xml=UpdFns970Generator.generateXml(records.filter(row=>row.NDS!==18),{...metaHeader,...exportDetails});
    let checkpoint;
    const store={put:async record=>{checkpoint=record;}};
    const noop=()=>{};
    const app={
        driver:{id:'nakl'},schema,records,orderRecords:order,metaHeader,activeEncoding:'cp1251',
        activeProfileKey:'neofarm',activeFileName:'tax-reference.xml',scannerReconciliationRows:null,
        history:{undoStack:[],redoStack:[]},
        scanner:{lines:[],batchId:'test',last:null,generation:0,stopCamera:noop,renderCard:noop,renderLines:noop},
        studio:{flushEditor:noop,flushScanner:noop,beforeEditorReplace:noop,editorChanged:noop,scannerChanged:noop},
        setFormatDriver(format,nextSchema){this.driver={id:format};this.schema=nextSchema;},
        _runReconciliation(){this.currentReconciliation=ReconcilerService.reconcile(this.orderRecords,this.records);},
        _revalidateDocument(){this.issues=FLKEngine.validateDocument(this.schema,this.records,this.activeProfileKey);}
    };
    const vault=new SessionVault(app,{store});
    vault.ready=true;
    await vault.checkpoint({force:true});
    const state=await decodeShift(checkpoint.blob);
    app.records=[]; app.orderRecords=[]; app.metaHeader={};
    await vault.restore(state);
    assert.equal(app.currentReconciliation.fulfilledUnits,7);
    assert.deepEqual(app.issues,[]);
    const regenerated=UpdFns970Generator.generateXml(app.records.filter(row=>row.NDS!==18),{...app.metaHeader,...exportDetails});
    assert.deepEqual(UpdXmlImporter.parse(regenerated.arrayBuffer).records,UpdXmlImporter.parse(xml.arrayBuffer).records);
});

test('История содержит исходные тексты всех 17 выпусков, даты и переходы',()=>{
    const expected=['6.0','5.1','5.0','4.3','4.2','4.1','4.0','3.9','3.8','3.7','3.6','3.5','3.4','3.3','3.2','3.1','3.0'];
    assert.deepEqual(RELEASE_HISTORY.map(item=>item.version),expected.map(version=>'2026.'+version));
    assert.equal(RELEASE_CATEGORIES.length,5);
    assert.deepEqual([...new Set(RELEASE_HISTORY.map(item=>item.category))].sort(),[0,1,2,3,4]);
    const html=source('index.html');
    for(const entry of RELEASE_HISTORY){
        assert.match(entry.date,/^2026-12-\d\d$/);
        assert.ok(entry.summary&&entry.destination.label);
        assert.ok(html.includes('id="'+entry.destination.window+'"'));
        if(entry.destination.tab)assert.ok(html.includes('id="'+entry.destination.tab+'"'));
        assert.equal(entry.notes,source(entry.source).trim().replaceAll('\r\n','\n'));
    }
});

test('Access Lite: поля, валидация, текстовые штрихкоды и точное объединение',()=>{
    const left=makeLiteTable({name:'Заказы',source:'Тест',columns:[{name:'GTIN'},{name:'Сумма'}],
        rows:[['001',5],['002',9],[null,40]]});
    assert.equal(left.columns[0].kind,'barcode');
    assert.equal(liteCell('0000123',left.columns[0]),'0000123');
    assert.throws(()=>liteCell('a123',left.columns[0]),/Штрихкод/);
    const extended=liteColumn(left,null,{name:'Статус',kind:'choice',options:['Новый','Проверен','Новый']});
    assert.deepEqual(extended.columns[2].options,['Новый','Проверен']);
    assert.throws(()=>liteColumn(left,1,{name:'GTIN',kind:'number'}),/уже существует/);
    assert.throws(()=>liteColumn(left,1,{name:'Дата',kind:'date'}),/Запись 1/);
    const renamed=liteColumn(extended,1,{name:'Стоимость',kind:'number'});
    assert.deepEqual(renamed.rows,[['001',5,null],['002',9,null],[null,40,null]]);
    const right=makeLiteTable({name:'Склад',source:'Тест',columns:[{name:'Ключ'},{name:'Партия'}],
        rows:[['001','a'],['001','b'],['2','c'],[null,'d']]});
    const report=joinLiteTables(renamed,right,{leftKey:0,rightKey:0,sumIndex:1});
    assert.equal(report.matched,1);
    assert.equal(report.amount,59);
    assert.equal(report.table.rows.length,4);
    assert.equal(report.table.rows[2].at(-1),null);
    const inner=joinLiteTables(renamed,right,{leftKey:0,rightKey:0,mode:'inner'});
    assert.deepEqual(inner.table.rows.map(row=>row.at(-1)),['a','b']);
});

test('Access Lite: DBF и XLSX открываются локальными библиотеками и сохраняют ведущие нули',async()=>{
    const fields=[new DBFFieldDescriptor('EAN13','C',13),new DBFFieldDescriptor('NAME','C',30),new DBFFieldDescriptor('GDATE','D',8)];
    const incoming={EAN13:'0123456789012',NAME:'Эталон',GDATE:'2028-12-01'};
    const buffer=WebDBFEngine.writeDBF(fields,[incoming],'cp866');
    const [dbf]=await readLiteFile(toFile(buffer,'catalog.dbf'),{choose});
    assert.deepEqual(dbf.rows,[Object.values(incoming)]);
    assert.equal(dbf.columns[2].kind,'date');
    const XLSX=localLibrary('js/vendor/xlsx.full.min.js');
    const book=XLSX.utils.book_new();
    const sheet=XLSX.utils.aoa_to_sheet([['EAN13','Товар'],[123,'Образец']]);
    sheet.A2.z='0000000000000';
    XLSX.utils.book_append_sheet(book,sheet,'Эталон');
    const xlsx=XLSX.write(book,{type:'array',bookType:'xlsx'});
    const [imported]=await readLiteFile(toFile(xlsx,'catalog.xlsx'),{choose,XLSX});
    assert.deepEqual(imported.rows,[['0000000000123','Образец']]);
});

test('Access Lite: SQLite WASM читает произвольные идентификаторы и пустые SQL-таблицы',async t=>{
    const init=localLibrary('js/vendor/sql-wasm.js');
    const SQL=await init({wasmBinary:readFileSync(new URL('js/vendor/sql-wasm.wasm',root))});
    const db=new SQL.Database();
    db.run('CREATE TABLE "Данные ""A""" (GTIN TEXT, cost REAL); INSERT INTO "Данные ""A""" VALUES (\'001\',12.5); CREATE TABLE "Пустая" (label TEXT)');
    const {db:oldDb,SQL:oldSQL}=SQLiteWasmService;
    SQLiteWasmService.db=db;
    SQLiteWasmService.SQL=SQL;
    t.after(()=>{db.close();SQLiteWasmService.db=oldDb;SQLiteWasmService.SQL=oldSQL;});
    const imported=await readLiteFile(toFile(db.export(),'fixture.sqlite'),{choose});
    assert.deepEqual(imported.map(table=>table.name),['Данные "A"','Пустая']);
    assert.deepEqual(imported[0].rows,[['001',12.5]]);
    assert.equal(imported[1].columns[0].name,'label');
    assert.deepEqual(imported[1].rows,[]);
    const copies=await readLiteErp(choose);
    assert.equal(copies.length,2);
    assert.equal(copies[0].source,'SQLite Mini-ERP');
});

test('Access Lite: выбор второй таблицы Access и сохранение структуры через контракт адаптера',async()=>{
    const schemas=[{name:'Первая',columns:[{name:'Код',type:'text'}],rowCount:1},
        {name:'Вторая',columns:[{name:'GTIN',type:'text'},{name:'Сумма',type:'double'}],rowCount:1}];
    const operations=[];
    const worker=async(op,buffer,table)=>{
        operations.push([op,table]);
        assert.equal(buffer.byteLength,24);
        return op==='inspect'?{tables:schemas}:[{GTIN:'0001',Сумма:3.75}];
    };
    const [table]=await readLiteFile(toFile(new Uint8Array(24),'example.accdb'),{
        choose:async names=>[names[1]],accessWorker:worker
    });
    assert.deepEqual(operations,[['inspect',undefined],['read','Вторая']]);
    assert.deepEqual(table.rows,[['0001',3.75]]);
    assert.equal(table.columns[1].kind,'number');
});

test('Google: имя листа с апострофом, числа и текстовые штрихкоды в batchUpdate',async t=>{
    const previous=globalThis.google;
    globalThis.google={accounts:{oauth2:{initTokenClient:({callback})=>({
        requestAccessToken:()=>callback({access_token:'test',scope:GOOGLE_SHEETS_SCOPE,expires_in:3600})
    })}}};
    t.after(()=>{globalThis.google=previous;});
    let body;
    let range;
    const client=new GoogleAgentSheets({fetcher:async(url,options)=>{
        const {pathname}=new URL(url);
        if(options.method==='POST'){body=JSON.parse(options.body);return Response.json({});}
        if(pathname.includes('/values/')){range=decodeURIComponent(pathname.split('/values/')[1]);return Response.json({values:[['Код','Сумма']]});}
        return Response.json({sheets:[{properties:{title:"Склад O'Брайен",sheetId:1}}]});
    }});
    t.after(()=>client.clear());
    await client.authorize();
    await client.studioSheets('testBook',[{title:"Склад O'Брайен",header:['Код','Сумма'],rows:[['001',12.5],['=1+1',0]]}]);
    assert.equal(range,"'Склад O''Брайен'!1:1");
    assert.deepEqual(body.requests[0].appendCells.rows.map(row=>row.values.map(cell=>cell.userEnteredValue)),[
        [{stringValue:'001'},{numberValue:12.5}],[{stringValue:'=1+1'},{numberValue:0}]
    ]);
});

test('PWA: статические ID и встроенные ресурсы 2026.7.0',()=>{
    const ids=[...source('index.html').matchAll(/\bid=["']([^"']+)["']/g)].map(match=>match[1]);
    assert.equal(ids.length,692);
    assert.equal(new Set(ids).size,692);
    assert.equal(createHash('sha256').update(ids.join('\n')).digest('hex'),
        '27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11');
    const manifest=source('sw.js');
    const assets=[...manifest.split('];')[0].matchAll(/'\.\/([^']*)'/g)].map(match=>match[1]);
    assert.equal(new Set(assets).size,assets.length);
    assert.equal(assets.length,91);
    assert.equal(APP_CONFIG.version,'2026.7.0');
    assert.match(manifest,/CACHE_NAME = 'pharmagate-pwa-v2026\.7\.0'/);
    for(const name of assets.filter(Boolean))assert.ok(readFileSync(new URL(name,root)).length);
    for(const name of readdirSync(new URL('js/vendor/',root)).filter(name=>name.endsWith('.js')&&name!=='peerjs.min.js')){
        if(['html5-qrcode.min.js','qrcode.min.js'].includes(name))continue;
        assert.ok(assets.includes('js/vendor/'+name),name);
    }
});
