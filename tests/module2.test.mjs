import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GridController } from '../js/ui/grid_controller.js';
import { HistoryManager } from '../js/engine/history_manager.js';
import { FLKEngine } from '../js/domain/flk_engine.js';
import { FormatRegistry } from '../js/domain/formats/format_registry.js';
import { GS1BarcodeValidator } from '../js/engine/pharma_math.js';

// Контрактный double DOM/Tabulator: порядок getRows/getData намеренно меняется при сортировке.
class Element {
    constructor(tag = 'div') {
        this.tagName = tag.toUpperCase(); this.children = []; this.attributes = {}; this.dataset = {};
        this.listeners = {}; this.isConnected = true; this.style = {};
        const classes = new Set();
        this.classList = { add: (...v) => v.forEach(x => classes.add(x)), remove: (...v) => v.forEach(x => classes.delete(x)), contains: x => classes.has(x) };
    }
    append(...elements) { this.children.push(...elements); }
    replaceChildren(...elements) { this.children = elements; }
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(key, listener) { (this.listeners[key] ||= []).push(listener); }
    querySelectorAll(selector) { return selector === '.tabulator-row' ? [] : this.children.filter(x => selector === '[data-grid-font]' ? x.dataset?.gridFont : x.dataset?.gridFilter); }
    querySelector(selector) { return selector === '[data-grid-count]' ? this.children[0] : null; }
    scrollIntoView(options) { this.scrolled = options; }
    async click() { for (const listener of this.listeners.click || []) await listener({ stopPropagation() { this.stopped = true; } }); }
}
class Cell {
    constructor(row, field) { this.row = row; this.field = field; this.element = new Element(); }
    getRow() { return this.row; } getField() { return this.field; } getElement() { return this.element; }
    getValue() { return this.row.data[this.field]; } getOldValue() { return this.old; }
    getColumn() { return this.field; }
}
class Row {
    constructor(table, data) { this.table = table; this.data = { ...data }; this.element = new Element(); this.cells = table.options.columns.filter(c => c.field).map(c => new Cell(this, c.field)); }
    getData() { return this.data; } getCells() { return this.cells; } getElement() { return this.element; }
    getPosition() { return this.table.getRows('active').indexOf(this) + 1; }
    update(data) { Object.assign(this.data, data); return Promise.resolve(); }
    select() { this.table.selected.add(this); this.table.emit('rowSelectionChanged'); }
}
class TabulatorDouble {
    constructor(element, options) { this.options = options; this.events = {}; this.selected = new Set(); this.filter = null; this.sort = null; this.setData(options.data); }
    on(event, callback) { (this.events[event] ||= []).push(callback); }
    emit(event, ...args) { for (const callback of this.events[event] || []) callback(...args); }
    setData(data) { this.rows = data.map(record => new Row(this, record)); this.selected.clear(); return Promise.resolve(); }
    getRows(range) { let rows = [...this.rows]; if (range === 'active' && this.filter) rows = rows.filter(row => this.filter(row.data)); if (this.sort) rows.sort(this.sort); return rows; }
    getData() { return this.getRows().map(r => r.data); }
    getRow(id) { return this.rows.find(row => row.data[this.options.index] === id || row.element === id) || false; }
    getSelectedRows() { return [...this.selected]; }
    getSelectedData() { return this.getSelectedRows().map(row => row.data); }
    deselectRow() { this.selected.clear(); this.emit('rowSelectionChanged'); }
    setFilter(filter) { this.filter = filter; this.emit('renderComplete'); }
    clearFilter() { this.filter = null; this.emit('renderComplete'); }
    getFilters() { return this.filter ? [this.filter] : []; }
    scrollToRow(row) { this.lastScrolled = row; row.element.isConnected = true; return Promise.resolve(); }
    scrollToColumn(field) { this.lastColumn = field; return Promise.resolve(); }
    redraw() { this.redraws = (this.redraws || 0) + 1; }
    destroy() {}
}
const store = new Map();
const ids = new Map();
const font = new Element();
for (const size of ['sm', 'md', 'lg']) { const button = new Element('button'); button.dataset.gridFont = size; font.append(button); }
const quick = new Element();
for (const filter of ['all', 'critical', 'warning', 'jnvlp', 'marking']) { const button = new Element('button'); button.dataset.gridFilter = filter; button.append(new Element('span')); quick.append(button); }
ids.set('gridFontSizeSwitcher', font); ids.set('gridQuickFilters', quick); ids.set('gridQuickFilterStatus', new Element()); ids.set('issuesListContainer', new Element());
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
globalThis.document = { getElementById: id => ids.get(id) || null, addEventListener() {}, createElement: tag => new Element(tag), createTextNode: text => ({ textContent: text }), body: new Element() };
globalThis.window = { Tabulator: TabulatorDouble, matchMedia: () => ({ matches: false }) };
const { PharmaGateWebOS } = await import('../js/app.js');
const driver = FormatRegistry.getById('nakl');
const schema = driver.getSchema();
const issue = (rowIndex, field, severity = 'WARNING', code = 'TEST', fixable = true, techText = 'TEST') => ({ rowIndex, field, severity, code, fixable, techText, userText: 'Тест <img src=x onerror=alert(1)>' });
const sample = () => [
    { NAME: 'Z', CODEPST: '01', REGPRC: '12,5', MARK: 0, RAW_CIS_ARRAY: [' '] },
    { NAME: 'A', CODEPST: '02', REGPRC: 0, MARK: '1' },
    { NAME: 'M', CODEPST: '03', REGPRC: -1, SGTIN: 'ABC' },
    { NAME: 'B', CODEPST: '04', RAW_CIS_ARRAY: ['', 'KIZ1', 'KIZ2'] },
    { NAME: 'B', CODEPST: '04', RAW_CIS_ARRAY: ['', 'KIZ1', 'KIZ2'] },
    { NAME: 'C', CODEPST: '05', MARK: '0', SGTIN: '0', RAW_CIS_ARRAY: [' ', null, '0'] }
];
const makeGrid = (records = sample(), issues = [], built = true) => {
    const history = new HistoryManager();
    const grid = new GridController(new Element(), { driver, onDataChanged: (data, patch) => history.pushPatch(patch) });
    grid.initGrid(schema, records, issues, driver);
    if (built) grid.tabulator.emit('tableBuilt');
    return { grid, history, table: grid.tabulator };
};
const indexes = grid => grid.tabulator.getRows('active').map(row => grid._getRowIndex(row));
const sorted = table => { table.sort = (a, b) => a.data.NAME.localeCompare(b.data.NAME); };

