/**
 * js/services/sqlite_wasm_service.js - Автономная реляционная СУБД Mini-ERP в браузере на базе SQLite WASM (sql.js).
 * 
 * Обеспечивает:
 * - Локальный учет номенклатуры с O(1) индексами по EAN-13, GTIN и артикулам;
 * - Журнал проведенных накладных с защитой от повторного проведения по SHA-256;
 * - Журнал дефектуры и недопоставок (defectura_log);
 * - Аналитику динамики закупочных цен и расчет наценок.
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { accessSqlValue } from './access_transfer.js';
import { PharmaMath, GS1BarcodeValidator } from '../engine/pharma_math.js';
import { DateEngine } from '../engine/date_engine.js';
import { EncodingGuard } from '../engine/text_engine.js';

// A console request is exactly one SQL statement. Semicolons in strings/comments
// do not split it; SQLite itself parses and enforces query_only for read queries.
export function classifyConsoleSql(value) {
    const sql = String(value ?? '').trim();
    let first = '', ended = false, i = 0;
    while (i < sql.length) {
        const c = sql[i];
        if (/\s/.test(c)) { i++; continue; }
        if (sql.startsWith('--', i)) { const end = sql.indexOf('\n', i); i = end < 0 ? sql.length : end+1; continue; }
        if (sql.startsWith('/*', i)) { const end = sql.indexOf('*/', i+2); if (end < 0) throw new Error('Незакрытый SQL-комментарий'); i = end+2; continue; }
        if (c === ';') { ended = true; i++; continue; }
        if (ended) throw new Error('Выполняйте только один SQL-запрос за раз');
        if (!first) { const m = /^[A-Za-z]+/.exec(sql.slice(i)); if (!m) throw new Error('Ожидается SELECT или SQL-команда'); first = m[0].toUpperCase(); i += m[0].length; continue; }
        if (['\'', '"', '`', '['].includes(c)) {
            const end = c === '[' ? ']' : c; let closed = false; i++;
            while (i < sql.length) { if (sql[i++] === end) { if (c !== '[' && sql[i] === end) { i++; continue; } closed = true; break; } }
            if (!closed) throw new Error('Незакрытая SQL-строка или идентификатор');
        } else i++;
    }
    if (['SELECT','WITH'].includes(first)) return { sql, readOnly:true };
    if (['DROP','DELETE','UPDATE'].includes(first)) return { sql, readOnly:false };
    throw new Error('Допустимы SELECT/WITH и подтверждённые DROP, DELETE, UPDATE');
}

const LEGACY_KEY = 'main_erp_db';
const SNAPSHOT_KEY = 'main_erp_snapshot_v2';

export class SQLiteWasmService {
    static db = null;
    static SQL = null;
    static isInitialized = false;
    static initializationPromise = null;
    static snapshotRevision = 0;
    static writeQueue = Promise.resolve();
    static channel = null;

    static _notifyChange(revision) {
        globalThis.window?.dispatchEvent?.(new CustomEvent('pharmagate-erp-change', { detail: { revision } }));
    }

    static _listenForChanges() {
        if (this.channel || !globalThis.window || typeof BroadcastChannel !== 'function') return;
        try {
            this.channel = new BroadcastChannel('pharmagate-mini-erp');
            this.channel.unref?.();
            this.channel.onmessage = ({ data }) => {
                if (Number.isSafeInteger(data?.revision) && data.revision > this.snapshotRevision)
                    this._notifyChange(data.revision);
            };
        } catch (error) {
            console.warn('[Mini-ERP] Уведомления между вкладками недоступны', error);
        }
    }

