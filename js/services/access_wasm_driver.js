/** Read-only MS Access adapter. Historical filename retained for compatibility. */
export class AccessDatabaseError extends Error {
    constructor(code, message, cause) { super(message, { cause }); this.name = 'AccessDatabaseError'; this.code = code; }
}
const fail = (code, message, cause) => new AccessDatabaseError(code, message, cause);
const versions = ['Jet 3', 'Jet 4', 'ACE 12', 'ACE 14', 'ACE 15', 'ACE 16', 'ACE 17'];
export function inspectAccessHeader(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 21) throw fail('CORRUPT', 'Файл пуст или обрезан: отсутствует заголовок Access.');
    const bytes = new Uint8Array(buffer);
    const signature = String.fromCharCode(...bytes.subarray(4, 19));
    if (bytes[0] !== 0 || bytes[1] !== 1 || bytes[2] !== 0 || bytes[3] !== 0 || !['Standard Jet DB', 'Standard ACE DB'].includes(signature)) {
        throw fail('FORMAT', 'Файл не является базой Microsoft Access Jet/ACE.');
    }
    const version = bytes[20];
    if (!versions[version] || (version < 2) !== (signature === 'Standard Jet DB')) throw fail('UNSUPPORTED', `Неподдерживаемая версия Access: ${version}.`);
    const pageSize = version === 0 ? 2048 : 4096;
    if (buffer.byteLength < pageSize * 3 || buffer.byteLength % pageSize) throw fail('CORRUPT', 'Размер файла не соответствует страницам Jet/ACE; возможно, файл обрезан.');
    return { format: versions[version], version, pageSize };
}
function classify(error) {
    if (error instanceof AccessDatabaseError) return error;
    const msg = String(error?.message || error);
    if (/password|encrypt|decrypt|cipher|cryptography|codec|protect/i.test(msg)) return fail('PROTECTED', 'База защищена паролем или использует шифрование. Откройте разрешённую незашифрованную копию Access.', error);
    if (/unsupported|not supported|not implemented|unknown column type|unknown jet/i.test(msg)) return fail('UNSUPPORTED', `Особенность формата Access не поддерживается: ${msg}`, error);
    return fail('CORRUPT', `Не удалось прочитать структуру Access: ${msg}. Проверьте целостность базы.`, error);
}
let enginePromise;
async function loadEngine() {
    if (!enginePromise) enginePromise = import('../vendor/access_reader.bundle.js').catch(error => {
        enginePromise = null;
        throw fail('ENGINE_MISSING', 'Локальный JS-движок Access не собран. Выполните команды из README_MODULE3.md.', error);
    });
    return enginePromise;
}
function ownValue(row, key) {
    if (!Object.hasOwn(row, key)) throw fail('CORRUPT', `Парсер не вернул поле «${key}». Импорт остановлен.`);
    return row[key];
}
function copyValue(value) {
    if (value == null || ['string', 'boolean', 'bigint'].includes(typeof value)) return value ?? null;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (value instanceof Date && Number.isFinite(value.getTime())) return new Date(value.getTime());
    if (value instanceof Uint8Array) return new Uint8Array(value);
    throw fail('UNSUPPORTED', 'В таблице обнаружено неподдерживаемое или некорректное значение Access.');
}
/** The loader seam is also used by contract tests; no simulated reader is used at runtime. */
export function createAccessReaderApi(loader = loadEngine) {
    async function open(buffer) {
        const header = inspectAccessHeader(buffer);
        const { openAccessReader } = await loader();
        const reader = openAccessReader(buffer);
        if (reader.getPassword?.()) throw fail('PROTECTED', 'База Access защищена паролем. Используйте разрешённую копию без пароля.');
        const names = reader.getTableNames({ normalTables: true, systemTables: false, linkedTables: false }).filter(n => !/^(MSys|USys|~)/i.test(n));
        const linkedTables = reader.getTableNames({ normalTables: false, systemTables: false, linkedTables: true });
        return { reader, names, linkedTables, header };
    }
    function schema(table) { return table.getColumns().map(c => ({ name: c.name, type: c.type, size: c.size, nullable: c.nullable, fixedLength: c.fixedLength, autoLong: c.autoLong, autoUUID: c.autoUUID, precision: c.precision, scale: c.scale })); }
    function read(table, columns) {
        if (columns.some(c => /complex|attachment|multivalue/i.test(c.type))) throw fail('UNSUPPORTED', 'Сложные поля Access (вложения / многозначные поля) нельзя корректно перенести этим драйвером.');
        return table.getData().map(row => Object.fromEntries(columns.map(c => [c.name, copyValue(ownValue(row, c.name))])));
    }
    return {
        async inspectAccessDatabase(buffer) {
            try {
                const { reader, names, linkedTables, header } = await open(buffer);
                const tables = names.map(name => {
                    let columns = [];
                    try {
                        const table = reader.getTable(name);
                        columns = schema(table);
                        // Scan actual live rows; metadata rowCount alone may be stale.
                        const probe = columns.find(c => !/complex|attachment|multivalue|ole|binary|memo/i.test(c.type));
                        const rowCount = table.getData({ columns: probe ? [probe.name] : [] }).length;
                        const unsupported = columns.some(c => /complex|attachment|multivalue/i.test(c.type));
                        return { name, columns, rowCount, ...(unsupported ? { error: 'Содержит сложные поля Access; перенос не поддерживается.' } : {}) };
                    } catch (error) {
                        const e = classify(error);
                        return { name, columns, rowCount: null, error: e.message, errorCode: e.code };
                    }
                });
                return { ...header, tables, linkedTables };
            } catch (error) { throw classify(error); }
        },
        async readAccessTable(buffer, name) {
            try {
                const { reader, names } = await open(buffer);
                if (!names.includes(name)) throw fail('TABLE_NOT_FOUND', 'Локальная пользовательская таблица не найдена.');
                const table = reader.getTable(name);
                return read(table, schema(table));
            } catch (error) { throw classify(error); }
        }
    };
}
const api = createAccessReaderApi();
export const inspectAccessDatabase = api.inspectAccessDatabase;
export const readAccessTable = api.readAccessTable;
export class AccessWasmDriver {
    static isAccessFile(name) { return /\.(mdb|accdb)$/i.test(String(name || '')); }
    static inspectAccessDatabase = inspectAccessDatabase;
    static readAccessTable = readAccessTable;
    static async readAccessDatabase(buffer, target = null) {
        const { tables } = await inspectAccessDatabase(buffer);
        const table = target == null ? tables.find(t => !t.error && /номенклатура|товары|препараты|drugs|products|items|price/i.test(t.name)) || tables.find(t => !t.error) : tables.find(t => t.name === target && !t.error);
        if (!table) throw fail('TABLE_NOT_FOUND', 'Нет доступной пользовательской таблицы.');
        return { tableName: table.name, columns: table.columns.map(c => c.name), records: await readAccessTable(buffer, table.name) };
    }
}
