import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { runInThisContext } from 'node:vm';
import { performance } from 'node:perf_hooks';
import { IDBFactory } from 'fake-indexeddb';
import { UpdXmlImporter } from '../js/services/upd_xml_importer.js';
import { UpdFns970Generator } from '../js/services/export_service.js';
import { UniversalImporter } from '../js/services/universal_importer.js';
import { ReconcilerService } from '../js/services/reconciler_service.js';
import { SQLiteWasmService } from '../js/services/sqlite_wasm_service.js';
import { SessionVault, decodeShift } from '../js/services/session_vault.js';
import { VFSManager } from '../js/services/vfs_manager.js';
import { getNaklSchema } from '../js/domain/models.js';
import { APP_CONFIG } from '../js/engine/app_config.js';
import { createDevApp } from '../server.js';

const path = relative => new URL('../' + relative, import.meta.url);
const documentStub = { addEventListener() {} };
globalThis.document = documentStub;
const { PharmaGateWebOS } = await import('../js/app.js');

const xmlRow = (rate, tax, gross = '122.00') =>
    `<СведТов НаимТов="Тест &gt; контроль" КолТов="1" ЦенаТов="100" НалСт="${rate}" СтТовБезНДС="100" СтТовУчНал="${gross}"><СумНал>${tax}</СумНал></СведТов>`;
const upd = rows => `<?xml version="1.0" encoding="UTF-8"?>
<Файл ВерсФорм="5.03"><Документ><СвСчФакт НомерДок="42" ДатаДок="12.12.2026"/>
<ТаблСчФакт>${rows}</ТаблСчФакт></Документ></Файл>`;
const exemptTax = '<БезНДС>без НДС</БезНДС>';
const charged = '<СумНал>22.00</СумНал>';
const exportHeader = {
    NDOC: '42', DATEDOC: '2026-12-12', TRANSFER_DATE: '2026-12-13',
    SENDER_NAME: 'Тестовый поставщик', SENDER_INN: '7700000000', SENDER_KPP: '770001001',
    RCV_NAME: 'Тестовая аптека', RCV_INN: '7800000000', RCV_KPP: '780001001',
    SENDER_EDO_ID: '2BM-TEST-SELLER', RCV_EDO_ID: '2BM-TEST-BUYER',
    SENDER_ADDRESS: 'Москва, Тестовая улица, 1', RCV_ADDRESS: 'Москва, Тестовая улица, 2',
    SIGNER_LAST: 'Тестов', SIGNER_FIRST: 'Иван', SIGNER_POSITION: 'Директор'
};

test('XML структурно обрабатывает узлы, 22%, 22 ₽, без НДС, 0% и неизвестную ставку', async () => {
    const source = upd([
        xmlRow('22%', charged),
        xmlRow('22%', '<СумНал>22 ₽</СумНал>'),
        xmlRow('без НДС', exemptTax, '100.00'),
        xmlRow('0%', '<СумНал>0</СумНал>', '100.00'),
        xmlRow('новая ставка', '', '100.00')
    ].join(''));
    const parsed = UpdXmlImporter.parse(source);
    assert.deepEqual(parsed.records.map(r => [r.NDS, r.SUMSNDS]), [[22, 22], [22, 22], ['без НДС', 0], [0, 0], ['новая ставка', null]]);
    assert.match(parsed.records[0].NAME, /Тест/);
    assert.match(parsed.warnings[0], /ставка НДС/);
    const file = new File([source], 'upd.xml');
    const fallback = await UniversalImporter.importFile(file, file.name, getNaklSchema());
    assert.deepEqual(fallback.mappedRecords.map(r => r.NDS), [22, 22, 'без НДС', 0, 'новая ставка']);
    assert.deepEqual(fallback.warnings, parsed.warnings);
});