test('S/M/L: восстановление, ARIA, сохранение, некорректное значение', () => {
    store.set('pharmagate_grid_font_size', 'lg');
    const { grid, table } = makeGrid();
    assert.equal(grid.fontSize, 'lg'); assert(grid.container.classList.contains('grid-font-lg'));
    assert.equal(font.children[2].attributes['aria-pressed'], 'true');
    assert(grid.setFontSize('sm')); assert.equal(store.get('pharmagate_grid_font_size'), 'sm');
    assert(grid.container.classList.contains('grid-font-sm')); assert(!grid.container.classList.contains('grid-font-lg'));
    assert.equal(grid.setFontSize('xx'), false); assert(table.redraws > 0);
    store.set('pharmagate_grid_font_size', 'broken'); assert.equal(makeGrid().grid.fontSize, 'md');
});

test('Таблетки считают строки, а не замечания; пересечение критической и warning на одной ячейке', () => {
    const remarks = [issue(1,'NAME','CRITICAL'), issue(1,'NAME','WARNING'), issue(1,'QNT','CRITICAL'), issue(2,'NAME','WARNING'), issue(2,'NAME','WARNING'), issue(0,'GLOBAL','CRITICAL'), issue(99,'QNT','CRITICAL')];
    const { grid, table } = makeGrid(sample(), remarks); sorted(table);
    assert.deepEqual(grid.quickCounts, { all: 6, critical: 1, warning: 2, jnvlp: 1, marking: 4 });
    const original = grid.records.slice();
    for (const [filter, expected] of [['critical',[0]], ['warning',[1,0]], ['jnvlp',[0]], ['marking',[1,3,4,2]], ['all',[1,3,4,5,2,0]]]) {
        assert(grid.applyQuickFilter(filter)); assert.deepEqual(indexes(grid), expected); assert.deepEqual(grid.records, original);
    }
    assert.equal(grid.applyQuickFilter('bad'),false);
    assert.equal(grid.getIssueForCell(table.getRow(grid._viewId(0)), 'NAME').severity,'CRITICAL');
});

