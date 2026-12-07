/**
 * js/workers/import_worker.js - Продвинутый Web Worker для высокоскоростного импорта/экспорта.
 *
 * Возможности:
 * - Magic-byte детекция реального формата (DBF, Access Jet/ACE, XML УПД, JSON, Excel, CSV/TSV);
 * - Автоопределение кодировки текста (UTF-8 BOM / Strict UTF-8 / Windows-1251 / DOS CP866);
 * - Полноценный RFC 4180 парсер CSV/TSV (корректная работа с кавычками, экранированием и переносами);
 * - O(1) компиляция плана колонок (1 раз на файл вместо миллионных прогонов регулярок в циклах);
 * - Полуавтоматический скоринг форматов (Накладная / Прайс / Отказы) для любых типов файлов;
 * - Чанкованный прогресс без блокировки UI + Zero-Copy Transferable возврат буферов DBF.
 *
 * Developed by Alexander Talents Agency
 */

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

let _xlsxPromise = null;

async function ensureXlsxInWorker() {
    if (self.XLSX) return self.XLSX;
    if (_xlsxPromise) return _xlsxPromise;

    _xlsxPromise = (async () => {
        for (const url of [XLSX_LOCAL_URL, XLSX_CDN_URL]) {
            try {
                const resp = await fetch(url);
                if (!resp.ok) continue;
                const code = await resp.text();
                (0, eval)(code);
                if (self.XLSX) return self.XLSX;
            } catch (_) {
                // Переход к следующему источнику
            }
        }
        return null;
    })();

    const lib = await _xlsxPromise;
    if (!lib) _xlsxPromise = null;
    return lib;
}

function reportProgress(taskId, percent, stage) {
    self.postMessage({
        type: 'progress',
        taskId,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        stage
    });
}

// =========================================================================
// 1. МАГИЧЕСКИЕ БАЙТЫ И ДЕТЕКЦИЯ РЕАЛЬНОГО КОНТЕЙНЕРА
// =========================================================================

function sniffFormat(buffer, fileName = '') {
    const ext = String(fileName || '').split('.').pop().toLowerCase();
    const bytes = new Uint8Array(buffer);
    const len = bytes.length;

    if (len < 4) return ext || 'txt';

    // MS Access (.mdb / .accdb): "Standard Jet DB" / "Standard ACE DB"
    if (ext === 'accdb' || ext === 'mdb') return ext;
    if (len > 20) {
        let sig = '';
        for (let i = 4; i < 19; i++) sig += String.fromCharCode(bytes[i]);
        if (sig.includes('Standard Jet DB') || sig.includes('Standard ACE DB')) return 'accdb';
    }

    // ZIP / OpenXML (.xlsx)
    if (bytes[0] === 0x50 && bytes[1] === 0x4B && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
        return 'xlsx';
    }

    // OLE2 Compound Binary (.xls)
    if (bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0) {
        return 'xls';
    }

    // Проверка бинарного заголовка dBase III/IV/V (даже если файл переименован в .txt/.dat)
    if (len >= 66 && [0x03, 0x30, 0x31, 0x83, 0x8B, 0xF5].includes(bytes[0])) {
        const view = new DataView(buffer);
        const headerLen = view.getUint16(8, true);
        const recLen = view.getUint16(10, true);
        if (headerLen >= 65 && headerLen <= len && recLen > 1 && bytes[headerLen - 1] === 0x0D) {
            return 'dbf';
        }
    }

    // Текстовый префикс (пропускаем UTF-8 BOM и пробелы)
    let offset = (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) ? 3 : 0;
    while (offset < Math.min(len, 128) && (bytes[offset] === 0x20 || bytes[offset] === 0x09 || bytes[offset] === 0x0D || bytes[offset] === 0x0A)) {
        offset++;
    }

    const firstChar = String.fromCharCode(bytes[offset] || 0);
    if (firstChar === '<') {
        const preview = decodeTextFast(bytes.subarray(offset, Math.min(len, offset + 512)));
        if (/<\?xml|<Файл|<Документ|<СведТов/i.test(preview)) {
            return 'xml';
        }
    }
    if (firstChar === '{' || firstChar === '[') {
        if (ext === 'json' || ext === 'txt' || ext === '') return 'json';
    }

    return ext || 'csv';
}

