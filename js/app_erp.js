import { accessFileName, accessText, makeAccessWorkbook } from "./services/access_transfer.js";
import { SQLiteWasmService, classifyConsoleSql } from "./services/sqlite_wasm_service.js";

export const erpActions = {
    async _ensureErpReady() {
        if (this._erpInitialized && SQLiteWasmService.isInitialized) return;
        try {
            await SQLiteWasmService.initDatabase();
            this._erpInitialized = true;
        } catch (err) {
            this._erpInitialized = false;
            console.warn("[SQLite ERP] Ошибка ленивой инициализации:", err);
        }
    },

    async _initErpDatabase(lazy = true) {
        document.getElementById('btnExecuteErpSql')?.addEventListener('click', () => this._executeErpSql());
        document.getElementById('btnExitErpSql')?.addEventListener('click', () => {
            this._erpSqlResult = null;
            this._refreshErpTable(document.getElementById('erpSearchInput')?.value || '');
        });
        document.getElementById('erpSqlPanel')?.addEventListener('toggle', () => { try { this.erpGrid?.redraw(); } catch (_) {} });
        document.getElementById('erpSearchInput')?.addEventListener('input', e => { this._erpSqlResult = null; this._erpAccessOffset = 0; this._refreshErpTable(e.target.value); });
        document.getElementById('erpAccessTableSelect')?.addEventListener('change', e => { this._erpSqlResult = null; this._erpAccessId = Number(e.target.value) || null; this._erpAccessOffset = 0; this._refreshErpTable(document.getElementById('erpSearchInput').value); });
        for (const [id, delta] of [['erpAccessPrev', -250], ['erpAccessNext', 250]]) {
            document.getElementById(id)?.addEventListener('click', () => { this._erpAccessOffset = Math.max(0, (this._erpAccessOffset || 0) + delta); this._refreshErpTable(document.getElementById('erpSearchInput').value); });
        }

        window.addEventListener('pharmagate-erp-change', () => {
            this._erpSqlResult = null;
            this._refreshErpTable(document.getElementById('erpSearchInput')?.value || '');
            this._showToast('Mini-ERP изменена в другой вкладке. Для актуального просмотра откройте приложение заново. При конфликте запись будет остановлена.');
        });
        document.getElementById('btnSyncDbWithInvoice')?.addEventListener('click', async () => {
            await this._ensureErpReady();
            if (!this.records || this.records.length === 0) return this._showToast("⚠️ Накладная пуста: откройте файл перед синхронизацией!");
            if(this.studio){if(this.studio.editorDemo){this._showToast('Учебный документ не импортируется в рабочую ERP');return;}if(!await this.studio.prepareTransfer(this.records,'Номенклатура ERP','Обновление карточек номенклатуры по текущей накладной. Не проведение складских остатков.'))return;}
            let saved;
            try { saved = await SQLiteWasmService.bulkInsertProducts(this.records); }
            catch (error) { return this._showToast('Mini-ERP: ' + error.message); }
            const { count, persisted } = saved;
            this._erpSqlResult = null;
            this._erpAccessId = null; this._erpAccessOffset = 0;
            this._refreshErpTable();
            this._showToast(`✅ СУБД Mini-ERP пополнена на ${count} номенклатурных позиций${persisted ? '!' : ' (только в памяти).'}`);
        });

        document.getElementById('btnExportDbExcel')?.addEventListener('click', async () => {
            await this._ensureErpReady();
            if (this._erpSqlResult) {
                try {
                    const result = this._erpSqlResult;
                    const ws = window.XLSX.utils.aoa_to_sheet([result.columns, ...result.rows.map(row => row.map(accessText))]);
                    const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, 'SQL'); await this.studio?.archiveWorkbook(wb,'MiniERP_SQL.xlsx',{type:'database',rows:result.rows.length}); window.XLSX.writeFile(wb, 'MiniERP_SQL.xlsx');
                } catch (error) { this._showToast(`❌ ${error.message}`); }
                return;
            }
            if (this._erpAccessId) {
                try {
                    const rows = []; let offset = 0; let page;
                    do { page = SQLiteWasmService.readImportedAccessTable(this._erpAccessId, { limit: 10000, offset }); rows.push(...page.records); offset += page.records.length; } while (offset < page.totalCount && page.records.length);
                    const wb = makeAccessWorkbook(window.XLSX, page.table.name, page.table.columns, rows);
                    await this.studio?.archiveWorkbook(wb,`${accessFileName(page.table.name)}.xlsx`,{type:'database',rows:rows.length});
                    window.XLSX.writeFile(wb, `${accessFileName(page.table.name)}.xlsx`);
                } catch (error) { this._showToast(`❌ ${error.message}`); }
                return;
            }
            const { records } = SQLiteWasmService.searchProductsPaginated("", 5000);
            if (!records || records.length === 0) return this._showToast("⚠️ Справочник номенклатуры пуст!");
            const ws = window.XLSX.utils.json_to_sheet(records);
            const wb = window.XLSX.utils.book_new();
            window.XLSX.utils.book_append_sheet(wb, ws, "Номенклатура");
            try { await this.studio?.archiveWorkbook(wb,"MiniERP_Номенклатура.xlsx",{type:"database",rows:records.length}); } catch(e) { this._showToast(e.message); }
            window.XLSX.writeFile(wb, "MiniERP_Номенклатура.xlsx");
            this._showToast("📄 Справочник номенклатуры экспортирован в Excel!");
        });
    },

    async _executeErpSql() {
        const input = document.getElementById('erpSqlInput');
        const status = document.getElementById('erpSqlStatus');
        const button = document.getElementById('btnExecuteErpSql');
        if (!input || this._erpSqlBusy || this.studio?.role && this.studio.role!=='pro') return;
        this._erpSqlBusy = true; if (button) button.disabled = true;
        try {
            const { sql, readOnly } = classifyConsoleSql(input.value);
            if (!readOnly && !(this.studio ? await this.studio.dialogs.confirm('SQL изменит локальную БД. Ctrl+Z редактора не отменяет SQL.\n\n'+sql,'SQL · изменение базы') : confirm('Внимание: SQL изменит локальную БД. Продолжить?'))) {
                if (status) status.textContent = 'Отменено. База не изменена.'; return;
            }
            await this._ensureErpReady();
            const result = await SQLiteWasmService.executeConsoleSql(sql, {confirmed:!readOnly});
            this.webos5?.notify(readOnly ? `SQL: получено ${result.rows.length} строк` : `SQL: изменено ${result.changed} строк`);
            this._erpSqlResult = result.readOnly ? result : null;
            this._erpAccessOffset = 0;
            this._refreshErpTable();
            if (status) status.textContent = result.readOnly ? `Получено ${result.rows.length}${result.truncated ? '+' : ''} строк${result.truncated ? ' (показаны первые 10000)' : ''}` : `SQL выполнен. Изменено строк: ${result.changed}${result.persisted ? '' : ' · снимок IndexedDB не сохранён!'}`;
        } catch (error) { if (status) status.textContent = `Ошибка: ${error.message}`; this._showToast(`❌ SQL: ${error.message}`); }
        finally { this._erpSqlBusy = false; if (button) button.disabled = false; }
    },

    _renderErpSqlResult() {
        const result = this._erpSqlResult;
        if (!result || !this.erpGrid || !this._erpGridBuilt) return;
        const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
        this.erpGrid.setColumns(result.columns.map((name,i) => ({title:escape(name),field:`c${i}`,formatter:'plaintext',width:160})));
        this._erpGridTable = 'sql';
        this.erpGrid.setData(result.rows.map(row => Object.fromEntries(row.map((v,i) => [`c${i}`, v === null ? 'NULL' : accessText(v)]))));
        const badge = document.getElementById('erpRecordsCountBadge'); if (badge) badge.textContent = `SQL · ${result.rows.length}${result.truncated ? '+' : ''} строк`;
        for (const id of ['erpAccessPrev','erpAccessNext']) { const el = document.getElementById(id); if (el) el.hidden = true; }
    },

    _initErpTableIfNeeded() {
        if (this.erpGrid || !document.getElementById('erpGridContainer')) return;
        const cols = [
            { title: "Артикул", field: "codepst", formatter: "plaintext", width: 110, hozAlign: "center" },
            { title: "Наименование препарата", field: "name", formatter: "plaintext", width: 280 },
            { title: "Штрихкод EAN-13", field: "ean13", formatter: "plaintext", width: 130, hozAlign: "center" },
            { title: "GTIN-14", field: "gtin", formatter: "plaintext", width: 140, hozAlign: "center" },
            { title: "Производитель", field: "firm", formatter: "plaintext", width: 180 },
            { title: "Страна", field: "cntr", formatter: "plaintext", width: 110, hozAlign: "center" },
            { title: "НДС %", field: "nds", formatter: "plaintext", width: 80, hozAlign: "right" },
            { title: "Реестр ЖНВЛП", field: "regprc", width: 120, hozAlign: "right", formatter: (c) => parseFloat(c.getValue() || 0).toFixed(2) }
        ];
        this._erpProductColumns = cols;
        document.getElementById('erpGridContainer').onclick=e=>{
            if(e.target.closest('[data-example-erp]'))document.querySelector('#winDb .samples51 button')?.click();
        };
        try {
            this._erpGridBuilt = false;
            this.erpGrid = new window.Tabulator("#erpGridContainer", {
                data: [],
                columns: cols,
                layout: "fitDataFill",
                height: "100%",
                placeholder: "<div class='erp-empty51'><strong>Здесь появятся товары</strong><button type='button' data-example-erp>Загрузить пример</button></div>" 
            });
            this.erpGrid.on('tableBuilt', () => { this._erpGridBuilt = true; this._refreshErpTable(document.getElementById('erpSearchInput')?.value || ''); });
        } catch (e) {
            console.warn("[ERP Grid] Init error:", e);
        }
    },

    _refreshErpTable(query = "") {
        if (!SQLiteWasmService.db) return;
        this._initErpTableIfNeeded();
        if (!this.erpGrid || !this._erpGridBuilt) return;
        if (this._erpSqlResult) { this._renderErpSqlResult(); return; }
        try {
            const tables = SQLiteWasmService.listAccessTables();
            const selector = document.getElementById('erpAccessTableSelect');
            if (!tables.some(t => t.id === this._erpAccessId)) this._erpAccessId = null;
            if (selector) {
                const option = (value, label) => { const el = document.createElement('option'); el.value = value; el.textContent = label; return el; };
                selector.replaceChildren(option('', 'Номенклатура'), ...tables.map(t => option(String(t.id), `${t.name} · ${t.sourceFile}`)));
                selector.value = this._erpAccessId ? String(this._erpAccessId) : '';
            }
            const search = document.getElementById('erpSearchInput');
            if (search) search.placeholder = this._erpAccessId ? 'Поиск по таблице Access…' : '🔍 Поиск номенклатуры...';
            const prev = document.getElementById('erpAccessPrev'), next = document.getElementById('erpAccessNext');
            const badge = document.getElementById('erpRecordsCountBadge');
            if (prev) prev.hidden = !this._erpAccessId; if (next) next.hidden = !this._erpAccessId;
            if (this._erpAccessId) {
                const offset = this._erpAccessOffset || 0;
                const { table, records, totalCount } = SQLiteWasmService.readImportedAccessTable(this._erpAccessId, { query, offset });
                if (this._erpGridTable !== table.id) {
                    this.erpGrid.setColumns(table.columns.map((c, i) => ({ title: c.name.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])), field: `c${i}`, formatter: 'plaintext', width: 180 })));
                    this._erpGridTable = table.id;
                }
                this.erpGrid.setData(records.map(r => Object.fromEntries(table.columns.map((c, i) => [`c${i}`, accessText(r[c.name])]))));
                if (badge) badge.textContent = `${totalCount} записей · ${totalCount ? offset + 1 : 0}–${Math.min(offset + records.length, totalCount)}`;
                if (prev) prev.disabled = offset === 0; if (next) next.disabled = offset + 250 >= totalCount;
            } else {
                if (this._erpGridTable != null) { this.erpGrid.setColumns(this._erpProductColumns); this._erpGridTable = null; }
                const { records, totalCount } = SQLiteWasmService.searchProductsPaginated(query, 250);
                if (badge) badge.textContent = `${totalCount} записей`;
                this.erpGrid.setData(records);
            }
        } catch (e) { console.warn('[ERP Grid] Access:', e); this._showToast(`❌ SQLite: ${e.message}`); }
    }
};
