import { decimal, expiryDate } from '../../engine/edge_case_guard.js';
/**
 * js/domain/formats/otkaz_format.js - Драйвер файла дефектуры и отказов поставки (otkaz.dbf).
 * 
 * Стандартный 8-полярный протокол фарм-отказов (DOS CP866):
 * NUMZ (N, 15)    - Номер заказа аптеки
 * DATEZ (D, 8)     - Дата заказа
 * CODEPST (C, 36)  - Артикул недовложенного препарата
 * DATEEXP (D, 8)   - Дата фиксации отказа
 * PODR (C, 50)     - Наименование аптеки / филиала
 * QNT (N, 10, 2)   - Недопоставленное количество (отказ)
 * PRICE (N, 10, 2) - Согласованная цена заказа
 * PODRCD (C, 25)   - Идентификатор подразделения сети
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { DateEngine } from '../../engine/date_engine.js';
import { PharmaMath } from '../../engine/pharma_math.js';
import { EncodingGuard } from '../../engine/text_engine.js';
import { FieldRule, DocumentSchema } from '../models.js';

export const OTKAZ_REFERENCE_FIELDS = Object.freeze([
    { name: 'NUMZ',    type: 'N', length: 15, decimal: 0, userName: 'Номер заказа' },
    { name: 'DATEZ',   type: 'D', length: 8,  decimal: 0, userName: 'Дата заказа' },
    { name: 'CODEPST', type: 'C', length: 36, decimal: 0, userName: 'Артикул товара' },
    { name: 'DATEEXP', type: 'D', length: 8,  decimal: 0, userName: 'Дата отказа' },
    { name: 'PODR',    type: 'C', length: 50, decimal: 0, userName: 'Аптека / Подразделение' },
    { name: 'QNT',     type: 'N', length: 10, decimal: 2, userName: 'Кол-во отказа' },
    { name: 'PRICE',   type: 'N', length: 10, decimal: 2, userName: 'Цена заказа' },
    { name: 'PODRCD',  type: 'C', length: 25, decimal: 0, userName: 'Код аптеки' }
]);

export const OtkazFormatDriver = {
    id: 'otkaz',
    title: 'Файл Дефектуры и Отказов (otkaz.dbf)',
    badgeText: 'otkaz.dbf · отказы',
    defaultFileName: 'otkaz.dbf',
    defaultEncoding: 'cp866',
    enableFlk: false,     // Правила накладной не применяются к ведомости отказов
    enableTotals: false,    // Собственный расчет сумм дефектуры без НДС-ставок накладной

    /**
     * Детекция формата: наличие DATEEXP, NUMZ и отсутствие реквизитов накладной NDOC
     */
    detect(fieldNames) {
        if (!Array.isArray(fieldNames) || fieldNames.length === 0) return false;
        const set = new Set(fieldNames.map(f => String(f).trim().toUpperCase()));
        return (set.has('DATEEXP') || (set.has('NUMZ') && set.has('DATEZ'))) && 
               set.has('PODR') && 
               !set.has('NDOC') && 
               !set.has('SUMSTR');
    },

    /**
     * Генерация схемы полей отказного DBF
     */
    getSchema(customFields = null) {
        if (Array.isArray(customFields) && customFields.length > 0) {
            const fields = customFields.map(f => {
                const ref = OTKAZ_REFERENCE_FIELDS.find(r => r.name === String(f.name).toUpperCase());
                return new FieldRule(
                    f.name,
                    f.type || 'C',
                    f.length || 20,
                    f.decimal || 0,
                    ['NUMZ', 'CODEPST', 'QNT'].includes(String(f.name).toUpperCase()),
                    ref ? ref.userName : f.name,
                    f.type === 'D' ? null : (['N', 'F'].includes(f.type) ? 0 : ''),
                    [f.name]
                );
            });
            return new DocumentSchema('otkaz', 'Файл дефектуры (otkaz.dbf)', ['NUMZ', 'CODEPST', 'DATEEXP'], fields);
        }

        const fields = OTKAZ_REFERENCE_FIELDS.map(f => new FieldRule(
            f.name,
            f.type,
            f.length,
            f.decimal,
            ['NUMZ', 'CODEPST', 'QNT'].includes(f.name),
            f.userName,
            f.type === 'D' ? null : (['N', 'F'].includes(f.type) ? 0 : ''),
            [f.name, f.userName]
        ));

        return new DocumentSchema('otkaz', 'Файл дефектуры (otkaz.dbf)', ['NUMZ', 'CODEPST', 'DATEEXP'], fields);
    },

    /**
     * Нормализация строки при импорте
     */
    normalizeRecord(r, schema) {
        const targetSchema = schema || this.getSchema();
        const normalized = {};

        targetSchema.fields.forEach(f => {
            const key = f.name.toUpperCase();
            const val = r[key] ?? r[f.name] ?? '';

            if (f.type === 'D') {
                normalized[key] = DateEngine.parseAnyDate(val) || '';
            } else if (f.type === 'N' || f.type === 'F') {
                normalized[key] = PharmaMath.cleanDecimal(val, 0.0);
            } else {
                normalized[key] = val === null || val === undefined ? '' : String(val).trim();
            }
        });

        return normalized;
    },

    /**
     * Сериализация данных перед записью в бинарный dBase
     */
    serializeForDbf(records, schema) {
        const targetSchema = schema || this.getSchema();
        return records.map(r => {
            const out = {};
            targetSchema.fields.forEach(f => {
                const key = f.name.toUpperCase();
                const val = r[key];

                if (f.type === 'D') {
                    out[key] = expiryDate(val) || (val == null || val === '' ? null : val);
                } else if (f.type === 'N' || f.type === 'F') {
                    const n=decimal(val); out[key]=Number.isNaN(n)?val:n;
                } else {
                    out[key] = EncodingGuard.sanitizeText366(String(val !== null && val !== undefined ? val : ''));
                }
            });
            return out;
        });
    },

    /**
     * Обработка правки ячейки в таблице
     */
    onCellEdit(cell, rowData, schema) {
        const fieldName = cell.getField().toUpperCase();
        const rawVal = cell.getValue();
        const fieldRule = schema?.fields?.find(f => f.name.toUpperCase() === fieldName);

        if (fieldRule?.type === 'D') {
            rowData[fieldName] = expiryDate(rawVal) || (rawVal??'');
        } else if (fieldRule?.type === 'N' || fieldRule?.type === 'F') {
            const n=decimal(rawVal); rowData[fieldName]=Number.isNaN(n)?rawVal:n;
        } else if (fieldName === 'CODEPST') {
            rowData[fieldName] = String(rawVal??'');
        } else {
            rowData[fieldName] = EncodingGuard.sanitizeText366(String(rawVal || ''));
        }

        return rowData;
    },

    /**
     * Сводка по сумме недопоставки
     */
    computeSummary(records) {
        const count = records.length;
        const totalRefusedSum = records.reduce((acc, r) => {
            const q = PharmaMath.cleanDecimal(r.QNT, 0);
            const p = PharmaMath.cleanDecimal(r.PRICE, 0);
            return acc + (q * p);
        }, 0);

        return {
            totalSum: totalRefusedSum,
            count,
            readinessPercent: 'Дефектура',
            progressBarWidth: '100%',
            progressColorClass: 'bg-rose-500',
            hudBadgeText: `Дефектура: ${count} поз.`,
            hudBadgeClass: 'text-rose-400 font-bold',
            gadgetStatusClass: 'px-2 py-0.5 rounded font-mono font-bold bg-rose-950 text-rose-300 border border-rose-800'
        };
    },

    /**
     * Конфигурация колонок Tabulator под формат дефектуры
     */
    getColumnDefinitions(schema) {
        const cols = [
            { title: '#', formatter: 'rownum', hozAlign: 'center', width: 45, headerSort: false, frozen: true, resizable: false }
        ];

        schema.fields.forEach(f => {
            const key = f.name.toUpperCase();
            const isDate = f.type === 'D';
            const isNum = ['N', 'F'].includes(f.type);

            let colWidth = 120;
            if (key === 'PODR') colWidth = 220;
            else if (key === 'CODEPST') colWidth = 140;
            else if (['QNT', 'PRICE'].includes(key)) colWidth = 110;

            cols.push({
                title: f.userName || f.name,
                field: key,
                width: colWidth,
                hozAlign: isNum ? 'right' : (isDate || ['NUMZ', 'CODEPST', 'PODRCD'].includes(key) ? 'center' : 'left'),
                headerSort: true,
                editor: isDate ? this._dateEditor : (isNum ? 'number' : 'input'),
                editorParams: isNum ? { min: 0, step: 'any' } : undefined,
                formatter: (cell) => {
                    const val = cell.getValue();
                    const el = cell.getElement();
                    if (el) el.title = val !== null && val !== undefined ? String(val) : '';

                    if (isDate) return DateEngine.formatForUI(val, '');
                    if (isNum) {
                        if (val !== null && val !== undefined && String(val).trim() !== '') {
                            const num = parseFloat(val);
                            return isNaN(num) ? '0.00' : (f.decimal > 0 ? num.toFixed(f.decimal) : String(Math.round(num)));
                        }
                        return '0.00';
                    }
                    return val !== null && val !== undefined ? String(val) : '';
                }
            });
        });

        return cols;
    },

    _dateEditor(cell, onRendered, success, cancel) {
        const input = document.createElement('input');
        input.type = 'date';
        input.value = DateEngine.parseAnyDate(cell.getValue()) || '';
        input.className = 'w-full bg-[#030712] text-white text-xs px-1 py-0.5 outline-none';
        onRendered(() => input.focus());
        const commit = () => success(DateEngine.parseAnyDate(input.value) || '');
        input.addEventListener('change', commit);
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            if (e.key === 'Escape') cancel();
        });
        return input;
    }
};