function decodeTextFast(uint8) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(uint8);
    } catch (_) {
        return new TextDecoder('windows-1251').decode(uint8);
    }
}

function decodeTextSmart(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length === 0) return { text: '', encoding: 'utf-8' };

    // 1. Явный UTF-8 BOM
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' };
    }

    // 2. Строгий UTF-8
    try {
        const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return { text: utf8Text, encoding: 'utf-8' };
    } catch (_) {
        // Не UTF-8: сравниваем статистику байтов CP1251 vs CP866
    }

    const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
    let score1251 = 0;
    let score866 = 0;

    for (let i = 0; i < sample.length; i++) {
        const b = sample[i];
        if ((b >= 0xC0 && b <= 0xFF) || b === 0xA8 || b === 0xB8) score1251++;
        if ((b >= 0x80 && b <= 0xAF) || (b >= 0xE0 && b <= 0xF1)) score866++;
    }

    if (score866 > score1251 * 1.25) {
        return { text: WebDBFEngine.decodeCP866(bytes), encoding: 'cp866' };
    }
    return { text: new TextDecoder('windows-1251').decode(bytes), encoding: 'windows-1251' };
}

// =========================================================================
// 2. НАДЕЖНЫЙ RFC 4180 ПАРСЕР CSV / TSV
// =========================================================================

function detectCsvDelimiter(text) {
    const firstLines = text.split(/\r?\n/, 5).join('\n');
    const candidates = [';', '\t', ','];
    let bestDelim = ';';
    let bestCount = -1;

    for (const delim of candidates) {
        let count = 0;
        let inQuotes = false;
        for (let i = 0; i < firstLines.length; i++) {
            const ch = firstLines[i];
            if (ch === '"') inQuotes = !inQuotes;
            else if (!inQuotes && ch === delim) count++;
        }
        if (count > bestCount) {
            bestCount = count;
            bestDelim = delim;
        }
    }
    return bestCount > 0 ? bestDelim : ';';
}

