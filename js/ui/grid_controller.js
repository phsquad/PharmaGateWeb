import { numericExpression } from '../domain/scanner_engine.js';
import { EdgeCaseGuard, decimal, vatRate } from '../engine/edge_case_guard.js';
/**
 * js/ui/grid_controller.js - Универсальный виртуальный табличный контроллер Tabulator.js.
 * 
 * Архитектура: Strategy / Plugin Host.
 * Контроллер полностью независим от конкретных форматов DBF (накладные, прайсы, отказы).
 * Вся специфичная логика колонок, редакторов, подсветки ФЛК и обработки ячеек
 * делегируется активному драйверу формата (FormatDriver).
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { FormatRegistry } from '../domain/formats/format_registry.js';
import { PharmaMath } from '../engine/pharma_math.js';

export class GridController {
    /**
     * @param {HTMLElement|string} container - Контейнер DOM для таблицы Tabulator
     * @param {Object} options
     * @param {Function} [options.onDataChanged] - Колбэк при изменении массива записей и патче истории
     * @param {Function} [options.onSelectionChanged] - Колбэк при смене выделения строк
     * @param {Object} [options.driver] - Начальный драйвер формата (по умолчанию NaklFormatDriver)
     */
    constructor(container, options = {}) {
        this.container = typeof container === 'string' ? document.querySelector(container) : container;
        this.tabulator = null;
        this.schema = null;
        this.records = [];
        this.issuesMap = new Map();
        this.quickFilter = 'all';
        this.quickCounts = { all: 0, critical: 0, warning: 0, jnvlp: 0, marking: 0 };
        this._rowFlags = [];
        this._viewRevision = 0;
        this._viewKey = '__pg_view_row';
        this._viewReady = Promise.resolve();
        this._navigation = 0;
        this._pulseTimer = null;
        this._pulseElement = null;
        this._issues = [];
        this.auditPending = false;
        this.fontSize = 'md';
        try {
            const saved = localStorage.getItem('pharmagate_grid_font_size');
            if (['sm', 'md', 'lg'].includes(saved)) this.fontSize = saved;
        } catch (_) {}
        this.isBuilt = false;
        this.pendingData = null;
        this._editingBefore = null;

        this.onEanLookup = options.onEanLookup || null;
        this.onDataChanged = options.onDataChanged || (() => {});
        this.onSelectionChanged = options.onSelectionChanged || (() => {});
        
        // Установка активного драйвера формата (Strategy Pattern)
        this.driver = options.driver || FormatRegistry.getById('nakl');
    }

    /**
     * Смена активного драйвера формата
     * @param {Object|string} driverOrId - Экземпляр драйвера или его строковый ID ('nakl', 'price' и др.)
     */
    setDriver(driverOrId) {
        this.driver = typeof driverOrId === 'string' 
            ? FormatRegistry.getById(driverOrId) 
            : (driverOrId || FormatRegistry.getById('nakl'));
    }

    /**
     * Обратная совместимость для старого кода
     * @deprecated Используйте setDriver(driverOrId)
     */
    setMode(mode) {
        this.setDriver(mode);
    }

    /**
     * Обратная совместимость для вызова инициализации прайса
     * @deprecated Используйте initGrid(schema, records, issues, driver)
     */
    initPriceGrid(schema, records = [], issues = []) {
        this.setDriver(FormatRegistry.getById('price'));
        this.initGrid(schema, records, issues || []);
    }

    /**
     * Главная точка сборки и инициализации виртуальной таблицы Tabulator
     * @param {Object} schema - Схема документа (DocumentSchema)
     * @param {Array<Object>} [records=[]] - Массив записей документа
     * @param {Array<Object>} [issues=[]] - Список замечаний ФЛК
     * @param {Object|string} [driver=null] - Драйвер формата (опционально)
     */
    initGrid(schema, records = [], issues = [], driver = null) {
        if (driver) {
            this.setDriver(driver);
        }

        this.schema = schema || this.driver.getSchema();
        this.records = records || [];
        this.quickFilter = 'all';
        this.auditPending = false;
        this.pendingData = null;
        this._resolveBuilt?.();
        this.isBuilt = false;
        this._clearPulse();
        this._viewKey = '__pg_view_row';
        while (this.records.some(record => Object.hasOwn(record, this._viewKey)) ||
            this.schema.fields.some(field => String(field.name).toLowerCase() === this._viewKey.toLowerCase())) this._viewKey += '_';
        this._buildIssuesMap(issues);
        this.setFontSize(this.fontSize, false);

        if (!this.container) return;

        // Корректное уничтожение предыдущего экземпляра таблицы перед пересборкой
        if (this.tabulator) {
            try {
                this.tabulator.destroy();
            } catch (err) {
                console.warn('[GridController] Ошибка при сбросе Tabulator:', err);
            }
            this.tabulator = null;
        }

        this.isBuilt = false;

        // Генерация колонок делегируется активному драйверу
        const columns = this.driver.getColumnDefinitions(
            this.schema,
            this.issuesMap,
            (row, field) => this.getIssueForCell(row, field)
        );
        columns.forEach(column => {
            if (column.formatter === 'rownum') {
                column.formatter = cell => {
                    const index = this._getRowIndex(cell.getRow());
                    return index < 0 ? '' : index + 1;
                };
                column.minWidth = 45;
                column.width = 65;
            }
            if (column.field && column.hozAlign === 'right') {
                column.cssClass = `${column.cssClass || ''} grid-numeric-cell`.trim();
            }
        });
        const placeholderText = `<div class='text-slate-400 py-12 text-center text-sm font-semibold'>${this.driver.title || 'Документ'} пуст. Загрузите или создайте документ.</div>`;

        const viewData = this._makeViewData();
        this.tabulator = new window.Tabulator(this.container, {
            index: this._viewKey,
            data: viewData,
            layout: "fitDataFill",
            virtualDom: true,
            virtualDomBuffer: 300,
            height: "100%",
            selectableRows: true,
            columns: columns,
            placeholder: placeholderText
        });

        const table = this.tabulator;
        let resolveBuilt;
        this._viewReady = new Promise(resolve => { resolveBuilt = resolve; });
        this._resolveBuilt = resolveBuilt;
        table.on('rowSelectionChanged', () => {
            if (this.tabulator !== table) return;
            this.onSelectionChanged(table.getSelectedRows().map(row => this.records[this._getRowIndex(row)]).filter(Boolean));
        });
        table.on('renderComplete', () => {
            if (this.tabulator === table) this._paintVisibleIssues();
        });
        this.tabulator.on("cellEditing", (cell) => {
            if (this.tabulator !== table) return;
            try {
                const row = cell.getRow();
                const field = cell.getField();
                const index = this._getRowIndex(row);
                this._editingBefore = index < 0 ? null : {
                    rowIndex: index, field, revision: this._viewRevision,
                    data: { ...this.records[index] }
                };
            } catch (e) {}
        });

        this.tabulator.on("cellEdited", (cell) => {
            if (this.tabulator === table) this._handleCellEdit(cell);
        });
        this.tabulator.on("cellEditCancelled", () => {
            if (this.tabulator === table) this._editingBefore = null;
        });

        table.on("tableBuilt", () => {
            if (this.tabulator !== table) { resolveBuilt(); return; }
            this.isBuilt = true;
            const queued = this.pendingData;
            this.pendingData = null;
            if (queued) {
                this._loadView(queued).finally(resolveBuilt);
            } else {
                this._syncQuickFilter();
                resolveBuilt();
            }
        });
    }

    // Идентификатор существует только в копиях для Tabulator, не в DBF/истории.
    _viewId(index) { return `${this._viewRevision}:${index}`; }

    _makeViewData() {
        this._viewRevision++;
        this._clearPulse();
        return this.records.map((record, index) => ({ ...record, [this._viewKey]: this._viewId(index) }));
    }

    _getRowIndex(row) {
        const id = row?.getData?.()?.[this._viewKey];
        if (typeof id !== 'string') return -1;
        const [revision, indexText, extra] = id.split(':');
        const index = Number(indexText);
        return extra === undefined && revision === String(this._viewRevision) &&
            Number.isInteger(index) && index >= 0 && index < this.records.length &&
            id === this._viewId(index) ? index : -1;
    }

    _loadView(data) {
        const table = this.tabulator;
        const revision = this._viewRevision;
        const previous=this._viewTable===table?this._viewReady:null;this._viewTable=table;
        const ready = Promise.resolve(previous).catch(()=>{}).then(() => {if(this.tabulator!==table||revision!==this._viewRevision)return;return table.setData(data);}).then(() => {
            if (this.tabulator !== table || revision !== this._viewRevision) return;
            this._syncQuickFilter();
            this._paintVisibleIssues();
        }).catch(error => console.warn('[GridController] setData:', error));
        this._viewReady = ready;
        return ready;
    }

    _replaceView() {
        if (!this.tabulator) return Promise.resolve();
        const data = this._makeViewData();
        if (!this.isBuilt) { this.pendingData = data; return this._viewReady; }
        return this._loadView(data);
    }

    _buildIssuesMap(issues = []) {
        this._previousIssueRows = new Set((this._issues || []).map(issue => issue.rowIndex - 1));
        this._issues = this.driver?.enableFlk && Array.isArray(issues) ? issues : [];
        this.issuesMap.clear();
        const weights = { CRITICAL: 3, WARNING: 2, INFO: 1 };
        this._rowFlags = this.records.map(record => ({
            critical: false, warning: false,
            jnvlp: PharmaMath.cleanDecimal(record.REGPRC, 0) > 0,
            marking: /^(?:1(?:[.,]0+)?|true|t|y|yes|да)$/i.test(String(record.MARK ?? '').trim()) ||
                GridController.hasMarkingCode(record.SGTIN) ||
                (Array.isArray(record.RAW_CIS_ARRAY) && record.RAW_CIS_ARRAY.some(GridController.hasMarkingCode))
        }));
        for (const issue of this._issues) {
            const index = issue.rowIndex - 1;
            if (!Number.isInteger(issue.rowIndex) || !this._rowFlags[index]) continue;
            if (issue.severity === 'CRITICAL') this._rowFlags[index].critical = true;
            if (issue.severity === 'WARNING') this._rowFlags[index].warning = true;
            const key = `${issue.rowIndex}_${String(issue.field || '').trim().toUpperCase()}`;
            const old = this.issuesMap.get(key);
            if (!old || weights[issue.severity] > weights[old.severity]) this.issuesMap.set(key, issue);
        }
        this.quickCounts = { all: this.records.length, critical: 0, warning: 0, jnvlp: 0, marking: 0 };
        for (const flags of this._rowFlags) {
            for (const key of ['critical', 'warning', 'jnvlp', 'marking']) if (flags[key]) this.quickCounts[key]++;
        }
        this._renderQuickFilters();
    }

    static hasMarkingCode(value) {
        if (Array.isArray(value)) return value.some(GridController.hasMarkingCode);
        if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
        return typeof value === 'string' && !/^(?:|0+|null|none|нет|[-—]+)$/i.test(value.trim());
    }

    getIssueForCell(row, fieldName) {
        const index = this._getRowIndex(row);
        return index < 0 ? null : this.issuesMap.get(`${index + 1}_${String(fieldName || '').trim().toUpperCase()}`) || null;
    }

    setFontSize(size, persist = true) {
        if (!['sm', 'md', 'lg'].includes(size)) return false;
        this.fontSize = size;
        this.container?.classList.remove('grid-font-sm', 'grid-font-md', 'grid-font-lg');
        this.container?.classList.add(`grid-font-${size}`);
        document.getElementById('gridFontSizeSwitcher')?.querySelectorAll('[data-grid-font]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.gridFont === size));
        });
        if (persist) {
            try { localStorage.setItem('pharmagate_grid_font_size', size); } catch (_) {}
        }
        if (this.isBuilt) this.tabulator?.redraw(true);
        return true;
    }

    _renderQuickFilters() {
        const panel = document.getElementById('gridQuickFilters');
        panel?.querySelectorAll('[data-grid-filter]').forEach(button => {
            const key = button.dataset.gridFilter;
            button.setAttribute('aria-pressed', String(key === this.quickFilter));
            const count = button.querySelector('[data-grid-count]');
            if (count) count.textContent = this.auditPending && ['critical', 'warning'].includes(key) ? '—' : String(this.quickCounts[key]);
        });
        const status = document.getElementById('gridQuickFilterStatus');
        if (status) status.textContent = this.auditPending ? 'ФЛК: ожидается проверка' : '';
    }

    applyQuickFilter(filterType) {
        if (!Object.hasOwn(this.quickCounts, filterType)) return false;
        this.quickFilter = filterType;
        this._renderQuickFilters();
        this._syncQuickFilter();
        return true;
    }

    _syncQuickFilter() {
        if (!this.isBuilt || !this.tabulator) return;
        if (this.quickFilter === 'all' || (this.auditPending && ['critical', 'warning'].includes(this.quickFilter))) {
            if (!this.tabulator.getFilters || this.tabulator.getFilters().length) this.tabulator.clearFilter();
        } else this.tabulator.setFilter(data => {
            const index = this._getRowIndex({ getData: () => data });
            return Boolean(this._rowFlags[index]?.[this.quickFilter]);
        });
    }

    _clearPulse() {
        this._navigation++;
        if (this._pulseTimer !== null) clearTimeout(this._pulseTimer);
        this._pulseTimer = null;
        this._pulseElement?.classList.remove('grid-cell-target');
        this._pulseElement = null;
    }

    async teleportToIssue(issue) {
        const index = issue?.rowIndex - 1;
        if (!Number.isInteger(issue?.rowIndex) || index < 0 || index >= this.records.length || !this.tabulator) return false;
        this._clearPulse();
        const navigation = this._navigation;
        const revision = this._viewRevision;
        const table = this.tabulator;
        await this._viewReady;
        const current = () => this.tabulator === table && this._viewRevision === revision && this._navigation === navigation;
        if (!current() || !this.isBuilt) return false;
        try {
            // Скрытую строку раскрываем, сортировка при этом не меняется.
            if (this.quickFilter !== 'all' && !this._rowFlags[index]?.[this.quickFilter]) this.applyQuickFilter('all');
            const row = table.getRow(this._viewId(index));
            if (!row) return false;
            if (!table.getRows('active').some(active => this._getRowIndex(active) === index)) {
                this.applyQuickFilter('all');
                table.clearFilter(true);
            }
            const field = String(issue.field || '').trim().toUpperCase();
            const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.body?.classList.contains('no-animations');
            const behavior = reduceMotion ? 'instant' : 'smooth';
            const rowElement = row.getElement();
            if (!rowElement.isConnected) await this._scrollVirtualRow(table, row, reduceMotion, current);
            if (!current()) return false;
            const cell = row.getCells().find(item => String(item.getField() || '').toUpperCase() === field);
            if (cell && !cell.getElement().isConnected) {
                await table.scrollToColumn(cell.getColumn(), 'center', true);
            }
            if (!current()) return false;
            table.deselectRow();
            row.select();
            const target = cell?.getElement() || row.getElement();
            const holder = this.container?.querySelector('.tabulator-tableholder');
            if (holder?.scrollTo && target.getBoundingClientRect) {
                const viewport = holder.getBoundingClientRect();
                const rect = target.getBoundingClientRect();
                const vertical = row.getElement().getBoundingClientRect();
                const left = rect.left < viewport.left || rect.right > viewport.right
                    ? holder.scrollLeft + rect.left - viewport.left - (holder.clientWidth - rect.width) / 2
                    : holder.scrollLeft;
                holder.scrollTo({ top: holder.scrollTop + vertical.top - viewport.top - (holder.clientHeight - vertical.height) / 2, left, behavior });
            } else {
                target.scrollIntoView?.({ behavior, block: 'center', inline: 'nearest' });
            }
            this._pulseElement = target;
            target.classList.add('grid-cell-target');
            this._pulseTimer = setTimeout(() => {
                target.classList.remove('grid-cell-target');
                this._pulseTimer = null;
                this._pulseElement = null;
            }, 1500);
            return true;
        } catch (error) {
            console.warn('[GridController] Телепорт:', error);
            return false;
        }
    }

    // Для виртуальной строки Tabulator сначала вычисляет точную позицию.
    // Затем прокручиваем holder нативно, а при прерывании/неточности используем API таблицы.
    async _scrollVirtualRow(table, row, reduceMotion, current) {
        const holder = this.container?.querySelector('.tabulator-tableholder');
        const start = holder?.scrollTop;
        await table.scrollToRow(row, 'center', true);
        if (!current() || reduceMotion || !holder?.scrollTo || !Number.isFinite(start)) return;
        const end = holder.scrollTop;
        if (Math.abs(end - start) < 2) return;
        holder.scrollTo({ top: start, behavior: 'instant' });
        await new Promise(resolve => {
            let timer,finished=false;
            const finish = () => {
                if(finished)return;finished=true;clearTimeout(timer);
                holder.removeEventListener('scrollend', onEnd);
                resolve();
            };
            const onEnd = () => { if (Math.abs(holder.scrollTop - end) <= 2 || !current()) finish(); };
            holder.addEventListener('scrollend', onEnd);
            timer = setTimeout(finish, 1000);
            try{holder.scrollTo({ top: end, behavior: 'smooth' });}catch{finish();}
        });
        if (current() && (!row.getElement().isConnected || Math.abs(holder.scrollTop - end) > 2)) {
            await table.scrollToRow(row, 'center', true);
        }
    }

    _updateViewRow(row, index) {
        const record = this.records[index];
        const update = { ...record, [this._viewKey]: this._viewId(index) };
        // Undo может удалить поле, которого в исходной записи не было.
        for (const key of Object.keys(row.getData())) if (!Object.hasOwn(update, key)) update[key] = undefined;
        const result = row.update(update);
        Promise.resolve(result).catch(error => {
            console.warn('[GridController] row.update:', error);
            if (this._getRowIndex(row) === index) this._replaceView();
        });
        return result;
    }

    /**
     * Обработка редактирования ячейки — полностью делегируется активному драйверу
     * @private
     */
    _handleCellEdit(cell) {
        const row = cell.getRow();
        const index = this._getRowIndex(row);
        const field = cell.getField();
        const before = this._editingBefore?.rowIndex === index && this._editingBefore?.field === field &&
            this._editingBefore?.revision === this._viewRevision ? this._editingBefore.data : this.records[index];
        this._editingBefore = null;
        if (index < 0 || !before) return;
        const raw=cell.getValue(), key=field.toUpperCase();
        let input=raw;
        if(key==='QNT'&&typeof raw==='string'&&(/[+*/]/.test(raw)||/\d\s*-\s*\d/.test(raw))&&!/^\d+(?:[.,]\d+)?[eE][+-]?\d+$/.test(raw.trim())){try{input=String(numericExpression(raw));}catch(e){this._updateViewRow(row,index);globalThis.window?.PharmaGate?._showToast(e.message);return;}}
        const guard=EdgeCaseGuard.text(input,{identifier:/^(CODEPST|SER|EAN13|GTIN|SGTIN|KIZ|CIS)$/.test(key),gs1:/^(SGTIN|KIZ|CIS)$/.test(key)});
        const numberField=this.schema.fields.find(f=>f.name===key&&['N','F'].includes(f.type));
        if(guard.issues.some(x=>x.severity==='CRITICAL')||key==='NDS'&&Number.isNaN(vatRate(raw))||numberField&&decimal(input)!==null&&!Number.isFinite(decimal(input))&&key!=='NDS'||['EAN13','GTIN'].includes(key)&&EdgeCaseGuard.barcode(raw).some(x=>x.severity==='CRITICAL')){
            this._updateViewRow(row,index);globalThis.window?.PharmaGate?._showToast('Некорректное значение '+key+' — изменение отклонено');return;
        }
        let updated = this.driver.onCellEdit({getField:()=>field,getValue:()=>guard.value}, { ...this.records[index], [field]: guard.value }, this.schema);
        if (this.driver.id === 'nakl' && field.toUpperCase() === 'EAN13' && this.onEanLookup) {
            try { updated = this.onEanLookup(updated, this.schema) || updated; }
            catch (error) { console.warn('[EAN lookup]', error); }
        }
        this.records[index] = updated;
        this._updateViewRow(row, index);
        this._notifyChange({ type: 'ROW_PATCH', index, manualField: field.toUpperCase(), manualValue:raw, before: { ...before }, after: { ...updated } });
    }

    applyContextEdit(indices, fields, label) {
        const edits = Object.entries(fields).filter(([field]) => this.schema.fields.some(rule => rule.name === field));
        const updates = [];
        for (const index of indices) {
            const previous = this.records[index];
            if (!previous) continue;
            let next = { ...previous };
            for (const [field, value] of edits) {
                if (Object.is(next[field], value)) continue;
                next = this.driver.onCellEdit({getField: () => field, getValue: () => value}, { ...next, [field]: value }, this.schema);
            }
            const keys = [...new Set([...Object.keys(previous), ...Object.keys(next)])].filter(key => !Object.is(previous[key], next[key]));
            if (keys.length) updates.push({index, next,
                oldFields: Object.fromEntries(keys.map(key => [key, previous[key]])),
                newFields: Object.fromEntries(keys.map(key => [key, next[key]]))
            });
        }
        if (!updates.length) return;
        for (const {index, next} of updates) this.records[index] = next;
        this._replaceView();
        this._notifyChange({type: 'BATCH_DIFF', label, diffs: updates.map(({next, ...diff}) => diff)});
    }

    _notifyChange(patch) {
        // Нельзя переносить замечания старой версии документа на новые индексы.
        this._clearPulse();
        this.auditPending = Boolean(this.driver?.enableFlk);
        this.updateIssues([], this.auditPending);
        this.onDataChanged(this.records, patch);
    }

    /**
     * Добавление новой строки в таблицу в соответствии со схемой драйвера
     * @param {Object} [seed={}] - Начальные данные
     * @returns {Object|null} Данные созданной строки
     */
    addRow(seed = {}) {
        if (!this.tabulator || !this.schema) return null;

        const rowData = {};
        this.schema.fields.forEach(f => {
            const key = f.name.toUpperCase();
            if (seed[key] !== undefined) {
                rowData[key] = seed[key];
            } else if (seed[f.name] !== undefined) {
                rowData[key] = seed[f.name];
            } else {
                rowData[key] = f.defaultValue !== null && f.defaultValue !== undefined 
                    ? f.defaultValue 
                    : (f.type === 'D' ? '' : '');
            }
        });

        if (this.driver.id === 'nakl' && Array.isArray(seed.RAW_CIS_ARRAY)) rowData.RAW_CIS_ARRAY = [...seed.RAW_CIS_ARRAY];
        const insertIndex = this.records.length;
        this.records.push(rowData);
        const ready = this._replaceView();
        const revision = this._viewRevision;
        this._notifyChange({ type: 'ROWS_ADD', index: insertIndex, rows: [{ ...rowData }] });
        ready.then(() => {
            if (revision !== this._viewRevision || !this.isBuilt || (this.quickFilter !== 'all' && !this._rowFlags[insertIndex]?.[this.quickFilter])) return;
            const row = this.tabulator.getRow(this._viewId(insertIndex));
            if (row) Promise.resolve(this.tabulator.scrollToRow(row, 'bottom', true)).catch(() => {});
        });
        return { ...rowData };
    }

    async addRows(records) {
        if (!this.tabulator || !this.schema) throw new Error('Таблица не готова для добавления строк.');
        if (!Array.isArray(records) || !records.length) return [];
        const insertIndex = this.records.length;
        const added = records.map(record => ({ ...record }));
        for (const record of added) this.records.push(record);
        const ready = this._replaceView();
        this._notifyChange({ type: 'ROWS_ADD', index: insertIndex, rows: added.map(record => ({ ...record })) });
        await ready;
        return added;
    }

    deleteSelectedRows() {
        if (!this.tabulator || !this.isBuilt) return 0;
        const indexes = [...new Set(this.tabulator.getSelectedRows().map(row => this._getRowIndex(row)).filter(index => index >= 0))].sort((a, b) => b - a);
        if (!indexes.length) return 0;
        const items = indexes.map(index => ({ index, row: { ...this.records[index] } }));
        for (const index of indexes) this.records.splice(index, 1);
        this._replaceView();
        this._notifyChange({ type: 'ROWS_DELETE', items });
        return indexes.length;
    }

    getRecords() { return this.records; }

    updateData(records, schema = null, issues = null) {
        if (schema) this.schema = schema;
        this.records = records || [];
        this.auditPending = Boolean(this.driver?.enableFlk && issues === null);
        this._buildIssuesMap(issues || []);
        if (this.tabulator) return this._replaceView();
        if (this.schema) this.initGrid(this.schema, this.records, issues || [], this.driver);
        return this._viewReady;
    }

    applyHistoryPatchToView(patch, updatedRecords) {
        this.records = updatedRecords;
        this._clearPulse();
        this.updateIssues([], Boolean(this.driver?.enableFlk));
        if (patch?.type === 'ROW_PATCH' && this.isBuilt && this.records[patch.index]) {
            const row = this.tabulator.getRow(this._viewId(patch.index));
            if (row && this._getRowIndex(row) === patch.index) {
                this._updateViewRow(row, patch.index);
                return;
            }
        }
        this._replaceView();
    }

    /**
     * Обновление карты ошибок ФЛК и быстрая перерисовка подсветки
     * @param {Array<Object>} issues 
     */
    updateIssues(issues = [], pending = false) {
        this.auditPending = pending;
        this._buildIssuesMap(issues);
        this._syncQuickFilter();
        this._paintVisibleIssues(true);
    }

    _paintVisibleIssues(includeCached = false) {
        if (!this.tabulator || !this.isBuilt || !this.container) return;

        const fieldRules = new Map(this.schema.fields.map(field => [field.name.toUpperCase(), field]));
        const rows = new Set();
        this.container.querySelectorAll('.tabulator-row').forEach(element => {
            const row = this.tabulator.getRow(element);
            if (row) rows.add(row);
        });
        // Tabulator может повторно использовать уже созданные, но отсоединённые ячейки.
        if (includeCached) {
            const affected = new Set([...this._previousIssueRows, ...this._issues.map(issue => issue.rowIndex - 1)]);
            // Один проход, а не N вызовов getRow с возможным линейным поиском.
            if (affected.size) for (const row of this.tabulator.getRows()) {
                if (affected.has(this._getRowIndex(row))) rows.add(row);
            }
        }
        for (const row of rows) {
            if (this._getRowIndex(row) < 0) continue;
            row.getCells().forEach(cell => {
                const fieldKey = String(cell.getField() || '').toUpperCase();
                if (!fieldKey) return;
                const element = cell.getElement();
                if (!element) return;
                element.classList.remove('flk-critical', 'flk-warning', 'flk-info');
                const issue = this.getIssueForCell(row, fieldKey);
                if (issue) {
                    element.classList.add(issue.severity === 'CRITICAL' ? 'flk-critical' : issue.severity === 'WARNING' ? 'flk-warning' : 'flk-info');
                    const severity = issue.severity === 'CRITICAL' ? 'Исправьте' : issue.severity === 'WARNING' ? 'Проверьте' : 'Подсказка';
                    const name = fieldRules.get(fieldKey)?.userName || fieldKey;
                    element.title = `${severity} · ${name}. ${issue.userText}`;
                    if(!element.dataset) return;
                    element.dataset.flkStatus=issue.severity==='CRITICAL'?'⛔ Ошибка':issue.severity==='WARNING'?'⚠ Внимание':'ℹ Подсказка';
                    element.setAttribute('aria-label',`${name}: ${cell.getValue()??''}. ${element.dataset.flkStatus}. ${issue.userText}`);
                } else {
                    if(element.dataset?.flkStatus){
                        delete element.dataset.flkStatus;
                        element.removeAttribute('aria-label');
                    }
                    const field = fieldRules.get(fieldKey);
                    if (field) element.title = `${field.userName || field.name} (${fieldKey})`;
                }
            });
        }
    }

    /**
     * Пакетное применение ставки НДС к выделенным строкам
     * @param {number} vatPercent - 0, 10 или 20
     */
    applyVatToSelection(vatPercent) {
        if (!this.tabulator) return;
        const selectedRows = this.tabulator.getSelectedRows();
        if (selectedRows.length === 0) return;

        const diffs = [];
        selectedRows.forEach(row => {
            const index = this._getRowIndex(row);
            if (index < 0) return;
            const ref = this.records[index];
            const before = { ...ref };
            const d = { ...ref, NDS: vatPercent };

            // Если драйвер поддерживает расчет сумм накладной — балансируем финансовые итоги
            if (this.driver?.enableTotals) {
                const qnt = PharmaMath.cleanDecimal(d.QNT, 1.0);
                const p2 = PharmaMath.cleanDecimal(d.PRICE2, 0.0);

                if (p2 > 0) {
                    const fin = PharmaMath.calculateLine(qnt, p2, vatPercent);
                    d.PRICE2N = fin.price2n;
                    d.SUMSTR = fin.sumstr;
                    d.SUMSNDS = fin.sumsnds;
                }
            }

            this.records[index] = d;
            this._updateViewRow(row, index);
            if (index !== -1) {
                diffs.push({
                    index,
                    oldFields: {
                        NDS: before.NDS,
                        PRICE2N: before.PRICE2N,
                        SUMSTR: before.SUMSTR,
                        SUMSNDS: before.SUMSNDS
                    },
                    newFields: {
                        NDS: d.NDS,
                        PRICE2N: d.PRICE2N,
                        SUMSTR: d.SUMSTR,
                        SUMSNDS: d.SUMSNDS
                    }
                });
            }
        });

        if (diffs.length) this._notifyChange({ type: 'BATCH_DIFF', label: `НДС ${vatPercent}%`, diffs });
    }

    /**
     * Копирование выделенных (или всех) строк в буфер обмена в формате TSV (для Excel / Calc)
     * @returns {Promise<boolean>}
     */
    async copySelectionToClipboard() {
        if (!this.tabulator || !this.schema) return false;

        const selectedData = this.tabulator.getSelectedRows().map(row => this.records[this._getRowIndex(row)]).filter(Boolean);
        const dataToExport = selectedData.length > 0 ? selectedData : this.records;

        if (dataToExport.length === 0) return false;

        const headers = this.schema.fields.map(f => f.userName || f.name);
        const fields = this.schema.fields.map(f => f.name.toUpperCase());

        const lines = [headers.join('\t')];

        dataToExport.forEach(row => {
            const rowVals = fields.map(fieldKey => {
                const val = row[fieldKey];
                return val !== null && val !== undefined ? String(val).replace(/\t|\r?\n/g, ' ') : '';
            });
            lines.push(rowVals.join('\t'));
        });

        const tsvText = lines.join('\n');

        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(tsvText);
                return true;
            }
        } catch (e) {
            console.warn('[GridController] Ошибка доступа к Clipboard API:', e);
        }

        // Fallback: копирование через временный textarea
        const textArea = document.createElement("textarea");
        textArea.value = tsvText;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        return true;
    }

    /**
     * Алиас для удобного вызова из горячих клавиш и командной палитры
     */
    async exportToClipboardTSV() {
        return this.copySelectionToClipboard();
    }

    /**
     * Быстрый поиск по ключевым полям и фокусировка на строке
     * @param {string} query 
     * @returns {boolean} Найдена ли строка
     */
    searchAndSelect(query) {
        if (!this.tabulator || !query) return false;
        const cleanQuery = String(query).trim().toLowerCase();
        if (!cleanQuery) return false;

        const rows = this.tabulator.getRows('active');
        for (const row of rows) {
            const d = row.getData();
            const searchBlob = `${d.CODEPST || ''} ${d.NAME || ''} ${d.SER || ''} ${d.EAN13 || ''}`.toLowerCase();
            if (searchBlob.includes(cleanQuery)) {
                this.teleportToIssue({ rowIndex: this._getRowIndex(row) + 1, field: 'NAME' });
                return true;
            }
        }
        return false;
    }
}
