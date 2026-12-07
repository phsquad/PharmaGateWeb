/**
 * js/workers/import_worker.js - Web Worker для неблокирующего парсинга тяжелых файлов.
 * 
 * Поддерживает: DBF (накладные, прайсы, отказы), Excel (.xlsx/.xls), 1C JSON, CSV/TSV.
 * Работает в изолированном потоке без заморозки UI, часов и анимаций.
 * 
 * Developed by Alexander Talents Agency
 */

// Полифилл window -> self для совместимости UMD-библиотек (SheetJS)
if (typeof self !== 'undefined' && typeof self.window === 'undefined') {
    self.window = self;
}

import { WebDBFEngine, DBFFieldDescriptor } from '../engine/dbf_engine.js';
import { DateEngine } from '../engine/date_engine.js';
import { PharmaMath } from '../engine/pharma_math.js';
import { EncodingGuard } from '../engine/text_engine.js';
import { PipelineSanitizers } from '../engine/pipeline_sanitizers.js';
import { FormatRegistry } from '../domain/formats/format_registry.js';
import { MAPPING_1C_TO_SENTINEL } from '../services/universal_importer.js';
import { UpdXmlImporter } from '../services/upd_xml_importer.js';

const XLSX_LOCAL_URL = new URL('../vendor/xlsx.full.min.js', import.meta.url).href;
const XLSX_CDN_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';

async function ensureXlsxInWorker() {
    if (self.XLSX) return self.XLSX;
    for (const url of [XLSX_LOCAL_URL, XLSX_CDN_URL]) {
        try {
            const resp = await fetch(url);
            if (!resp.ok) continue;
            const code = await resp.text();
            (0, eval)(code);
            if (self.XLSX) return self.XLSX;
        } catch (err) {}
    }
    return null;
}

function reportProgress(taskId, percent, stage) {
    self.postMessage({ type: 'progress', taskId, percent, stage });
}

function mapNaklRecords(cleanedRecords, metaHeader, schema, learnedSynonyms = {}) {
    const defaultDocDate = metaHeader.DATEDOC ? DateEngine.parseAnyDate(metaHeader.DATEDOC) : new Date().toISOString().split('T')[0];
    const defaultNdoc = String(metaHeader.NDOC || '1').trim();
    const defaultPodrcd = String(metaHeader.PODRCD || '001').trim();

    // Индексируем поля схемы для O(1) поиска вместо .find() на каждой ячейке 50k строк
    const fieldMap = new Map();
    if (schema?.fields) {
        for (const f of schema.fields) {
            fieldMap.set(f.name.toUpperCase(), f);
        }
    }

    const total = cleanedRecords.length;
    const mapped = new Array(total);

    for (let i = 0; i < total; i++) {
        const r = cleanedRecords[i];
        const rowDict = {};

        for (const [k, v] of Object.entries(r)) {
            const kClean = String(k).trim().toUpperCase().replace(/[\s.-]/g, '_');
            const kLower = String(k).trim().toLowerCase();
            const targetKey = learnedSynonyms[kLower] || MAPPING_1C_TO_SENTINEL[kClean] || kClean;
            const fieldRule = fieldMap.get(targetKey);

            if (!fieldRule) {
                rowDict[targetKey] = v;
                continue;
            }

            if (fieldRule.type === 'N' || fieldRule.type === 'F') {
                rowDict[targetKey] = PharmaMath.cleanDecimal(v);
            } else if (fieldRule.type === 'D') {
                rowDict[targetKey] = DateEngine.parseAnyDate(v);
            } else if (fieldRule.type === 'C') {
                if (targetKey === 'CODEPST') {
                    rowDict[targetKey] = EncodingGuard.sanitizeCodepstProtek(String(v || ''));
                } else if (['EAN13', 'GTIN'].includes(targetKey)) {
                    rowDict[targetKey] = EncodingGuard.sanitizeBarcode(v);
                } else if (targetKey === 'SER') {
                    rowDict[targetKey] = EncodingGuard.sanitizeSerial(v);
                } else {
                    rowDict[targetKey] = EncodingGuard.sanitizeText366(String(v || ''));
                }
            } else {
                rowDict[targetKey] = v;
            }
        }

        if (!rowDict.NDOC) rowDict.NDOC = defaultNdoc;
        if (!rowDict.DATEDOC) rowDict.DATEDOC = defaultDocDate;
        if (!rowDict.PODRCD) rowDict.PODRCD = defaultPodrcd;
        if (!rowDict.BILLNUM) rowDict.BILLNUM = rowDict.NDOC;
        if (!rowDict.BILLDT) rowDict.BILLDT = rowDict.DATEDOC;
        if (!rowDict.NUMZ) rowDict.NUMZ = parseInt(rowDict.NDOC, 10) || 1;
        if (!rowDict.DATEZ) rowDict.DATEZ = rowDict.DATEDOC;

        mapped[i] = rowDict;
    }

    return mapped;
}