function parseCsvRfc4180(text) {
    const delimiter = detectCsvDelimiter(text);
    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;
    const len = text.length;

    for (let i = 0; i < len; i++) {
        const ch = text[i];

        if (inQuotes) {
            if (ch === '"') {
                if (i + 1 < len && text[i + 1] === '"') {
                    currentField += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                currentField += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === delimiter) {
                currentRow.push(currentField.trim());
                currentField = '';
            } else if (ch === '\r' || ch === '\n') {
                if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') i++;
                currentRow.push(currentField.trim());
                if (currentRow.some(cell => cell !== '')) {
                    rows.push(currentRow);
                }
                currentRow = [];
                currentField = '';
            } else {
                currentField += ch;
            }
        }
    }

    if (currentField !== '' || currentRow.length > 0) {
        currentRow.push(currentField.trim());
        if (currentRow.some(cell => cell !== '')) {
            rows.push(currentRow);
        }
    }

    if (rows.length === 0) return { rawHeaders: [], rawRecords: [] };

    const rawHeaders = deduplicateHeaders(rows[0]);
    const rawRecords = [];

    for (let r = 1; r < rows.length; r++) {
        const cells = rows[r];
        const obj = {};
        for (let c = 0; c < rawHeaders.length; c++) {
            const h = rawHeaders[c];
            if (h) obj[h] = cells[c] !== undefined ? cells[c] : '';
        }
        rawRecords.push(obj);
    }

    return { rawHeaders, rawRecords };
}

function deduplicateHeaders(headers) {
    const seen = new Map();
    return headers.map((raw, idx) => {
        const clean = String(raw || '').trim();
        if (!clean) return `__EMPTY_${idx}`;
        const count = seen.get(clean) || 0;
        seen.set(clean, count + 1);
        return count === 0 ? clean : `${clean}_${count + 1}`;
    });
}

// =========================================================================
// 3. EXCEL ПАРСЕР (ПОИСК ШАПКИ И ЧИСТЫЕ ЗАГОЛОВКИ)
// =========================================================================

const HEADER_KEYWORDS = [
    'НАИМЕНОВАНИЕ', 'ТОВАР', 'ПРЕПАРАТ', 'ЦЕНА', 'КОЛИЧЕСТВО', 'КОЛ-ВО',
    'АРТИКУЛ', 'ШТРИХ', 'EAN', 'СЕРИЯ', 'СРОК', 'CODEPST', 'NAME', 'PRICE'
];

function extractExcelData(XLSX, buffer) {
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    const targetSheet = workbook.SheetNames.find(n => {
        const sheet = workbook.Sheets[n];
        return sheet && sheet['!ref'];
    }) || workbook.SheetNames[0];

    const worksheet = workbook.Sheets[targetSheet];
    const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

    if (!jsonData || jsonData.length === 0) {
        return { rawHeaders: [], rawRecords: [] };
    }

    let headerRowIdx = 0;
    let bestScore = 0;
    const scanLimit = Math.min(jsonData.length, 25);

    for (let i = 0; i < scanLimit; i++) {
        const row = jsonData[i];
        if (!Array.isArray(row)) continue;
        const upperRow = row.map(c => String(c || '').toUpperCase());
        let score = 0;
        for (const cell of upperRow) {
            if (!cell) continue;
            if (HEADER_KEYWORDS.some(kw => cell.includes(kw))) score++;
        }
        if (score > bestScore) {
            bestScore = score;
            headerRowIdx = i;
        }
    }

    const rawHeaders = deduplicateHeaders(jsonData[headerRowIdx]);
    const rawRecords = [];

    for (let r = headerRowIdx + 1; r < jsonData.length; r++) {
        const row = jsonData[r];
        if (!Array.isArray(row)) continue;
        const obj = {};
        let hasAnyValue = false;

        for (let c = 0; c < rawHeaders.length; c++) {
            const h = rawHeaders[c];
            const val = row[c] !== undefined && row[c] !== null ? row[c] : '';
            if (val !== '') hasAnyValue = true;
            if (!h.startsWith('__EMPTY_') || val !== '') {
                obj[h] = val;
            }
        }
        if (hasAnyValue) rawRecords.push(obj);
    }

    return {
        rawHeaders: rawHeaders.filter(h => !h.startsWith('__EMPTY_')),
        rawRecords
    };
}

// =========================================================================
// 4. O(1) МАППИНГ И КОМПИЛЯЦИЯ ПЛАНА КОЛОНОК
// =========================================================================

function buildColumnPlan(sampleRecordKeys, schema, learnedSynonyms = {}) {
    const fieldMap = new Map();
    if (schema?.fields) {
        for (const f of schema.fields) {
            fieldMap.set(f.name.toUpperCase(), f);
        }
    }

    const normalizedLearned = {};
    for (const [k, v] of Object.entries(learnedSynonyms || {})) {
        normalizedLearned[String(k).trim().toLowerCase()] = String(v).trim().toUpperCase();
    }

    const plan = new Map();
    for (const rawKey of sampleRecordKeys) {
        const kClean = String(rawKey).trim().toUpperCase().replace(/[\s.-]/g, '_');
        const kLower = String(rawKey).trim().toLowerCase();
        const targetKey = normalizedLearned[kLower] || MAPPING_1C_TO_SENTINEL[kClean] || kClean;
        const rule = fieldMap.get(targetKey) || null;
        plan.set(rawKey, { targetKey, rule });
    }
    return plan;
}

function castCellValue(targetKey, rule, val) {
    if (!rule) return val;

    if (rule.type === 'N' || rule.type === 'F') {
        return PharmaMath.cleanDecimal(val);
    }
    if (rule.type === 'D') {
        return DateEngine.parseAnyDate(val);
    }
    if (rule.type === 'C') {
        if (targetKey === 'CODEPST') return EncodingGuard.sanitizeCodepstProtek(String(val ?? ''));
        if (targetKey === 'EAN13' || targetKey === 'GTIN') return EncodingGuard.sanitizeBarcode(val);
        if (targetKey === 'SER') return EncodingGuard.sanitizeSerial(val);
        return EncodingGuard.sanitizeText366(String(val ?? ''));
    }
    return val;
}

function mapNaklRecords(taskId, cleanedRecords, metaHeader, schema, learnedSynonyms = {}) {
    const total = cleanedRecords.length;
    if (total === 0) return [];

    const defaultDocDate = metaHeader.DATEDOC
        ? DateEngine.parseAnyDate(metaHeader.DATEDOC)
        : new Date().toISOString().split('T')[0];
    const defaultNdoc = String(metaHeader.NDOC || '1').trim();
    const defaultPodrcd = String(metaHeader.PODRCD || '001').trim();

    // Собираем уникальные ключи из первых 10 строк (на случай разреженных JSON-объектов)
    const keySet = new Set();
    for (let i = 0; i < Math.min(total, 10); i++) {
        for (const k of Object.keys(cleanedRecords[i])) keySet.add(k);
    }
    const plan = buildColumnPlan(keySet, schema, learnedSynonyms);
    const mapped = new Array(total);
    const progressStep = total >= 10000 ? 5000 : 0;

    for (let i = 0; i < total; i++) {
        const r = cleanedRecords[i];
        const rowDict = {};

        for (const [rawKey, val] of Object.entries(r)) {
            let entry = plan.get(rawKey);
            if (!entry) {
                const dynamicPlan = buildColumnPlan([rawKey], schema, learnedSynonyms);
                entry = dynamicPlan.get(rawKey);
                plan.set(rawKey, entry);
            }
            rowDict[entry.targetKey] = castCellValue(entry.targetKey, entry.rule, val);
        }

        if (!rowDict.NDOC) rowDict.NDOC = defaultNdoc;
        if (!rowDict.DATEDOC) rowDict.DATEDOC = defaultDocDate;
        if (!rowDict.PODRCD) rowDict.PODRCD = defaultPodrcd;
        if (!rowDict.BILLNUM) rowDict.BILLNUM = rowDict.NDOC;
        if (!rowDict.BILLDT) rowDict.BILLDT = rowDict.DATEDOC;
        if (!rowDict.NUMZ) rowDict.NUMZ = parseInt(rowDict.NDOC, 10) || 1;
        if (!rowDict.DATEZ) rowDict.DATEZ = rowDict.DATEDOC;

        mapped[i] = rowDict;

        if (progressStep && i > 0 && i % progressStep === 0) {
            const pct = 75 + Math.round((i / total) * 20);
            reportProgress(taskId, pct, `Нормализация данных (${i} / ${total})...`);
        }
    }

    return mapped;
}

// =========================================================================
// 5. АНАЛИЗ ФОРМАТА (ПОЛУАВТОМАТИЧЕСКОЕ ПЕРЕКЛЮЧЕНИЕ)
// =========================================================================

function analyzeDocumentFormat(rawHeaders, fileName, cleanedRecords) {
    if (typeof FormatRegistry.scoreFormat === 'function') {
        return FormatRegistry.scoreFormat(rawHeaders, fileName, cleanedRecords);
    }

    // Безопасный встроенный скоринг, если format_registry.js еще не обновлен
    const upper = (rawHeaders || []).map(h => String(h || '').trim().toUpperCase());
    const joined = upper.join(' | ');
    const lowerName = String(fileName || '').toLowerCase();

    const hasNakl = /NDOC|DATEDOC|SUMSTR|BILLNUM|НОМЕР\s*НАКЛ|ДАТА\s*НАКЛ|СУММА\s*С\s*НДС/.test(joined);
    const hasOtkaz = /DATEEXP|ДАТА\s*ОТКАЗ/.test(joined) || (/otkaz|отказ|дефект/.test(lowerName) && !hasNakl);
    const hasPriceWord = /price|прайс|ost|остат/.test(lowerName);
    const hasNameAndPrice = /NAME|НАИМЕН|ТОВАР/.test(joined) && /PRICE|ЦЕНА/.test(joined);

    if (hasOtkaz) {
        return { driverId: 'otkaz', confidence: 85, reason: 'обнаружены поля файла отказов/дефектуры' };
    }
    if (!hasNakl && hasNameAndPrice) {
        return {
            driverId: 'price',
            confidence: hasPriceWord ? 90 : 65,
            reason: 'отсутствуют реквизиты накладной (NDOC / DATEDOC / SUMSTR)'
        };
    }
    return { driverId: 'nakl', confidence: 80, reason: 'стандартная накладная' };
}

function adaptRecordsForDriver(mappedRecords, targetDriver) {
    const targetSchema = targetDriver.getSchema();
    const id = targetDriver.id;
    return mappedRecords.map(r => {
        const copy = { ...r };
        if ((id === 'price' || id === 'otkaz') && (copy.PRICE === undefined || copy.PRICE === '') && copy.PRICE2 !== undefined) {
            copy.PRICE = copy.PRICE2;
        }
        return targetDriver.normalizeRecord(copy, targetSchema);
    });
}

// =========================================================================
// 6. ОСНОВНОЙ ДИСПЕТЧЕР ЗАДАЧ WORKER
// =========================================================================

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

    const startedAt = performance.now();
    const { buffer, fileName, defaultNaklSchema, learnedSynonyms = {} } = payload;

    try {
        const detectedFormat = sniffFormat(buffer, fileName);
        reportProgress(taskId, 12, `Анализ потока (${detectedFormat.toUpperCase()})...`);

        // 1. MS Access делегируется основному потоку (требует MEMFS)
        if (detectedFormat === 'accdb' || detectedFormat === 'mdb') {
            self.postMessage({ type: 'fallback', taskId, reason: 'ACCESS_MAIN_THREAD' });
            return;
        }

        // 2. Бинарный DBF
        if (detectedFormat === 'dbf') {
            let parsed = WebDBFEngine.readDBF(buffer);
            reportProgress(taskId, 50, 'Определение схемы dBase...');

            const detectedDriver = FormatRegistry.detectByFields(parsed.fields);
            const rawFieldNames = parsed.fields.map(f => f.name);

            if (detectedDriver.id === 'price' || detectedDriver.id === 'otkaz') {
                const forcedEncoding = (parsed.languageByte === 0x00 || parsed.languageByte === undefined)
                    ? detectedDriver.defaultEncoding
                    : parsed.activeEncoding;

                if (forcedEncoding === 'cp866' && parsed.activeEncoding !== 'cp866') {
                    try { parsed = WebDBFEngine.readDBF(buffer, 'cp866'); } catch (_) {}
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
                        canonicalHeaders: driverSchema.fields.map(f => f.name),
                        elapsedMs: Math.round(performance.now() - startedAt)
                    }
                });
                return;
            }

            reportProgress(taskId, 70, 'Санация и маппинг накладной DBF...');
            const { records: cleanedRecords } = PipelineSanitizers.cleanBatch(parsed.records);
            const mappedRecords = mapNaklRecords(taskId, cleanedRecords, {}, defaultNaklSchema, learnedSynonyms);
            const analysis = analyzeDocumentFormat(rawFieldNames, fileName, cleanedRecords);

            reportProgress(taskId, 100, 'Готово');
            self.postMessage({
                type: 'done',
                taskId,
                result: {
                    driverId: 'nakl',
                    suggestedDriverId: analysis.driverId !== 'nakl' ? analysis.driverId : null,
                    suggestionReason: analysis.driverId !== 'nakl' ? analysis.reason : '',
                    encoding: parsed.activeEncoding,
                    records: mappedRecords,
                    metaHeader: {},
                    canonicalHeaders: defaultNaklSchema.fields.map(f => f.name),
                    elapsedMs: Math.round(performance.now() - startedAt)
                }
            });
            return;
        }

        // 3. XML УПД ФНС (970@ / 820@)
        if (detectedFormat === 'xml') {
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
                    canonicalHeaders: defaultNaklSchema.fields.map(f => f.name),
                    elapsedMs: Math.round(performance.now() - startedAt)
                }
            });
            return;
        }

        // 4. Табличные и текстовые форматы (Excel / JSON / CSV / TSV)
        let rawHeaders = [];
        let rawRecords = [];
        let metaHeader = {};

        if (detectedFormat === 'xlsx' || detectedFormat === 'xls') {
            reportProgress(taskId, 28, 'Загрузка OpenXML парсера...');
            const XLSX = await ensureXlsxInWorker();
            if (!XLSX) {
                self.postMessage({ type: 'fallback', taskId, reason: 'NO_XLSX_IN_WORKER' });
                return;
            }
            reportProgress(taskId, 50, 'Извлечение таблицы Excel...');
            const extracted = extractExcelData(XLSX, buffer);
            rawHeaders = extracted.rawHeaders;
            rawRecords = extracted.rawRecords;
        } else if (detectedFormat === 'json') {
            reportProgress(taskId, 45, 'Разбор 1C JSON...');
            const { text } = decodeTextSmart(buffer);
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed)) {
                rawRecords = parsed;
            } else if (parsed && typeof parsed === 'object') {
                metaHeader = { ...parsed };
                delete metaHeader.LINES;
                delete metaHeader.ITEMS;
                delete metaHeader.PRODUCTS;
                rawRecords = parsed.LINES || parsed.ITEMS || parsed.PRODUCTS || [];
            }
            if (rawRecords.length > 0) {
                rawHeaders = Object.keys(rawRecords[0]);
            }
        } else {
            reportProgress(taskId, 45, 'Разбор CSV/TSV с автоопределением кодировки...');
            const { text } = decodeTextSmart(buffer);
            const parsedCsv = parseCsvRfc4180(text);
            rawHeaders = parsedCsv.rawHeaders;
            rawRecords = parsedCsv.rawRecords;
        }

        reportProgress(taskId, 68, `Очистка пустых строк (${rawRecords.length})...`);
        const { records: cleanedRecords } = PipelineSanitizers.cleanBatch(rawRecords);

        // Проверка наличия ключевой колонки NAME перед авто-маппингом
        const columnPlan = buildColumnPlan(rawHeaders, defaultNaklSchema, learnedSynonyms);
        let hasNameColumn = false;
        for (const entry of columnPlan.values()) {
            if (entry.targetKey === 'NAME') {
                hasNameColumn = true;
                break;
            }
        }

        if (!hasNameColumn && rawHeaders.length > 0 && cleanedRecords.length > 0 && ['xlsx', 'xls', 'csv', 'tsv', 'txt'].includes(detectedFormat)) {
            self.postMessage({
                type: 'needs_mapping',
                taskId,
                result: { rawHeaders, rawRecords: cleanedRecords, metaHeader }
            });
            return;
        }

        const mappedRecords = mapNaklRecords(taskId, cleanedRecords, metaHeader, defaultNaklSchema, learnedSynonyms);
        const analysis = analyzeDocumentFormat(rawHeaders, fileName, cleanedRecords);

        let finalDriverId = 'nakl';
        let finalRecords = mappedRecords;
        let suggestedDriverId = null;
        let suggestionReason = '';

        if (analysis.driverId !== 'nakl' && analysis.confidence >= 80) {
            finalDriverId = analysis.driverId;
            const targetDriver = FormatRegistry.getById(finalDriverId);
            finalRecords = adaptRecordsForDriver(mappedRecords, targetDriver);
        } else if (analysis.driverId !== 'nakl' && analysis.confidence >= 50) {
            suggestedDriverId = analysis.driverId;
            suggestionReason = analysis.reason;
        }

        reportProgress(taskId, 100, 'Готово');
        self.postMessage({
            type: 'done',
            taskId,
            result: {
                driverId: finalDriverId,
                suggestedDriverId,
                suggestionReason,
                encoding: 'cp866',
                records: finalRecords,
                metaHeader,
                canonicalHeaders: defaultNaklSchema.fields.map(f => f.name),
                elapsedMs: Math.round(performance.now() - startedAt)
            }
        });
    } catch (error) {
        self.postMessage({ type: 'error', taskId, message: error.message || 'Ошибка парсинга в Worker' });
    }
};