test('Телепорт раскрывает скрытую строку, сохраняет сортировку, подсвечивает нужную ячейку 1.5 с', async () => {
    const { grid, table } = makeGrid(sample(), [issue(1,'NAME','CRITICAL')]); sorted(table);
    grid.applyQuickFilter('marking');
    const row = table.getRow(grid._viewId(0)); row.element.isConnected = false;
    assert(await grid.teleportToIssue(issue(1,'NAME')));
    assert.equal(table.lastScrolled,row); assert.equal(grid.quickFilter,'all'); assert.equal(indexes(grid).at(-1),0);
    assert.deepEqual(table.getSelectedRows(),[row]);
    const target = row.getCells().find(c => c.field === 'NAME').element;
    assert(target.classList.contains('grid-cell-target')); assert.equal(target.scrolled.behavior,'smooth');
    await new Promise(resolve => setTimeout(resolve, 1550));
    assert(!target.classList.contains('grid-cell-target')); assert.equal(await grid.teleportToIssue(issue(0,'GLOBAL')),false);
});

test('Одинаковые записи, сортировка + фильтр: редактирование и Undo/Redo по исходному индексу', () => {
    const records = sample(); const { grid, table, history } = makeGrid(records); sorted(table); grid.applyQuickFilter('marking');
    const row = table.getRow(grid._viewId(4)); const cell = row.cells.find(c => c.field === 'NAME');
    table.emit('cellEditing',cell); cell.old = 'B'; row.data.NAME = 'Исправлено'; table.emit('cellEdited',cell);
    assert.equal(grid.records[3].NAME,'B'); assert.equal(grid.records[4].NAME,'Исправлено');
    assert.equal(history.undoStack[0].index,4); assert(!Object.hasOwn(grid.records[4],grid._viewKey));
    const undo = history.undo(grid.records); grid.applyHistoryPatchToView(undo.patch,undo.records);
    assert.equal(grid.records[4].NAME,'B'); assert.equal(row.data.NAME,'B');
    const redo = history.redo(grid.records); grid.applyHistoryPatchToView(redo.patch,redo.records);
    assert.equal(row.data.NAME,'Исправлено');
});

test('Удаление под сортировкой, восстановление индексов, старый RowComponent не редактирует новую строку', async () => {
    const { grid, table, history } = makeGrid(); sorted(table); grid.applyQuickFilter('marking');
    const old = table.getRow(grid._viewId(1)); old.select(); table.getRow(grid._viewId(4)).select();
    assert.equal(grid.deleteSelectedRows(),2); await grid._viewReady;
    assert.deepEqual(grid.records.map(r=>r.NAME),['Z','M','B','C']); assert.equal(grid._getRowIndex(old),-1);
    const undo = history.undo(grid.records); grid.applyHistoryPatchToView(undo.patch,undo.records); await grid._viewReady;
    assert.deepEqual(grid.records,sample()); assert.deepEqual(indexes(grid),[1,3,4,2]);
    assert.equal(grid.quickCounts.marking,4);
});

test('Добавление до tableBuilt, два одинаковых объекта, нет служебных полей в данных и истории', async () => {
    const { grid, table, history } = makeGrid([],[],false);
    grid.addRow({NAME:'New',MARK:1}); assert.equal(grid.getRecords().length,1);
    table.emit('tableBuilt'); await grid._viewReady;
    const record = {NAME:'Same',CODEPST:'X',SGTIN:'s'};
    await grid.addRows([record,record]);
    assert.equal(grid.records.length,3); assert.equal(grid.quickCounts.marking,3);
    assert.notEqual(table.getRows()[1].data[grid._viewKey],table.getRows()[2].data[grid._viewKey]);
    assert(grid.records.every(r=>!Object.hasOwn(r,grid._viewKey)));
    assert(history.undoStack.every(p=>p.rows.every(r=>!Object.hasOwn(r,grid._viewKey))));
});

test('Режим без ФЛК сохраняет стабильные индексы и предметные счётчики', () => {
    const price = FormatRegistry.getById('price'); const {grid,table} = makeGrid();
    grid.initGrid(price.getSchema(),sample(),[issue(1,'NAME','CRITICAL')],price); grid.tabulator.emit('tableBuilt');
    assert.equal(grid.quickCounts.critical,0); assert.equal(grid.quickCounts.marking,4); assert.equal(grid.quickFilter,'all');
    assert.equal(grid._getRowIndex(table.getRows()[0]),-1);
});

