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
        this.rowIndexesMap = new WeakMap();
        this.rowIssuesMap = new WeakMap();
        this.isBuilt = false;
        this.pendingData = null;
        this._editingBefore = null;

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
        this._buildIssuesMap(issues);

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
        const placeholderText = `<div class='text-slate-400 py-12 text-center text-sm font-semibold'>${this.driver.title || 'Документ'} пуст. Загрузите или создайте документ.</div>`;

        this.tabulator = new window.Tabulator(this.container, {
            data: this.records,
            layout: "fitDataFill",
            virtualDom: true,
            virtualDomBuffer: 300,
            height: "100%",
            selectableRows: true,
            columns: columns,
            placeholder: placeholderText,
            rowSelectionChanged: () => {
                const selectedRows = this.tabulator ? this.tabulator.getSelectedData() : [];
                this.onSelectionChanged(selectedRows);
            }
        });

        this.tabulator.on("cellEditing", (cell) => {
            try {
                const row = cell.getRow();
                const field = cell.getField();
                const rowData = row.getData();
                this._editingBefore = {
                    rowIndex: this._getRowIndex(row, this.tabulator.getData()),
                    field,
                    data: { ...rowData, [field]: cell.getValue() }
                };
            } catch (e) {}
        });

        this.tabulator.on("cellEdited", (cell) => {
            this._handleCellEdit(cell);
        });
        this.tabulator.on("cellEditCancelled", () => {
            this._editingBefore = null;
        });

        this.tabulator.on("tableBuilt", () => {
            this.isBuilt = true;
            if (this.pendingData) {
                const queued = this.pendingData;
                this.pendingData = null;
                this.tabulator.setData(queued).then(() => {
                    try { this.tabulator.redraw(true); } catch (e) {}
                }).catch(() => {});
            }
        });
    }

    /**
     * Построение O(1) хэш-карты критичности ошибок ФЛК
     * @private
     */
    _buildIssuesMap(issues = []) {
        this.issuesMap.clear();
        this.rowIndexesMap = new WeakMap();
        this.rowIssuesMap = new WeakMap();
        if (!this.driver?.enableFlk || !Array.isArray(issues)) return;

        const severityWeights = { 'CRITICAL': 3, 'WARNING': 2, 'INFO': 1 };
        this.records.forEach((record, index) => {
            if (record && typeof record === 'object' && !this.rowIndexesMap.has(record)) {
                this.rowIndexesMap.set(record, index);
            }
        });

        issues.forEach(issue => {
            if (issue.rowIndex !== null && issue.rowIndex !== undefined && issue.rowIndex >= 1) {
                const fieldName = String(issue.field || '').trim().toUpperCase();
                const key = `${issue.rowIndex}_${fieldName}`;

                if (this.issuesMap.has(key)) {
                    const existing = this.issuesMap.get(key);
                    if ((severityWeights[issue.severity] || 0) > (severityWeights[existing.severity] || 0)) {
                        this.issuesMap.set(key, issue);
                    }
                } else {
                    this.issuesMap.set(key, issue);
                }

                const rowData = this.records[issue.rowIndex - 1];
                if (rowData && typeof rowData === 'object') {
                    let rowIssues = this.rowIssuesMap.get(rowData);
                    if (!rowIssues) {
                        rowIssues = new Map();
                        this.rowIssuesMap.set(rowData, rowIssues);
                    }
                    const existing = rowIssues.get(fieldName);
                    if (!existing || (severityWeights[issue.severity] || 0) > (severityWeights[existing.severity] || 0)) {
                        rowIssues.set(fieldName, issue);
                    }
                }
            }
        });
    }

    getIssueForCell(row, fieldName) {
        if (!row || typeof row.getData !== 'function') return null;
        const rowData = row.getData();
        if (!rowData || typeof rowData !== 'object') return null;
        const fieldKey = String(fieldName || '').trim().toUpperCase();
        if (this.rowIndexesMap.has(rowData)) {
            const recordIndex = this.rowIndexesMap.get(rowData);
            const indexedIssue = this.issuesMap.get(`${recordIndex + 1}_${fieldKey}`);
            if (indexedIssue && String(indexedIssue.field || '').trim().toUpperCase() === fieldKey) {
                return indexedIssue;
            }
        }

        const rowIssues = this.rowIssuesMap.get(rowData);
        const rowIssue = rowIssues ? rowIssues.get(fieldKey) : null;
        return rowIssue && String(rowIssue.field || '').trim().toUpperCase() === fieldKey
            ? rowIssue
            : null;
    }

    _getRowIndex(row, tabData = null) {
        const data = tabData || (this.tabulator ? this.tabulator.getData() : this.records);
        const ref = row.getData();
        const identityIndex = data.indexOf(ref);
        if (identityIndex !== -1) return identityIndex;

        try {
            if (typeof row.getPosition === 'function') {
                const position = row.getPosition();
                if (Number.isInteger(position) && position >= 1 && position <= data.length) {
                    return position - 1;
                }
                const oneBasedPosition = row.getPosition(true);
                if (Number.isInteger(oneBasedPosition) &&
                    oneBasedPosition >= 1 &&
                    oneBasedPosition <= data.length) {
                    return oneBasedPosition - 1;
                }
            }
        } catch (e) {}
        const deepIndex = data.findIndex(item => {
            if (!item || typeof item !== 'object') return false;
            return Object.keys(ref).every(key => item[key] === ref[key]);
        });
        if (deepIndex !== -1) return deepIndex;
        return -1;
    }

    /**
     * Обработка редактирования ячейки — полностью делегируется активному драйверу
     * @private
     */
    _handleCellEdit(cell) {
        const row = cell.getRow();
        const currentRef = row.getData();
        const tabData = this.tabulator ? this.tabulator.getData() : this.records;
        const rowIndex = this._getRowIndex(row, tabData);
        const fieldName = cell.getField();
        const beforeData = this._editingBefore &&
            this._editingBefore.rowIndex === rowIndex &&
            this._editingBefore.field === fieldName
            ? { ...this._editingBefore.data }
            : { ...currentRef, [fieldName]: cell.getOldValue() };
        this._editingBefore = null;

        const updatedRowData = this.driver.onCellEdit(cell, { ...currentRef }, this.schema);
        row.update(updatedRowData);

        this.records = this.tabulator.getData();
        const patch = rowIndex !== -1
            ? { type: 'ROW_PATCH', index: rowIndex, before: beforeData, after: { ...updatedRowData } }
            : null;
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

        const insertIndex = this.records.length;
        const addedRow = this.tabulator.addRow(rowData, false);
        try {
            this.tabulator.scrollToRow(addedRow, "bottom", true);
        } catch (e) {}

        this.records = this.tabulator.getData();
        const created = addedRow ? { ...addedRow.getData() } : { ...rowData };
        this.onDataChanged(this.records, { type: 'ROWS_ADD', index: insertIndex, rows: [created] });
        return created;
    }

    async addRows(records) {
        if (!this.tabulator || !this.schema) {
            throw new Error('Таблица не готова для добавления строк.');
        }
        if (!Array.isArray(records) || records.length === 0) return [];

        const insertIndex = this.records.length;
        const addedRecords = records.map(record => ({ ...record }));
        await this.tabulator.addData(addedRecords, false);
        this.records = this.tabulator.getData();
        this.onDataChanged(this.records, {
            type: 'ROWS_ADD',
            index: insertIndex,
            rows: addedRecords
        });
        return addedRecords;
    }

    /**
     * Удаление выделенных строк
     * @returns {number} Количество удаленных строк
     */
    deleteSelectedRows() {
        if (!this.tabulator) return 0;
        const selected = this.tabulator.getSelectedRows();
        if (selected.length === 0) return 0;

        const tabData = this.tabulator.getData();
        const deletedItems = selected.map(row => {
            const dataRef = row.getData();
            return { index: this._getRowIndex(row, tabData), row: { ...dataRef } };
        }).filter(item => item.index !== -1);

        this.tabulator.deleteRow(selected);
        this.records = this.tabulator.getData();
        const patch = deletedItems.length > 0
            ? { type: 'ROWS_DELETE', items: deletedItems }
            : null;
        this.onDataChanged(this.records, patch);
        return selected.length;
    }

    /**
     * Получение актуального массива записей из таблицы
     * @returns {Array<Object>}
     */
    getRecords() {
        if (this.tabulator && this.isBuilt) {
            this.records = this.tabulator.getData();
        }
        return this.records;
    }

    /**
     * Обновление данных таблицы без полной пересборки Tabulator
     * @param {Array<Object>} records 
     * @param {Object} [schema=null] 
     * @param {Array<Object>} [issues=null] 
     */
    updateData(records, schema = null, issues = null) {
        if (schema) this.schema = schema;
        this.records = records || [];
        if (issues) this._buildIssuesMap(issues);

        if (this.tabulator) {
            if (this.isBuilt) {
                this.tabulator.setData(this.records).then(() => {
                    try { this.tabulator.redraw(true); } catch (e) {}
                }).catch(err => {
                    console.warn('[Tabulator] Ошибка отложенного обновления setData:', err);
                });
            } else {
                this.pendingData = this.records;
            }
        } else if (this.schema) {
            this.initGrid(this.schema, this.records, issues || [], this.driver);
        }
    }

    /**
     * Быстрое применение патча истории без полного сброса таблицы.
     */
    applyHistoryPatchToView(patch, updatedRecords) {
        this.records = updatedRecords;
        if (!this.tabulator || !this.isBuilt) return;

        if (patch?.type === 'ROW_PATCH') {
            const row = this.tabulator.getRows(false)[patch.index];
            if (row && this.records[patch.index]) {
                row.update(this.records[patch.index]);
                this.records[patch.index] = row.getData();
                try { this.tabulator.redraw(); } catch (e) {}
                return;
            }
        }

        this.updateData(this.records, this.schema, []);
    }

    /**
     * Обновление карты ошибок ФЛК и быстрая перерисовка подсветки
     * @param {Array<Object>} issues 
     */
    updateIssues(issues = []) {
        this._buildIssuesMap(issues);
        if (!this.tabulator || !this.isBuilt || !this.container) return;

        const fieldRules = new Map(this.schema.fields.map(field => [field.name.toUpperCase(), field]));
        this.container.querySelectorAll('.tabulator-row').forEach(rowElement => {
            const row = this.tabulator.getRow(rowElement);
            if (!row) return;

            row.getCells().forEach(cell => {
                const fieldKey = String(cell.getField() || '').toUpperCase();
                if (!fieldKey) return;

                const element = cell.getElement();
                if (!element) return;
                element.classList.remove('flk-critical', 'flk-warning', 'flk-info');

                const issue = this.getIssueForCell(row, fieldKey);
                if (issue) {
                    if (issue.severity === 'CRITICAL') element.classList.add('flk-critical');
                    else if (issue.severity === 'WARNING') element.classList.add('flk-warning');
                    else element.classList.add('flk-info');
                    element.title = `[${issue.severity}] ${issue.userText}`;
                } else {
                    const field = fieldRules.get(fieldKey);
                    if (field) element.title = `${field.userName || field.name} (${fieldKey})`;
                }
            });
        });
    }

    /**
     * Пакетное применение ставки НДС к выделенным строкам
     * @param {number} vatPercent - 0, 10 или 20
     */
    applyVatToSelection(vatPercent) {
        if (!this.tabulator) return;
        const selectedRows = this.tabulator.getSelectedRows();
        if (selectedRows.length === 0) return;

        const tabData = this.tabulator.getData();
        const diffs = [];
        selectedRows.forEach(row => {
            const ref = row.getData();
            const index = this._getRowIndex(row, tabData);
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

            row.update(d);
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

        this.records = this.tabulator.getData();
        const patch = diffs.length > 0
            ? { type: 'BATCH_DIFF', label: `НДС ${vatPercent}%`, diffs }
            : null;
        this.onDataChanged(this.records, patch);
    }

    /**
     * Копирование выделенных (или всех) строк в буфер обмена в формате TSV (для Excel / Calc)
     * @returns {Promise<boolean>}
     */
    async copySelectionToClipboard() {
        if (!this.tabulator || !this.schema) return false;

        const selectedData = this.tabulator.getSelectedData();
        const dataToExport = selectedData.length > 0 ? selectedData : this.tabulator.getData();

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

        const rows = this.tabulator.getRows();
        for (const row of rows) {
            const d = row.getData();
            const searchBlob = `${d.CODEPST || ''} ${d.NAME || ''} ${d.SER || ''} ${d.EAN13 || ''}`.toLowerCase();
            if (searchBlob.includes(cleanQuery)) {
                this.tabulator.deselectRow();
                row.select();
                this.tabulator.scrollToRow(row, "center", true);
                return true;
            }
        }
        return false;
    }
}