test('незакрытые, перекрёстные и лишние XML-теги отклоняются, пустая шапка остаётся пустой', () => {
    const valid = upd(xmlRow('22%', charged));
    assert.throws(() => UpdXmlImporter.parse(valid.replace(/<\/Файл>$/, '')), /не закрыт тег Файл/);
    assert.throws(() => UpdXmlImporter.parse(valid.replace('</ТаблСчФакт>', '</Документ>')), /закрывающий тег/);
    assert.throws(() => UpdXmlImporter.parse(valid + '<Файл/>'), /несколько корневых/);
    assert.throws(() => UpdXmlImporter.parse(valid.replace('КолТов="1"', 'КолТов="1" КолТов="2"')), /повтор атрибута/);
    const { metaHeader, records, warnings } = UpdXmlImporter.parse(valid.replace(/ НомерДок="42" ДатаДок="[^"]+"/, ''));
    assert.equal(metaHeader.NDOC, '');
    assert.equal(metaHeader.DATEDOC, null);
    assert.equal(records[0].NUMZ, null);
    assert.equal(records[0].BILLDT, null);
    assert.match(warnings[0], /номер, дата/);
});

test('титул 5.03 в Windows-1251 с вложенными суммами строк и итогов', () => {
    const { records } = UpdXmlImporter.parse(upd(xmlRow('22%', charged) + xmlRow('без НДС', exemptTax, '100.00')));
    const result = UpdFns970Generator.generateXml(records, exportHeader);
    const output = new TextDecoder('windows-1251').decode(result.arrayBuffer);
    assert.equal(output, result.xmlString);
    assert.match(result.fileId, /^ON_NSCHFDOPPR_2BM-TEST-BUYER_2BM-TEST-SELLER_\d{8}_[\w-]{36}_0_0_0_0_0_00$/);
    assert.match(output, /ВерсФорм="5\.03"/);
    assert.match(output, /<СвСчФакт НомерДок="42" ДатаДок="12\.12\.2026">/);
    assert.match(output, /<СумНал><СумНал>22\.00<\/СумНал><\/СумНал>/);
    assert.match(output, /<СумНал><БезНДС>без НДС<\/БезНДС><\/СумНал>/);
    assert.match(output, /СтТовБезНДСВсего="200\.00" СтТовУчНалВсего="222\.00"/);
    assert.match(output, /<СумНалВсего><СумНал>22\.00<\/СумНал><\/СумНалВсего>/);
    assert.match(UpdFns970Generator.generateXml([records[1]], exportHeader).xmlString,
        /<СумНалВсего><БезНДС>без НДС<\/БезНДС><\/СумНалВсего>/);
    assert.deepEqual(UpdXmlImporter.parse(result.arrayBuffer).records.map(r => [r.NDS, r.SUMSNDS]),
        [[22, 22], ['без НДС', 0]]);
    assert.throws(() => UpdFns970Generator.generateXml(records, { ...exportHeader, SIGNER_FIRST: '' }), /Подписант/);
    assert.throws(() => UpdFns970Generator.generateXml([{ ...records[0], SUMSNDS: 21 }], exportHeader),
        /не соответствует ставке/);
});

const order = (price = 10, extra = {}) => ({ CODEPST: '123456', NAME: 'Тест', PRICE: price, QNT: 1, NUMZ: 42, ...extra });
const delivery = (price = 10, extra = {}) => ({ CODEPST: '123456', NAME: 'Тест', PRICE2: price, QNT: 1, ...extra });

test('сверка пересчитывает невалидные суммы и не зависит от перестановки партий', () => {
    const rows = [delivery(20, { SER: 'B', SUMSTR: '20x' }), delivery(10, { SER: 'A', SUMSTR: 'не указано' })];
    const expected = ReconcilerService.reconcile([order(10), order(20)], rows);
    assert.deepEqual(ReconcilerService.reconcile([order(10), order(20)], rows.toReversed()), expected);
    assert.equal(expected.totalDeliveredSum, 30);
    assert.equal(expected.discrepancies.length, 0);
    assert.equal(ReconcilerService.reconcile([order()], [delivery(10.555, { SUMSTR: 'пусто' })]).totalDeliveredSum, 10.56);
    const mixed = ReconcilerService.reconcile(
        [order(10, { EAN13: '0000000000001' }), order(20, { EAN13: '0000000000002' })],
        [delivery(20, { EAN13: '0000000000002' }), delivery(10, { EAN13: '' })]
    );
    assert.equal(mixed.fulfilledUnits, 2);
    assert.equal(mixed.discrepancies.length, 0);
});

test('сверка 12 000 повторных строк с каждой стороны (индекс и последовательное списание)', t => {
    const count = 12000;
    const orders = Array.from({ length: count }, () => order());
    const lots = Array.from({ length: count }, (_, i) => delivery(10, { SER: String(i) }));
    const start = performance.now();
    const result = ReconcilerService.reconcile(orders, lots);
    const elapsed = performance.now() - start;
    assert.equal(result.fulfilledUnits, count);
    assert.deepEqual(result.discrepancies, []);
    assert.ok(elapsed < 1500, 'индексированная сверка: ' + elapsed.toFixed(1) + ' мс');
    t.diagnostic(elapsed.toFixed(1) + ' мс');
});

async function sqlLibrary() {
    const filename = fileURLToPath(path('js/vendor/sql-wasm.js'));
    const source = await readFile(filename, 'utf8');
    const run = runInThisContext('(function(module,exports,require,__dirname,__filename){' + source + '\n})');
    const module = { exports: {} };
    run(module, module.exports, createRequire(filename), dirname(filename), filename);
    return module.exports({ wasmBinary: await readFile(path('js/vendor/sql-wasm.wasm')) });
}

test('две Mini-ERP вкладки используют одну ревизию, устаревшая запись отклоняется и перечитывает базу', async t => {
    globalThis.indexedDB = new IDBFactory();
    const sql = await sqlLibrary();
    globalThis.window = Object.assign(new EventTarget(), { initSqlJs: async () => sql });
    class TabA extends SQLiteWasmService {}
    class TabB extends SQLiteWasmService {}
    t.after(() => {
        for (const tab of [TabA, TabB]) { tab.channel?.close(); tab.db?.close(); }
        delete globalThis.window;
    });

    const legacy = new sql.Database();
    legacy.run('CREATE TABLE legacy_record (value INTEGER); INSERT INTO legacy_record VALUES (25);');
    const idb = await TabA._openIndexedDB();
    await new Promise(resolve => {
        const tx = idb.transaction('databases', 'readwrite');
        tx.objectStore('databases').put(legacy.export().buffer, 'main_erp_db');
        tx.oncomplete = resolve;
    });
    idb.close();
    legacy.close();

    await Promise.all([TabA.initDatabase(), TabB.initDatabase()]);
    assert.equal(TabB.db.exec('SELECT value FROM legacy_record')[0].values[0][0], 25);
    const notice = once(window, 'pharmagate-erp-change', { signal: AbortSignal.timeout(2000) });
    assert.deepEqual(await TabA.bulkInsertProducts([{ CODEPST: '123456', NAME: 'Препарат А', NDS: 22 }]),
        { count: 1, persisted: true });
    assert.equal((await notice)[0].detail.revision, 1);
    await assert.rejects(TabB.logDefectura([order(10)]), { code: 'ERP_REVISION_CONFLICT' });
    assert.equal(TabB.snapshotRevision, 1);
    assert.equal(TabB.db.exec('SELECT count(*) FROM defectura_log')[0].values[0][0], 0);
    assert.deepEqual(await TabB.logDefectura([order(10)]), { count: 1, persisted: true });
    const saved = await TabB._loadDatabaseFromIndexedDB();
    const db = new sql.Database(new Uint8Array(saved.buffer));
    t.after(() => db.close());
    assert.equal(saved.revision, 2);
    assert.equal(db.exec('SELECT count(*) FROM products')[0].values[0][0], 1);
    assert.equal(db.exec('SELECT count(*) FROM defectura_log')[0].values[0][0], 1);
    const imported = await TabB.importAccessTable('reference.mdb', {
        name: 'Проверка', columns: [{ name: 'Name', type: 'text' }], rowCount: 1
    }, [{ Name: 'Строка Access' }]);
    assert.equal(imported.persisted, true);
    assert.deepEqual(TabB.readImportedAccessTable(imported.id).records, [{ Name: 'Строка Access' }]);
    assert.equal((await TabB.executeConsoleSql('UPDATE products SET nds = 0', { confirmed: true })).persisted, true);
    assert.equal(TabB.lookupByCode('123456').nds, 0);
    await assert.rejects(TabB.executeConsoleSql('DROP TABLE products', { confirmed: true }), /служебных таблиц/);
    const before = TabB.db;
    TabB._saveDatabaseToIndexedDB = async () => { throw Error('quota'); };
    await assert.rejects(TabB.bulkInsertProducts([{ CODEPST: '654321', NAME: 'Препарат Б' }]), /quota/);
    assert.equal(TabB.db, before);
    assert.equal(TabB.db.exec('SELECT count(*) FROM products')[0].values[0][0], 1);
});

function vaultFixture() {
    const fields = getNaklSchema();
    const nodes = new Map([
        ['gadgetStickyNotesText', { value: 'Старые заметки' }], ['gadgetNotesChars', {}],
        ['profileSelect', {}], ['m5ReconcileSource', {}]
    ]);
    const entry = documentStub;
    globalThis.document = {
        body: { inert: false },
        getElementById: name => nodes.get(name),
        querySelector: () => null,
        querySelectorAll: () => []
    };
    globalThis.localStorage = {
        value: 'Старые заметки',
        getItem() { return this.value; },
        setItem(key, value) { this.value = value; }
    };
    const studio = { editorId: 'old', editorDemo: false, scannerArchivePrefix: 'old-scans',
        scannerSavedRevision: 7, flushes: 0,
        async flushEditor() { this.flushes++; }, async flushScanner() { this.flushes++; },
        async beforeEditorReplace({ demo }) { this.editorDemo = demo; this.editorId = 'new'; },
        saveQueue: Promise.resolve(), vfs: new VFSManager({ name: 'vault-test-' + crypto.randomUUID(), indexedDB: new IDBFactory() }),
        editorChanged() {}, scannerChanged() {} };
    const app = {
        studio, driver: { id: 'nakl' }, schema: fields, activeFileName: 'old.dbf', activeEncoding: 'cp866',
        activeProfileKey: 'neofarm', records: [{ NAME: 'Старый документ' }], metaHeader: {},
        scanner: { lines: [], last: null, batchId: 'old-batch', generation: 1, stopCamera() {}, renderCard() {}, renderLines() {} },
        orderRecords: [], history: { undoStack: [], redoStack: [] }, currentReconciliation: null,
        setFormatDriver(format, schema) { this.driver = { id: format }; this.schema = schema; },
        _revalidateDocument() {}, _runReconciliation() {}, openApp() {}, _isDirtySinceSnapshot: false
    };
    const store = { snapshots: [], async put(value) { this.snapshots.push(value); } };
    const vault = new SessionVault(app, { store });
    vault.ready = true;
    const payload = {
        ...vault.capture(), notes: 'Новые заметки',
        editor: { ...vault.capture().editor, name: 'new.dbf', records: [{ NAME: 'Новый документ' }] },
        vfs: [{ id: 'item', parent: 'incoming', kind: 'file', name: 'file.txt', size: 3, data: 'YWJj' }]
    };
    return { vault, app, studio, payload, store, nodes, cleanup() {
        globalThis.document = entry; delete globalThis.localStorage;
    } };
}

test('Vault проверяет дерево и все поля схемы до сохранения текущего состояния', async t => {
    const { vault, studio, payload, cleanup } = vaultFixture();
    t.after(cleanup);
    payload.vfs.push({ id: 'child', parent: 'item', kind: 'folder', name: 'child' });
    await assert.rejects(vault.restore(payload, { portable: true }), /папка VFS/);
    payload.vfs.pop();
    payload.editor.schema.fields[0].synonyms = [10];
    await assert.rejects(vault.restore(payload, { portable: true }), /поля схемы/);
    assert.equal(studio.flushes, 0);
});

test('Vault откатывает состояние, заметки и импортированную папку при сбое после импорта', async t => {
    const { vault, app, studio, payload, store, cleanup } = vaultFixture();
    t.after(cleanup);
    const response = await studio.vfs.putFile(new File(['existing'], 'existing.txt'));
    const before = await studio.vfs.list();
    store.put = async () => { throw Error('ошибка контрольной точки'); };
    await assert.rejects(vault.restore(payload, { portable: true }), /ошибка контрольной точки/);
    assert.deepEqual(await studio.vfs.list(), before);
    assert.equal(await (await studio.vfs.get(response.id)).body.text(), 'existing');
    assert.equal(app.records[0].NAME, 'Старый документ');
    assert.equal(app.activeFileName, 'old.dbf');
    assert.equal(studio.editorId, 'old');
    assert.equal(studio.scannerArchivePrefix, 'old-scans');
    assert.equal(localStorage.value, 'Старые заметки');
    assert.equal(document.body.inert, false);
    assert.equal(vault.restoring, false);
    store.put = async record => store.snapshots.push(record);
    assert.equal(await vault.restore(payload, { portable: true }), true);
    assert.equal(app.activeFileName, 'new.dbf');
    assert.equal(localStorage.value, 'Новые заметки');
    assert.equal((await decodeShift(store.snapshots[0].blob)).editor.name, 'new.dbf');
    assert.ok((await studio.vfs.list()).find(n => n.name === 'file.txt'));
});

test('Vault возвращает документ и скан-лист после сбоя применения в интерфейсе', async t => {
    const { vault, app, studio, payload, store, cleanup } = vaultFixture();
    t.after(cleanup);
    app.scanner.lines = [{ scan: {}, product: {}, source: 'Тест', quantity: 1 }];
    const scannerBefore = structuredClone(app.scanner.lines);
    payload.scanner.batch = 'new-batch';
    let calls = 0;
    app.scanner.renderCard = () => { if (++calls === 1) throw Error('ошибка отображения скана'); };
    await assert.rejects(vault.restore(payload, { portable: true }), /ошибка отображения скана/);
    assert.deepEqual(app.scanner.lines, scannerBefore);
    assert.equal(app.scanner.batchId, 'old-batch');
    assert.equal(app.activeFileName, 'old.dbf');
    assert.equal(studio.editorId, 'old');
    assert.equal(store.snapshots.length, 0);
});

test('экспорт DBF завершает Worker по таймауту и messageerror, успешный ответ возвращает буфер', async t => {
    class MockWorker extends EventTarget {
        static instances = [];
        constructor() { super(); MockWorker.instances.push(this); }
        postMessage(message) { this.message = message; }
        terminate() { this.terminated = true; }
    }
    globalThis.Worker = MockWorker;
    t.after(() => { delete globalThis.Worker; });
    const app = Object.create(PharmaGateWebOS.prototype);
    await assert.rejects(app._exportDbfInWorker([], [], 'cp866', null, 10), { code: 'WORKER_TIMEOUT' });
    assert.equal(MockWorker.instances[0].terminated, true);
    const failed = app._exportDbfInWorker([], [], 'cp866');
    MockWorker.instances[1].dispatchEvent(new Event('messageerror'));
    await assert.rejects(failed, /обмена данными/);
    assert.equal(MockWorker.instances[1].terminated, true);
    const done = app._exportDbfInWorker([], [], 'cp866');
    const worker = MockWorker.instances[2], buffer = new ArrayBuffer(8);
    worker.dispatchEvent(new MessageEvent('message', { data: { taskId: worker.message.taskId, type: 'done', result: { buffer } } }));
    assert.equal(await done, buffer);
    assert.equal(worker.terminated, true);
    const large = app._calculateReconciliation(Array(4000).fill(order()), []);
    const rec = MockWorker.instances[3];
    assert.equal(rec.message.action, 'RECONCILE');
    rec.dispatchEvent(new MessageEvent('message', { data: { taskId: rec.message.taskId, type: 'done', result: { orderedUnits: 4000 } } }));
    assert.deepEqual(await large, { orderedUnits: 4000 });
});

test('Express возвращает 404 для отсутствующих статических ресурсов, HTML-навигация и валидный ресурс доступны', async t => {
    const server = createDevApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const url = 'http://127.0.0.1:' + server.address().port;
    for (const ext of ['js', 'css', 'wasm', 'json']) {
        const response = await fetch(url + '/missing/asset.' + ext + '?build=2026.8.2');
        assert.equal(response.status, 404);
        assert.match(response.headers.get('content-type'), /text\/plain/);
    }
    assert.equal((await fetch(url + '/missing.js', { method: 'HEAD' })).status, 404);
    assert.equal((await fetch(url + '/route')).status, 200);
    assert.equal((await fetch(url + '/sw.js')).status, 200);
});

test('релиз 2026.8.2 сохраняет 692 DOM ID и 91 путь офлайн-кеша', async () => {
    const html = await readFile(path('index.html'), 'utf8');
    const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(m => m[1]);
    const sw = await readFile(path('sw.js'), 'utf8');
    const assets = [...sw.split('];', 1)[0].matchAll(/'(\.\/[^']*)'/g)].map(m => m[1]);
    assert.equal(ids.length, 692);
    assert.equal(new Set(ids).size, 692);
    assert.equal(assets.length, 91);
    assert.equal(new Set(assets).size, 91);
    assert.equal(APP_CONFIG.version, '2026.8.2');
    assert.match(sw, /CACHE_NAME = 'pharmagate-pwa-v2026\.8\.2'/);
});