test('Ручной режим: устаревшие замечания и кнопки недоступны, счётчик показывает ожидание', () => {
    const { grid, table } = makeGrid(sample(),[issue(1,'NAME','CRITICAL')]); grid.applyQuickFilter('critical');
    const row = table.getRow(grid._viewId(0)); const cell = row.cells.find(c=>c.field==='NAME');
    table.emit('cellEditing',cell); row.data.NAME='Changed'; table.emit('cellEdited',cell);
    assert(grid.auditPending); assert.equal(quick.children[1].children[0].textContent,'—');
    assert.equal(indexes(grid).length,6); assert.equal(grid.getIssueForCell(row,'NAME'),null);
    grid.updateIssues([issue(2,'NAME','CRITICAL')]); assert.deepEqual(indexes(grid),[1]);
});

const validRecord = (overrides = {}) => ({ NAME:'Препарат', CODEPST:'A1', SER:'ABC', NDOC:'10', DATEDOC:'2026-11-02', PODRCD:'101', QNT:2, PRICE1:10, PRICE2:11, PRICE2N:10, SUMSTR:22, SUMSNDS:2, NDS:10, GDATE:'2035-01-01', CNTR:'Россия', ...overrides });
const findIssue = (records, field, code, profile='neofarm') => FLKEngine.validateDocument(schema, records,profile).find(i=>i.field===field&&i.code===code);

test('Разрешённые исправления: сумма/НДС, шапка, контрольная цифра, нулевой GUID, перенос РУ', () => {
    const first = validRecord();
    const wrong = validRecord({CODEPST:'A2', SUMSTR:1, SUMSNDS:1, NDOC:'11', EAN13:'4601234567890', SUBJID:'00000000-0000-0000-0000-000000000000', NUMGTD:'РЗН 12345', SERTIF:'-'});
    const records = [first,wrong];
    const expected = [['SUMSTR','ERR_MATH_BALANCE',{SUMSTR:22,SUMSNDS:2}],['NDOC','ERR_HEADER_DESYNC',{NDOC:'10'}],['SUBJID','ERR_MDLP_SUBJID_GUID',{SUBJID:''}],['NUMGTD','ERR_GTD_VS_RU_CLASSIFICATION',{NUMGTD:'б/гтд',SERTIF:'РЗН 12345'}]];
    for (const [field,code,changes] of expected) assert.deepEqual(FLKEngine.getSafeIssueRepair(findIssue(records,field,code),records,schema),changes,field);
    const broken = '460123456789' + ((Number(GS1BarcodeValidator.calculateModulo10('460123456789'))+1)%10);
    wrong.EAN13=broken;
    const plan = FLKEngine.getSafeIssueRepair(findIssue(records,'EAN13','ERR_INVALID_EAN13'),records,schema);
    assert(GS1BarcodeValidator.validateBarcode(plan.EAN13)); assert.equal(plan.EAN13.slice(0,12),broken.slice(0,12));
    assert.equal(wrong.SUMSTR,1); // план не мутирует документ
});

test('Не угадываем срок годности, серию, цену, количество, отсутствующие цифры, маркированный GTIN и чужой РУ', () => {
    const row = validRecord({MARK:1,GTIN:'04601234567890',EAN13:'46012',SUBJID:'00000000-1111-2222-3333-444444444444',NUMGTD:'РЗН 12345',SERTIF:'Другой РУ'});
    for (const [field,code] of [['GDATE','ERR_SHORT_SHELF_LIFE'],['SER','ERR_KATREN_SER_MISSING'],['PRICE1','ERR_KATREN_PRICE1_MISSING'],['PRICE2','ERR_PRICE_MARKUP_ANOMALY'],['QNT','ERR_ANOMALOUS_QUANTITY'],['EAN13','ERR_INVALID_EAN13'],['GTIN','ERR_INVALID_EAN13'],['SUBJID','ERR_MDLP_SUBJID_GUID'],['NUMGTD','ERR_GTD_VS_RU_CLASSIFICATION']]) {
        assert.equal(FLKEngine.getSafeIssueRepair(issue(1,field,'WARNING',code),[row],schema),null,field);
    }
    assert.equal(FLKEngine.getSafeIssueRepair(issue(1,'SUMSTR','WARNING','ERR_MATH_BALANCE',false),[row],schema),null);
});