    static _writeSnapshot(change, { allowMemory = false } = {}) {
        const job = this.writeQueue.then(async () => {
            await this.initDatabase();
            const current = this.db;
            if (!this.SQL) {
                if (allowMemory) return { result: change(current), persisted: false };
                this._requireAccessSqlite();
            }
            const { Database } = this.SQL;
            const candidate = new Database(current.export());
            try {
                const result = change(candidate);
                const bytes = candidate.export();
                const revision = await this._saveDatabaseToIndexedDB(
                    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), this.snapshotRevision
                );
                this.db = candidate;
                this.snapshotRevision = revision;
                try { current.close(); } catch (error) { console.warn('[Mini-ERP] Не удалось закрыть старую копию', error); }
                try { this.channel?.postMessage({ revision }); }
                catch (error) { console.warn('[Mini-ERP] Не удалось уведомить другие вкладки', error); }
                return { result, persisted: true };
            } catch (error) {
                candidate.close();
                if (error.code === 'ERP_REVISION_CONFLICT') {
                    // The attempted change was discarded. Reopen the current snapshot before a manual retry.
                    try {
                        const latest = await this._loadDatabaseFromIndexedDB();
                        const fresh = new Database(new Uint8Array(latest.buffer));
                        this.db = fresh;
                        this.snapshotRevision = latest.revision;
                        current.close();
                    } catch (reloadError) {
                        console.warn('[Mini-ERP] Не удалось перечитать снимок', reloadError);
                    }
                    this._notifyChange(this.snapshotRevision);
                }
                throw error;
            }
        });
        this.writeQueue = job.catch(() => {});
        return job;
    }

    /**
     * Инициализация движка SQLite WASM и создание реляционных таблиц
     */
    static async initDatabase() {
        if (this.initializationPromise) return this.initializationPromise;
        if (this.db) return this.db;
        this.initializationPromise = this._initDatabaseInternal();
        try { return await this.initializationPromise; }
        finally { this.initializationPromise = null; }
    }

    static async _initDatabaseInternal() {
        try {
            if (window.initSqlJs) {
                this.SQL = await window.initSqlJs({
                    locateFile: (file) => `./js/vendor/${file}`
                });
                
                // Проверяем сохраненную базу в IndexedDB или создаем новую
                const snapshot = await this._loadDatabaseFromIndexedDB();
                this.snapshotRevision = snapshot.revision;
                if (snapshot.buffer) {
                    this.db = new this.SQL.Database(new Uint8Array(snapshot.buffer));
                    console.log("[SQLiteWasmService] Локальная база Mini-ERP успешно восстановлена из хранилища.");
                } else {
                    this.db = new this.SQL.Database();
                    console.log("[SQLiteWasmService] Создана новая чистая реляционная база Mini-ERP.");
                }

                this._createTables();
                this._listenForChanges();
                this.isInitialized = true;
                return this.db;
            } else {
                console.warn("[SQLiteWasmService] Библиотека sql.js не подключена. Активирован локальный in-memory режим.");
                this._initInMemoryFallback();
                this.isInitialized = true;
                return this.db;
            }
        } catch (error) {
            console.warn("[SQLiteWasmService] Сбой инициализации SQLite WASM, активирован локальный in-memory режим:", error);
            this._initInMemoryFallback();
            this.isInitialized = true;
            return this.db;
        }
    }

    /**
     * Локальный in-memory дублер на случай блокировки CDN или отсутствия WASM
     * @private
     */
    static _initInMemoryFallback() {
        this.SQL = null;
        const memoryProducts = new Map();
        const memoryDefectura = [];
        this.db = {
            run: () => {},
            prepare: (sql) => {
                let currentRows = [];
                let cursor = 0;
                return {
                    bind: (params = []) => {
                        if (sql.includes('SELECT * FROM products WHERE ean13 = ?')) {
                            const ean = params[0];
                            currentRows = Array.from(memoryProducts.values()).filter(p => p.ean13 === ean).slice(0, 2);
                        } else if (sql.includes('SELECT * FROM products WHERE codepst = ?')) {
                            const code = params[0];
                            const found = memoryProducts.get(code);
                            currentRows = found ? [found] : [];
                        } else if (sql.includes('SELECT COUNT(*) AS total FROM products')) {
                            const q = (params[0] || '').replace(/%/g, '').toLowerCase();
                            const total = Array.from(memoryProducts.values()).filter(p =>
                                !q || (p.name && p.name.toLowerCase().includes(q)) || (p.codepst && p.codepst.toLowerCase().includes(q))
                            ).length;
                            currentRows = [{ total }];
                        } else if (sql.includes('SELECT * FROM products')) {
                            const q = (params[0] || '').replace(/%/g, '').toLowerCase();
                            const limit = params[4] || 50;
                            const offset = params[5] || 0;
                            const filtered = Array.from(memoryProducts.values()).filter(p =>
                                !q || (p.name && p.name.toLowerCase().includes(q)) || (p.codepst && p.codepst.toLowerCase().includes(q))
                            ).slice(offset, offset + limit);
                            currentRows = filtered;
                        }
                        cursor = 0;
                    },
                    step: () => cursor < currentRows.length,
                    getAsObject: () => currentRows[cursor++] || {},
                    run: (params) => {
                        if (sql.includes('INSERT INTO products')) {
                            const [codepst, name, ean13, gtin, cntr, firm, nds, regprc, numgtd] = params;
                            memoryProducts.set(codepst, { codepst, name, ean13, gtin, cntr, firm, nds, regprc, numgtd });
                        } else if (sql.includes('INSERT INTO defectura_log')) {
                            const [codepst, name, refused_qnt, order_price, refusal_sum, podrcd, doc_ndoc, refusal_date] = params;
                            memoryDefectura.push({ codepst, name, refused_qnt, order_price, refusal_sum, podrcd, doc_ndoc, refusal_date });
                        }
                    },
                    free: () => {}
                };
            },
            export: () => new Uint8Array([])
        };
    }

    /**
     * Создание таблиц и высокопроизводительных индексов
     * @private
     */
    static _createTables() {
        if (!this.db) return;

        this.db.run(`
            -- 1. Справочник номенклатуры
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                codepst TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                ean13 TEXT,
                gtin TEXT,
                cntr TEXT DEFAULT 'Россия',
                firm TEXT DEFAULT '-',
                nds INTEGER DEFAULT 10,
                regprc REAL DEFAULT 0.00,
                numgtd TEXT DEFAULT 'б/гтд',
                sertif TEXT DEFAULT '-',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- 2. Журнал проведенных документов
            CREATE TABLE IF NOT EXISTS documents (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                doc_type TEXT NOT NULL,
                ndoc TEXT NOT NULL,
                datedoc DATE NOT NULL,
                network_key TEXT NOT NULL,
                podrcd TEXT NOT NULL,
                total_sum REAL DEFAULT 0.00,
                total_nds REAL DEFAULT 0.00,
                total_qnt REAL DEFAULT 0.00,
                status TEXT DEFAULT 'PROCESSED',
                sha256_hash TEXT UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- 3. Строки спецификаций документов
            CREATE TABLE IF NOT EXISTS document_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                document_id INTEGER NOT NULL,
                codepst TEXT NOT NULL,
                name TEXT NOT NULL,
                ser TEXT DEFAULT 'б/с',
                gdate DATE,
                datemade DATE,
                qnt REAL NOT NULL,
                price1 REAL DEFAULT 0.00,
                price2 REAL NOT NULL,
                price2n REAL NOT NULL,
                sumstr REAL NOT NULL,
                sumsnds REAL NOT NULL,
                nds INTEGER DEFAULT 10,
                ean13 TEXT,
                gtin TEXT,
                FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
            );

            -- 4. Журнал дефектуры и отказов
            CREATE TABLE IF NOT EXISTS defectura_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                codepst TEXT NOT NULL,
                name TEXT NOT NULL,
                refused_qnt REAL NOT NULL,
                order_price REAL NOT NULL,
                refusal_sum REAL NOT NULL,
                podrcd TEXT NOT NULL,
                doc_ndoc TEXT,
                refusal_date DATE NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Высокоскоростные индексы для O(1) поиска
            CREATE INDEX IF NOT EXISTS idx_products_ean13 ON products(ean13);
            CREATE INDEX IF NOT EXISTS idx_products_codepst ON products(codepst);
            CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
            CREATE INDEX IF NOT EXISTS idx_items_codepst ON document_items(codepst);
            CREATE INDEX IF NOT EXISTS idx_docs_hash ON documents(sha256_hash);
        `);
    }

    // Separate relational tables for raw Access imports; never overwrite products.
    static _requireAccessSqlite(db = this.db) {
        if (!this.SQL || !db || typeof db.exec !== 'function') throw new Error('Для импорта Access нужна локальная SQLite WASM (sql.js). In-memory режим не поддерживает произвольные таблицы.');
        db.run(`CREATE TABLE IF NOT EXISTS access_import_catalog (
            id INTEGER PRIMARY KEY AUTOINCREMENT, source_file TEXT NOT NULL, table_name TEXT NOT NULL,
            columns_json TEXT NOT NULL, row_count INTEGER NOT NULL, imported_at TEXT NOT NULL
        )`);
        return db;
    }

    static async importAccessTable(sourceFile, table, records) {
        if (!table.columns.length || table.columns.length > 1999 || records.length !== table.rowCount) throw new Error('Некорректная схема или число строк Access.');
        const columns = table.columns.map((c, i) => ({ ...c, sqlName: `c${i}` }));
        const { result: id, persisted } = await this._writeSnapshot(db => {
            this._requireAccessSqlite(db);
            let id;
            db.run('BEGIN IMMEDIATE');
            try {
                db.run('INSERT INTO access_import_catalog (source_file,table_name,columns_json,row_count,imported_at) VALUES (?,?,?,?,?)', [sourceFile, table.name, JSON.stringify(columns), records.length, new Date().toISOString()]);
                id = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
                if (!Number.isSafeInteger(id) || id < 1) throw new Error('Не удалось создать таблицу Access');
                const type = c => /^(byte|integer|long|boolean)$/.test(c.type) ? 'INTEGER' : /^(float|double)$/.test(c.type) ? 'REAL' : /^(binary|ole)$/.test(c.type) ? 'BLOB' : 'TEXT';
                db.run(`CREATE TABLE access_import_${id} (_row INTEGER PRIMARY KEY, ${columns.map(c => `${c.sqlName} ${type(c)}`).join(',')})`);
                const stmt = db.prepare(`INSERT INTO access_import_${id} (${columns.map(c => c.sqlName).join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
                try { for (const record of records) stmt.run(columns.map(c => accessSqlValue(record[c.name]))); }
                finally { stmt.free(); }
                db.run('COMMIT');
            } catch (error) { db.run('ROLLBACK'); throw error; }
            return id;
        });
        return { id, rowCount: records.length, persisted };
    }

    static listAccessTables() {
        if (!this.SQL || !this.db || typeof this.db.exec !== 'function') return [];
        const db = this._requireAccessSqlite();
        return (db.exec('SELECT id,source_file,table_name,columns_json,row_count FROM access_import_catalog ORDER BY id DESC')[0]?.values || []).map(([id, sourceFile, name, json, rowCount]) => ({ id, sourceFile, name, columns: JSON.parse(json), rowCount }));
    }

    static readImportedAccessTable(id, { query = '', limit = 250, offset = 0 } = {}) {
        const db = this._requireAccessSqlite();
        if (!Number.isSafeInteger(id) || id < 1) throw new Error('Некорректный ID таблицы Access');
        const table = this.listAccessTables().find(t => t.id === id);
        if (!table || !table.columns.every((c, i) => c.sqlName === `c${i}`)) throw new Error('Таблица Access не найдена или повреждена');
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000 || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Некорректная страница Access');
        const filter = String(query || '');
        const where = filter ? ' WHERE ' + table.columns.map(c => `instr(lower(CAST(${c.sqlName} AS TEXT)), lower(?)) > 0`).join(' OR ') : '';
        const params = filter ? table.columns.map(() => filter) : [];
        const totalCount = db.exec(`SELECT COUNT(*) FROM access_import_${id}${where}`, params)[0].values[0][0];
        const values = db.exec(`SELECT ${table.columns.map(c => c.sqlName).join(',')} FROM access_import_${id}${where} ORDER BY _row LIMIT ? OFFSET ?`, [...params, limit, offset])[0]?.values || [];
        return { table, totalCount, records: values.map(row => Object.fromEntries(table.columns.map((c, i) => [c.name, row[i]]))) };
    }

    /**
     * Пакетная вставка или обновление товаров номенклатуры в одной транзакции
     * @param {Array<Object>} records 
     * @returns {number}
     */
    /** Store a scan document separately from catalogue stock. Idempotent per document id. */
    static async saveScannerDocument(id, records) {
        if (!id || !Array.isArray(records) || !records.length) throw new Error('Пустой документ Сканкода');
        const { persisted } = await this._writeSnapshot(db => {
            this._requireAccessSqlite(db);
            db.run(`CREATE TABLE IF NOT EXISTS scan_documents (
                document_id TEXT NOT NULL, line_no INTEGER NOT NULL, scanned_at TEXT NOT NULL,
                codepst TEXT, name TEXT, gtin TEXT, ean13 TEXT, sgtin TEXT, scan_code TEXT,
                quantity REAL NOT NULL, source TEXT, payload_json TEXT NOT NULL,
                PRIMARY KEY(document_id,line_no))`);
            db.run('BEGIN IMMEDIATE');
            let stmt;
            try {
                db.run('DELETE FROM scan_documents WHERE document_id = ?', [id]);
                stmt = db.prepare('INSERT INTO scan_documents VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
                const at = new Date().toISOString();
                records.forEach((r,i) => { if (!Number.isFinite(r.QNT) || r.QNT <= 0) throw new Error('Некорректное количество'); stmt.run([id,i+1,at,String(r.CODEPST||''),String(r.NAME||''),String(r.GTIN||''),String(r.EAN13||''),String(r.SGTIN||''),String(r.SCANCODE||''),r.QNT,String(r.SCAN_SOURCE||''),JSON.stringify(r)]); });
                stmt.free(); stmt=null; db.run('COMMIT');
            } catch(e) { stmt?.free(); db.run('ROLLBACK'); throw e; }
        });
        return { count: records.length, persisted };
    }

    static async readScannerDocument(id) {
        await this.initDatabase();
        await this.writeQueue;
        const db=this.db;
        if(!this.SQL||!db)throw Error('Локальное хранилище учёта недоступно.');
        if(!db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='scan_documents'").length)return null;
        const [count,at]=db.exec('SELECT COUNT(*), MAX(scanned_at) FROM scan_documents WHERE document_id = ?', [id])[0].values[0];
        if(!count)return null;
        const rows=db.exec('SELECT name, ean13, codepst, quantity FROM scan_documents WHERE document_id = ? ORDER BY line_no LIMIT 12',[id])[0].values
            .map(([NAME,EAN13,CODEPST,QNT])=>({NAME,EAN13,CODEPST,QNT}));
        return {count,at,rows};
    }

    static async bulkInsertProducts(records) {
        if (!records || records.length === 0) return { count: 0, persisted: true };
        const { result: count, persisted } = await this._writeSnapshot(db => {

            let insertedCount = 0;

            const stmt = db.prepare(`
                INSERT INTO products (codepst, name, ean13, gtin, cntr, firm, nds, regprc, numgtd)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(codepst) DO UPDATE SET
                    name = excluded.name,
                    ean13 = COALESCE(NULLIF(excluded.ean13, ''), products.ean13),
                    gtin = COALESCE(NULLIF(excluded.gtin, ''), products.gtin),
                    cntr = COALESCE(NULLIF(excluded.cntr, ''), products.cntr),
                    firm = COALESCE(NULLIF(excluded.firm, ''), products.firm),
                    nds = excluded.nds,
                    regprc = CASE WHEN excluded.regprc > 0 THEN excluded.regprc ELSE products.regprc END,
                    updated_at = CURRENT_TIMESTAMP;
            `);

            try {
                records.forEach(r => {
                    const codepst = EncodingGuard.sanitizeCodepstProtek(r.CODEPST || r.codepst);
                    const name = EncodingGuard.sanitizeText366(r.NAME || r.name);

                    if (codepst && name && name.length >= 2) {
                        stmt.run([
                            codepst,
                            name,
                            String(r.EAN13 || r.ean13 || '').trim(),
                            String(r.GTIN || r.gtin || '').trim(),
                            EncodingGuard.sanitizeText366(r.CNTR || r.cntr || 'Россия'),
                            EncodingGuard.sanitizeText366(r.FIRM || r.firm || '-'),
                            parseInt(r.NDS ?? r.nds ?? 10, 10),
                            PharmaMath.cleanDecimal(r.REGPRC || r.regprc, 0.0),
                            String(r.NUMGTD || r.numgtd || 'б/гтд').trim()
                        ]);
                        insertedCount++;
                    }
                });
            } finally { stmt.free(); }
            return insertedCount;
        }, { allowMemory: true });
        return { count, persisted };
    }

    /**
     * Мгновенный O(1) поиск препарата по штрихкоду EAN-13
     * @param {string} ean13 
     * @returns {Object|null}
     */
    /** SELECT/WITH is enforced read-only by SQLite, not just by string matching. */
    static async executeConsoleSql(text, { confirmed = false, limit = 10000 } = {}) {
        const { sql, readOnly } = classifyConsoleSql(text);
        if (!readOnly && !confirmed) throw new Error('Требуется подтверждение изменения базы данных');
        if (!this.SQL || !this.db || typeof this.db.exec !== 'function') throw new Error('SQL-консоль требует локальный sql.js WASM');
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) throw new Error('Некорректный лимит результата');
        const db = this.db;
        if (readOnly) {
            const prior = db.exec('PRAGMA query_only')[0]?.values[0][0] || 0;
            let stmt;
            db.run('PRAGMA query_only = ON');
            try {
                stmt = db.prepare(sql);
                const columns = stmt.getColumnNames(), rows = [];
                let truncated = false;
                while (stmt.step()) { if (rows.length === limit) { truncated = true; break; } rows.push(stmt.get()); }
                return { columns, rows, truncated, changed:0, readOnly:true };
            } finally { try { stmt?.free(); } finally { db.run(`PRAGMA query_only = ${prior ? 'ON' : 'OFF'}`); } }
        }
        const { result: changed, persisted } = await this._writeSnapshot(db => {
            // Transaction protects the built-in ERP schema and Access catalog.
            this._requireAccessSqlite(db);
            const required = ['products','documents','document_items','defectura_log','access_import_catalog'];
            const before = db.exec("SELECT name, sql FROM sqlite_master WHERE type = 'table'")[0]?.values || [];
            const protectedTables = before.filter(([name]) => required.includes(name));
            const catalogBefore = this.listAccessTables(db);
            db.run('BEGIN IMMEDIATE');
            let changed;
            try {
                db.run(sql); changed = db.getRowsModified();
                const after = new Map(db.exec("SELECT name, sql FROM sqlite_master WHERE type = 'table'")[0]?.values || []);
                if (protectedTables.some(([name, definition]) => after.get(name) !== definition)) throw new Error('Нельзя удалять или изменять структуру служебных таблиц Mini-ERP');
                // Catalog is managed by the application; users may delete imported tables,
                // but direct catalog edits could break the Access explorer.
                if (JSON.stringify(this.listAccessTables(db)) !== JSON.stringify(catalogBefore)) throw new Error('Каталог Access нельзя изменять напрямую');
                for (const table of catalogBefore) {
                    const name = `access_import_${table.id}`;
                    if (!Number.isSafeInteger(table.id) || table.id < 1) throw new Error('Повреждён каталог Access');
                    if (!after.has(name)) db.run('DELETE FROM access_import_catalog WHERE id = ?', [table.id]);
                    else db.run('UPDATE access_import_catalog SET row_count = (SELECT COUNT(*) FROM ' + name + ') WHERE id = ?', [table.id]);
                }
                db.run('COMMIT');
            } catch (error) { try { db.run('ROLLBACK'); } catch (_) {} throw error; }
            return changed;
        });
        return { columns: [], rows: [], changed, persisted, readOnly: false };
    }

    static lookupByEan13(ean13) {
        const cleanEan = String(ean13 ?? '').trim();
        if (!this.db || !/^\d{13}$/.test(cleanEan) || (!GS1BarcodeValidator.validateEan13(cleanEan) || GS1BarcodeValidator.isPlaceholderBarcode(cleanEan))) return null;
        const stmt = this.db.prepare("SELECT * FROM products WHERE ean13 = ? LIMIT 2;");
        try {
            stmt.bind([cleanEan]);
            if (!stmt.step()) return null;
            const row = stmt.getAsObject();
            // Ambiguous EAN is not safe for automatic filling.
            if (stmt.step()) return null;
            return row;
        } finally { stmt.free(); }
    }

    /**
     * Мгновенный O(1) поиск препарата по артикулу
     * @param {string} codepst 
     * @returns {Object|null}
     */
    static lookupByCode(codepst) {
        if (!this.db || !codepst) return null;
        const cleanCode = EncodingGuard.sanitizeCodepstProtek(codepst);

        const stmt = this.db.prepare("SELECT * FROM products WHERE codepst = ? LIMIT 1;");
        stmt.bind([cleanCode]);

        if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return row;
        }

        stmt.free();
        return null;
    }

    /**
     * Постраничный поиск номенклатуры для таблиц интерфейса
     * @param {string} query 
     * @param {number} limit 
     * @param {number} offset 
     * @returns {{ records: Array<Object>, totalCount: number }}
     */
    static searchProductsPaginated(query = "", limit = 50, offset = 0) {
        if (!this.db) return { records: [], totalCount: 0 };

        const cleanQ = `%${String(query || '').trim()}%`;

        const countStmt = this.db.prepare(`
            SELECT COUNT(*) AS total FROM products 
            WHERE codepst LIKE ? OR name LIKE ? OR ean13 LIKE ? OR gtin LIKE ?;
        `);
        countStmt.bind([cleanQ, cleanQ, cleanQ, cleanQ]);
        countStmt.step();
        const totalCount = countStmt.getAsObject().total || 0;
        countStmt.free();

        const dataStmt = this.db.prepare(`
            SELECT * FROM products 
            WHERE codepst LIKE ? OR name LIKE ? OR ean13 LIKE ? OR gtin LIKE ?
            ORDER BY name ASC LIMIT ? OFFSET ?;
        `);
        dataStmt.bind([cleanQ, cleanQ, cleanQ, cleanQ, limit, offset]);

        const records = [];
        while (dataStmt.step()) {
            records.push(dataStmt.getAsObject());
        }
        dataStmt.free();

        return { records, totalCount };
    }

    /**
     * Запись позиций отказа в журнал дефектуры
     * @param {Array<Object>} otkazRecords 
     * @param {string} docNdoc 
     * @param {string} podrcd 
     */
    static async logDefectura(otkazRecords, docNdoc = "1", podrcd = "001") {
        if (!otkazRecords || otkazRecords.length === 0) return { count: 0, persisted: true };
        const { result: count, persisted } = await this._writeSnapshot(db => {

            let inserted = 0;
            const todayIso = new Date().toISOString().split('T')[0];

            const stmt = db.prepare(`
                INSERT INTO defectura_log (codepst, name, refused_qnt, order_price, refusal_sum, podrcd, doc_ndoc, refusal_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?);
            `);

            try {
                otkazRecords.forEach(r => {
                    const code = EncodingGuard.sanitizeCodepstProtek(r.CODEPST);
                    const name = EncodingGuard.sanitizeText366(r.NAME || `Товар ${code}`);
                    const qnt = PharmaMath.cleanDecimal(r.QNT, 1.0);
                    const price = PharmaMath.cleanDecimal(r.PRICE, 0.0);
                    const sum = PharmaMath.roundMoney(qnt * price);

                    stmt.run([code, name, qnt, price, sum, String(podrcd).trim(), String(docNdoc).trim(), todayIso]);
                    inserted++;
                });
            } finally { stmt.free(); }
            return inserted;
        }, { allowMemory: true });
        return { count, persisted };
    }

    static _openIndexedDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open("PharmaGateErpStorage", 1);
            request.onupgradeneeded = (e) => {
                const idb = e.target.result;
                if (!idb.objectStoreNames.contains("databases")) {
                    idb.createObjectStore("databases");
                }
            };
            request.onblocked = () => reject(Error("Другая вкладка блокирует открытие Mini-ERP"));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    static async _saveDatabaseToIndexedDB(buffer, expectedRevision) {
        const idb = await this._openIndexedDB();
        try {
            return await new Promise((resolve, reject) => {
                const tx = idb.transaction('databases', 'readwrite');
                const store = tx.objectStore('databases');
                const request = store.get(SNAPSHOT_KEY);
                const revision = expectedRevision + 1;
                let conflict;
                request.onsuccess = () => {
                    if ((request.result?.revision ?? 0) !== expectedRevision) {
                        conflict = Object.assign(
                            Error('Mini-ERP изменена в другой вкладке. Проверьте обновлённые данные перед повтором.'),
                            { code: 'ERP_REVISION_CONFLICT' }
                        );
                        tx.abort();
                        return;
                    }
                    store.put({ revision, buffer }, SNAPSHOT_KEY);
                };
                tx.oncomplete = () => resolve(revision);
                tx.onabort = () => reject(conflict || tx.error || Error('Снимок Mini-ERP не сохранён'));
            });
        } finally { idb.close(); }
    }

    static async _loadDatabaseFromIndexedDB() {
        const idb = await this._openIndexedDB();
        try {
            return await new Promise((resolve, reject) => {
                const tx = idb.transaction('databases', 'readonly');
                const store = tx.objectStore('databases');
                const request = store.get(SNAPSHOT_KEY);
                let snapshot;
                request.onsuccess = () => {
                    if (request.result !== undefined) snapshot = request.result;
                    else {
                        const legacy = store.get(LEGACY_KEY);
                        legacy.onsuccess = () => { snapshot = { revision: 0, buffer: legacy.result || null }; };
                    }
                };
                tx.oncomplete = () => {
                    if (!Number.isSafeInteger(snapshot?.revision) || snapshot.revision < 0 ||
                        (snapshot.buffer !== null && !(snapshot.buffer instanceof ArrayBuffer)))
                        reject(Error('Повреждён снимок Mini-ERP'));
                    else resolve(snapshot);
                };
                tx.onabort = () => reject(tx.error || Error('Не удалось прочитать Mini-ERP'));
            });
        } finally { idb.close(); }
    }
}
