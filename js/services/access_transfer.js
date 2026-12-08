import { WebDBFEngine, DBFFieldDescriptor } from '../engine/dbf_engine.js';
import { FormatRegistry } from '../domain/formats/format_registry.js';
export const accessFileName = (name) => String(name || 'Access').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100) || 'Access';
export function accessText(value) {
    if (value == null) return '';
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Uint8Array) return '0x' + Array.from(value, b => b.toString(16).padStart(2, '0')).join('');
    return String(value);
}
export function accessSqlValue(value) {
    if (value == null) return null;
    if (value instanceof Uint8Array) return value;
    if (typeof value === 'boolean') return Number(value);
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' || typeof value === 'bigint' || value instanceof Date) return accessText(value);
    throw new Error('Неподдерживаемое значение для SQLite');
}
export function selectAccessFormat(table, records, filename) {
    const headers = table.columns.map(c => c.name);
    const exact = FormatRegistry.detectByFields(headers);
    if (exact.id !== 'nakl' || headers.some(h => /^(NDOC|DATEDOC|SUMSTR|BILLNUM)$/i.test(h))) return exact;
    const sample = records.slice(0, 5).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toUpperCase(), v])));
    const analysis = FormatRegistry.scoreFormat(headers, `${filename} ${table.name}`, sample);
    return FormatRegistry.getById(analysis.driverId);
}
export function makeAccessDbf(columns, records) {
    if (!columns.length || columns.length > 255) throw new Error('DBF поддерживает от 1 до 255 полей. Используйте XLSX.');
    const used = new Set(), aliases = [], converted = records.map(() => Object.create(null));
    const reserved = new Set(columns.map(c => c.name.toUpperCase()).filter(n => /^[A-Z_][A-Z0-9_]{0,9}$/.test(n)));
    const decoder = new TextDecoder('windows-1251');
    const fields = columns.map((col, i) => {
        let alias = col.name.toUpperCase();
        if (!/^[A-Z_][A-Z0-9_]{0,9}$/.test(alias) || used.has(alias)) {
            let n = i + 1; do { alias = `COL${String(n++).padStart(4, '0')}`; } while (used.has(alias) || reserved.has(alias));
        }
        used.add(alias); aliases.push({ source: col.name, dbf: alias });
        const values = records.map(r => r[col.name]);
        const integer = /^(byte|integer|long)$/i.test(col.type) && values.every(v => Number.isSafeInteger(v));
        const logical = col.type === 'boolean' && values.every(v => typeof v === 'boolean');
        const type = integer ? 'N' : logical ? 'L' : 'C';
        let length = 1;
        values.forEach((v, j) => {
            if (v instanceof Uint8Array) throw new Error(`Поле «${col.name}» содержит бинарные данные. Используйте XLSX или SQLite.`);
            let value = v;
            if (type === 'C') {
                value = accessText(v);
                if (value !== value.trim() || /[\u0000-\u001f]/.test(value)) throw new Error(`Поле «${col.name}» содержит значимые пробелы или управляющие символы. Используйте XLSX.`);
                const bytes = WebDBFEngine.encodeCP1251(value);
                if (decoder.decode(bytes) !== value || bytes.length > 254) throw new Error(`Поле «${col.name}» не помещается в DBF CP1251 без потерь. Используйте XLSX.`);
                length = Math.max(length, bytes.length);
            } else if (type === 'N') length = Math.max(length, v == null ? 1 : String(v).length);
            converted[j][alias] = value;
        });
        return new DBFFieldDescriptor(alias, type, length, 0);
    });
    if (1 + fields.reduce((n, f) => n + f.length, 0) > 65535) throw new Error('Слишком широкая запись DBF. Используйте XLSX.');
    return { buffer: WebDBFEngine.writeDBF(fields, converted, 'cp1251'), aliases };
}
export function makeAccessWorkbook(XLSX, tableName, columns, records) {
    if (!XLSX?.utils) throw new Error('Локальная библиотека SheetJS не загружена.');
    if (!columns.length || columns.length > 16384 || records.length > 1048575) throw new Error('Таблица превышает лимит листа Excel. Используйте SQLite.');
    const value = v => {
        if (v == null) return null;
        if (typeof v === 'boolean' || (typeof v === 'number' && Number.isSafeInteger(v) && Math.abs(v) <= 999999999999999)) return v;
        // Text keeps Access decimal/currency strings, large integers, and dates intact.
        const text = accessText(v);
        if (text.length > 32767) throw new Error('Значение превышает лимит ячейки Excel (32767 символов). Используйте SQLite.');
        return text;
    };
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([columns.map(c => c.name), ...records.map(r => columns.map(c => value(r[c.name]))) ]);
    const sheet = tableName.replace(/[\\/?*\[\]:]/g, '_').replace(/^'+|'+$/g, '').slice(0, 31) || 'Access';
    XLSX.utils.book_append_sheet(wb, ws, sheet.toLowerCase() === 'history' ? 'Access_History' : sheet);
    return wb;
}