function makeApp(records, mode='manual') {
    const { grid, table, history } = makeGrid(records); sorted(table);
    const app = Object.create(PharmaGateWebOS.prototype);
    Object.assign(app,{driver,schema,records,history,mainGrid:grid,issues:[],activeProfileKey:'neofarm',metaHeader:{},flkAuditMode:mode,_flkDebounceTimer:null,_updateDocumentSummary(){},_updateUndoCounter(){},_showToast(text){this.lastToast=text;}});
    app._revalidateDocument(true);
    return { app,grid,table,history };
}

test('Карточка и кнопка: исправление через реальный app + реальный FLK + HistoryManager даже при manual, Undo/Redo одной записи', async () => {
    const first = validRecord({CODEPST:'01',NAME:'Z'}); const second = validRecord({CODEPST:'02',NAME:'A',SUMSTR:9,SUMSNDS:1});
    const { app, grid, table, history } = makeApp([first,second]); grid.applyQuickFilter('warning');
    const old = app.issues.find(i=>i.code==='ERR_MATH_BALANCE'); assert(old);
    const list = ids.get('issuesListContainer'); const card = list.children.find(c=>c.children.some(el=>el.className==='grid-issue-fix'));
    assert(card); assert.equal(card.children[0].tagName,'BUTTON');
    await card.click(); assert.deepEqual(table.getSelectedRows(),[table.getRow(grid._viewId(1))]);
    await card.children[1].click(); assert.equal(app.records[1].SUMSTR,22); assert.equal(app.records[1].SUMSNDS,2);
    assert.strictEqual(app.records[0],first); assert.equal(history.depth,1); assert.equal(history.undoStack[0].index,1);
    assert.equal(app.issues.some(i=>i.code==='ERR_MATH_BALANCE'),false); assert.equal(grid.quickCounts.warning,0);
    assert.equal(app.flkAuditMode,'manual'); assert(app._isDirtySinceSnapshot);
    assert.equal(app._repairSingleIssue(old),false); assert.equal(history.depth,1);
    app.undo(); assert.equal(app.records[1].SUMSTR,9); assert.equal(app.records[1].SUMSNDS,1); assert.strictEqual(app.records[0],first);
    app.redo(); assert.equal(app.records[1].SUMSTR,22); assert.strictEqual(app.records[0],first); grid._clearPulse();
});

test('Проверка кандидата отклоняет синхронизацию шапки, если возникнет дубликат', () => {
    const {app,history} = makeApp([validRecord(),validRecord({NDOC:'11'})]);
    const target=app.issues.find(i=>i.code==='ERR_HEADER_DESYNC'); assert(target);
    assert.equal(app._repairSingleIssue(target),false); assert.equal(history.depth,0); assert.equal(app.records[1].NDOC,'11');
});

test('Глобальное замечание и небезопасное исправление не получают кнопки, текст не вставляется как HTML', () => {
    const {app}=makeApp([validRecord()]); app.issues=[issue(0,'GLOBAL','CRITICAL'),issue(1,'GDATE','WARNING','ERR_SHORT_SHELF_LIFE')]; app._renderIssueJournal();
    const cards=ids.get('issuesListContainer').children; assert.equal(cards[0].children[0].tagName,'DIV'); assert.equal(cards[1].children[0].tagName,'BUTTON');
    assert(cards.every(card=>card.children.length===1)); assert.equal(cards[1].children[0].children[1].textContent,app.issues[1].userText);
});

test('Разметка, CSS и Service Worker: контролы, размеры, статусы и кеширование', () => {
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'); const css=readFileSync(new URL('../css/tabulator_custom.css',import.meta.url),'utf8'); const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]); assert.equal(new Set(ids).size,ids.length);
    for(const id of ['gridSearchInput','gridFontSizeSwitcher','gridQuickFilters','tabulatorGridContainer','issuesListContainer']) assert(ids.includes(id));
    assert(html.indexOf('id="gridQuickFilters"')<html.indexOf('id="tabulatorGridContainer"'));
    for(const [size,px] of [['sm',11],['md',13],['lg',15]]) assert.match(css,new RegExp(`grid-font-${size}.*${px}px`));
    assert.match(css,/font-variant-numeric:\s*tabular-nums/); assert.match(css,/grid-target-pulse 500ms ease-in-out 3/);
    assert.match(sw,/pharmagate-pwa-v2026\.2\.20/); for (const file of ['css/tabulator_custom.css','js/app.js','js/domain/flk_engine.js','js/ui/grid_controller.js','js/engine/subsystem_kernel.js']) assert(sw.includes(`'./${file}'`));
});
