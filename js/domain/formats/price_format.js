import { expiryDate } from '../../engine/edge_case_guard.js';
/**
 * js/domain/formats/price_format.js - Драйвер прайс-листа PRICE.DBF (11 полей, CP866).
 * Developed by Alexander Talents Agency
 */

import { DateEngine } from '../../engine/date_engine.js';
import { PharmaMath } from '../../engine/pharma_math.js';
import { FieldRule, DocumentSchema, PRICE_REFERENCE_FIELDS } from '../models.js';

export const PriceFormatDriver = {
    id: 'price',
    title: 'Прайс-лист (PRICE.DBF)',
    badgeText: 'PRICE.DBF · прайс',
    defaultFileName: 'PRICE.DBF',
    defaultEncoding: 'cp866',
    enableFlk: false,
    enableTotals: false,

    detect(fieldNames) {
        if (!Array.isArray(fieldNames) || fieldNames.length === 0) return false;
        const set = new Set(fieldNames.map(f => String(f).trim().toUpperCase()));
        const hasCore = set.has('NAME') && set.has('PRICE');
        const isNotNakl = !set.has('NDOC') && !set.has('SUMSTR') && !set.has('DATEDOC') && !set.has('BILLNUM') && !set.has('DATEEXP');
        return hasCore && isNotNakl;
    },

    getSchema(customFields = null) {
        if (Array.isArray(customFields) && customFields.length > 0) {
            const fields = customFields.map(f => {
                const ref = PRICE_REFERENCE_FIELDS.find(r => r.name === String(f.name).toUpperCase());
                return new FieldRule(
                    f.name,
                    f.type || 'C',
                    f.length || 254,
                    f.decimal || 0,
                    false,
                    ref ? ref.userName : f.name,
                    f.type === 'D' ? null : '',
                    [f.name]
                );
            });
            return new DocumentSchema('price', 'Прайс-лист поставщика (PRICE.DBF)', fields.slice(0, 3).map(f => f.name), fields);
        }

        const fields = PRICE_REFERENCE_FIELDS.map(f => new FieldRule(
            f.name,
            f.type,
            f.length,
            f.decimal,
            ['CODEPST', 'NAME', 'PRICE'].includes(f.name),
            f.userName,
            f.type === 'D' ? null : '',
            [f.name, f.userName]
        ));
        return new DocumentSchema('price', 'Прайс-лист поставщика (PRICE.DBF)', ['CODEPST', 'NAME', 'GDATE'], fields);
    },

    normalizeRecord(r, schema) {
        const normalized = {};
        const targetSchema = schema || this.getSchema();
        targetSchema.fields.forEach(f => {
            const val = r[f.name.toUpperCase()] ?? r[f.name] ?? '';
            normalized[f.name.toUpperCase()] = f.type === 'D'
                ? (expiryDate(val)||String(val??''))
                : (val === null || val === undefined ? '' : String(val).trim());
        });
        return normalized;
    },

    serializeForDbf(records, schema) {
        const targetSchema = schema || this.getSchema();
        return records.map(r => {
            const out = {};
            targetSchema.fields.forEach(f => {
                const key = f.name.toUpperCase();
                const val = r[key];
                if (f.type === 'D') {
                    out[key] = expiryDate(val) || (val == null || val === '' ? null : val);
                } else {
                    out[key] = val === null || val === undefined ? '' : String(val).trim();
                }
            });
            return out;
        });
    },

    onCellEdit(cell, rowData) {
        const fieldName = cell.getField().toUpperCase();
        let rawVal = cell.getValue();

        if (fieldName === 'GDATE') {
            rowData[fieldName] = expiryDate(rawVal)||String(rawVal??'');
        } else {
            rowData[fieldName] = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
        }
        return rowData;
    },

    computeSummary(records) {
        const count = records.length;
        const totalSum = records.reduce((acc, r) => acc + PharmaMath.cleanDecimal(r.PRICE, 0), 0);
        return {
            totalSum,
            count,
            readinessPercent: 'Прайс',
            progressBarWidth: '100%',
            progressColorClass: 'bg-cyan-500',
            hudBadgeText: 'Прайс · без ФЛК',
            hudBadgeClass: 'text-cyan-400 font-bold',
            gadgetStatusClass: 'px-2 py-0.5 rounded font-mono font-bold bg-cyan-950 text-cyan-300 border border-cyan-800'
        };
    },

    getColumnDefinitions(schema) {
        const WIDE_TEXT = new Set(['NAME', 'FIRM', 'CNTR']);
        const NUM_TEXT = new Set(['QNT', 'PRICE', 'RATEPACK', 'QNTPACK']);

        const cols = [
            { title: '#', formatter: 'rownum', hozAlign: 'center', width: 45, headerSort: false, frozen: true, resizable: false }
        ];

        schema.fields.forEach(f => {
            const key = f.name.toUpperCase();
            const isDate = f.type === 'D';

            let width = 130;
            if (WIDE_TEXT.has(key)) width = 260;
            else if (['CODEPST', 'EAN13', 'GTIN'].includes(key)) width = 150;
            else if (NUM_TEXT.has(key)) width = 110;

            cols.push({
                title: f.userName || f.name,
                field: key,
                width,
                minWidth: 70,
                hozAlign: (NUM_TEXT.has(key) || ['N', 'F'].includes(f.type)) ? 'right' : (isDate ? 'center' : 'left'),
                headerSort: true,
                editor: isDate ? this._dateEditor : (NUM_TEXT.has(key) ? 'number' : 'input'),
                editorParams: NUM_TEXT.has(key) ? { min: 0, step: 'any' } : undefined,
                formatter: (cell) => {
                    const val = cell.getValue();
                    const el = cell.getElement();
                    if (el) el.title = val !== null && val !== undefined ? String(val) : '';
                    if (isDate) return DateEngine.formatForUI(val, '');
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