self.onmessage = async (event) => {
    const { taskId, action, payload } = event.data || {};
    if (action === 'EXPORT_DBF') {
        try {
            const { fieldsMeta, records, encoding, languageByte } = payload;
            const descriptors = fieldsMeta.map(f => new DBFFieldDescriptor(f.name, f.type, f.length, f.decimal));
            const buffer = WebDBFEngine.writeDBF(descriptors, records, encoding, languageByte);
            self.postMessage({ type: 'done', taskId, result: { buffer } }, [buffer]);
        } catch (err) {
            self.postMessage({ type: 'error', taskId, message: err.message || 'Ошибка записи DBF в Worker' });
        }
        return;
    }

    if (action !== 'IMPORT_FILE') return;

    const { buffer, fileName, defaultNaklSchema, learnedSynonyms = {} } = payload;
    const ext = (fileName || '').split('.').pop().toLowerCase();

    try {
        reportProgress(taskId, 15, `Чтение бинарного потока (${ext.toUpperCase()})...`);

        // 1. Ветка DBF: авто-детекция формата (Накладная / Прайс / Отказ) прямо в воркере
        if (ext === 'dbf') {
            let parsed = WebDBFEngine.readDBF(buffer);
            reportProgress(taskId, 55, 'Определение формата DBF...');

            const detectedDriver = FormatRegistry.detectByFields(parsed.fields);

            if (detectedDriver.id === 'price' || detectedDriver.id === 'otkaz') {
                const forcedEncoding = (parsed.languageByte === 0x00 || parsed.languageByte === undefined)
                    ? detectedDriver.defaultEncoding
                    : parsed.activeEncoding;

                if (forcedEncoding === 'cp866' && parsed.activeEncoding !== 'cp866') {
                    try { parsed = WebDBFEngine.readDBF(buffer, 'cp866'); } catch (e) {}
                }

                reportProgress(taskId, 80, `Нормализация (${detectedDriver.badgeText})...`);
                const customSchemaFields = parsed.fields.map(f => ({
                    name: f.name, type: f.type, length: f.length, decimal: f.decimal
                }));
                const driverSchema = detectedDriver.getSchema(parsed.fields);
                const records = parsed.records.map(r => detectedDriver.normalizeRecord(r, driverSchema));

                reportProgress(taskId, 100, 'Готово');
                self.postMessage({
                    type: 'done',
                    taskId,
                    result: {
                        driverId: detectedDriver.id,
                        customSchemaFields,
                        encoding: forcedEncoding,
                        records,
                        metaHeader: {},
                        canonicalHeaders: driverSchema.fields.map(f => f.name)
                    }
                });
                return;
            }

            // Обычная DBF-накладная
            reportProgress(taskId, 75, 'Санитайзинг и маппинг строк накладной...');
            const { records: cleanedRecords } = PipelineSanitizers.cleanBatch(parsed.records);
            const mappedRecords = mapNaklRecords(cleanedRecords, {}, defaultNaklSchema, learnedSynonyms);

            reportProgress(taskId, 100, 'Готово');
            self.postMessage({
                type: 'done',
                taskId,
                result: {
                    driverId: 'nakl',
                    encoding: parsed.activeEncoding,
                    records: mappedRecords,
                    metaHeader: {},
                    canonicalHeaders: defaultNaklSchema.fields.map(f => f.name)
                }
            });
            return;
        }

        // XML УПД: разбор в изолированном потоке
        if (ext === 'xml') {
            reportProgress(taskId, 40, 'Разбор XML УПД ФНС...');
            const xmlRes = UpdXmlImporter.parse(buffer);
            reportProgress(taskId, 100, 'Готово');
            self.postMessage({
                type: 'done',
                taskId,
                result: {
                    driverId: 'nakl',
                    encoding: 'cp866',
                    records: xmlRes.records,
                    metaHeader: xmlRes.metaHeader,
                    canonicalHeaders: defaultNaklSchema.fields.map(f => f.name)
                }
            });
            return;
        }

        // MS Access требует MEMFS и поэтому делегируется основному потоку
        if (ext === 'accdb' || ext === 'mdb') {
            self.postMessage({ type: 'fallback', taskId, reason: 'ACCESS_MAIN_THREAD' });
            return;
        }

        // 2. Ветка Excel / JSON / CSV
        let rawHeaders = [];
        let rawRecords = [];
        let metaHeader = {};

        if (ext === 'xlsx' || ext === 'xls') {
            reportProgress(taskId, 30, 'Распаковка Excel OpenXML...');
            const XLSX = await ensureXlsxInWorker();
            if (!XLSX) {
                self.postMessage({ type: 'fallback', taskId, reason: 'NO_XLSX_IN_WORKER' });
                return;
            }

            const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];
            reportProgress(taskId, 55, 'Конвертация ячеек листа...');
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });

            if (jsonData.length > 0) {
                let headerRowIdx = 0;
                for (let i = 0; i < Math.min(jsonData.length, 20); i++) {
                    const rowStr = jsonData[i].join(' ').toUpperCase();
                    if (rowStr.includes('НАИМЕНОВАНИЕ') || rowStr.includes('ТОВАР') || rowStr.includes('ЦЕНА') || rowStr.includes('CODEPST')) {
                        headerRowIdx = i;
                        break;
                    }
                }
                rawHeaders = jsonData[headerRowIdx].map(h => String(h || '').trim());
                rawRecords = jsonData.slice(headerRowIdx + 1).map(row => {
                    const obj = {};
                    for (let cIdx = 0; cIdx < rawHeaders.length; cIdx++) {
                        const h = rawHeaders[cIdx];
                        if (h) obj[h] = row[cIdx] !== undefined ? row[cIdx] : "";
                    }
                    return obj;
                });
            }
        } else if (ext === 'json') {
            reportProgress(taskId, 45, 'Разбор 1C JSON...');
            const text = new TextDecoder('utf-8').decode(buffer);
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed)) {
                rawRecords = parsed;
            } else if (parsed && typeof parsed === 'object') {
                metaHeader = { ...parsed };
                delete metaHeader.LINES;
                delete metaHeader.ITEMS;
                rawRecords = parsed.LINES || parsed.ITEMS || parsed.PRODUCTS || [];
            }
        } else {
            reportProgress(taskId, 45, 'Разбор CSV/TSV...');
            const text = new TextDecoder('windows-1251').decode(buffer);
            const lines = text.split(/\r?\n/).filter(l => l.trim());
            if (lines.length > 0) {
                const delimiter = lines[0].includes(';') ? ';' : (lines[0].includes('\t') ? '\t' : ',');
                rawHeaders = lines[0].split(delimiter).map(h => h.trim().replace(/^"|"$/g, ''));
                rawRecords = lines.slice(1).map(l => {
                    const parts = l.split(delimiter);
                    const obj = {};
                    rawHeaders.forEach((h, idx) => {
                        obj[h] = parts[idx] ? parts[idx].trim().replace(/^"|"$/g, '') : "";
                    });
                    return obj;
                });
            }
        }

        reportProgress(taskId, 75, `Очистка и маппинг (${rawRecords.length} строк)...`);
        const { records: cleanedRecords } = PipelineSanitizers.cleanBatch(rawRecords);
        const hasNameColumn = rawHeaders.some(header => {
            const kClean = String(header).trim().toUpperCase().replace(/[\s.-]/g, '_');
            const kLower = String(header).trim().toLowerCase();
            const target = learnedSynonyms[kLower] || MAPPING_1C_TO_SENTINEL[kClean] || kClean;
            return target === 'NAME';
        });
        if (!hasNameColumn && rawHeaders.length > 0 && cleanedRecords.length > 0 && ['xlsx', 'xls', 'csv'].includes(ext)) {
            self.postMessage({
                type: 'needs_mapping',
                taskId,
                result: { rawHeaders, rawRecords: cleanedRecords, metaHeader }
            });
            return;
        }

        const mappedRecords = mapNaklRecords(cleanedRecords, metaHeader, defaultNaklSchema, learnedSynonyms);

        reportProgress(taskId, 100, 'Готово');
        self.postMessage({
            type: 'done',
            taskId,
            result: {
                driverId: 'nakl',
                encoding: 'cp866',
                records: mappedRecords,
                metaHeader,
                canonicalHeaders: defaultNaklSchema.fields.map(f => f.name)
            }
        });
    } catch (error) {
        self.postMessage({ type: 'error', taskId, message: error.message || 'Ошибка парсинга в Worker' });
    }
};