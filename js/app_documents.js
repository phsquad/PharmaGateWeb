import { EdgeCaseGuard } from "./engine/edge_case_guard.js";
import { FormatRegistry } from "./domain/formats/format_registry.js";
import { ProfileManager } from "./domain/network_profiles.js";
import { AccessWasmDriver, AccessDatabaseError } from "./services/access_wasm_driver.js";
import { accessFileName, accessText, selectAccessFormat, makeAccessDbf, makeAccessWorkbook } from "./services/access_transfer.js";
import { UniversalImporter } from "./services/universal_importer.js";
import { WebDBFEngine, DBFFieldDescriptor } from "./engine/dbf_engine.js";
import { updHeaderFields, validateUpdHeader } from "./services/export_service.js";
import { SQLiteWasmService } from "./services/sqlite_wasm_service.js";
import { ColumnMapperModal } from "./ui/column_mapper_modal.js";

export const documentActions = {
    _getImportWorker() {
        if (!this.importWorker && typeof Worker !== 'undefined') {
            try {
                this.importWorker = new Worker('./js/workers/import_worker.js', { type: 'module' });
            } catch (error) {
                console.warn('[PharmaGate] Ошибка создания модуля Worker импорта:', error);
            }
        }
        return this.importWorker;
    },

    async _parseFileInWorker(file, requestedFormat) {
        const worker = this._getImportWorker();
        if (!worker) throw new Error('FALLBACK');

        const taskId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const buffer = await file.arrayBuffer();

        const progressToast = document.createElement('div');
        progressToast.setAttribute('role','status');
        progressToast.className = 'fixed bottom-16 right-8 z-50 bg-[#0e1422] text-white border border-blue-500/60 px-4 py-3 rounded-xl shadow-2xl text-xs font-semibold w-72 space-y-1.5';

        const header = document.createElement('div');
        header.className = 'flex justify-between items-center';
        const title = document.createElement('span');
        title.className = 'truncate pr-2';
        title.textContent = `⏳ Импорт: ${file.name}`;
        const percent = document.createElement('span');
        percent.className = 'font-mono text-blue-400';
        percent.id = `impPct_${taskId}`;
        percent.textContent = '10%';
        header.append(title, percent);

        const track = document.createElement('div');
        track.className = 'w-full h-1.5 bg-slate-800 rounded-full overflow-hidden';
        const bar = document.createElement('div');
        bar.className = 'h-full bg-blue-500 transition-all duration-150';
        bar.id = `impBar_${taskId}`;
        bar.style.width = '10%';
        track.appendChild(bar);

        const stage = document.createElement('div');
        stage.className = 'text-[10px] text-slate-400 truncate';
        stage.id = `impStage_${taskId}`;
        stage.textContent = 'Читаем файл…';
        progressToast.append(header, track, stage);
        document.body.appendChild(progressToast);

        return new Promise((resolve, reject) => {
            const cleanup = () => {
                worker.removeEventListener('message', onMessage);
                worker.removeEventListener('error', onError);
                worker.removeEventListener('messageerror', onMessageError);
                setTimeout(() => progressToast.remove(), 250);
            };

            const onMessage = event => {
                const message = event.data;
                if (!message || message.taskId !== taskId) return;

                if (message.type === 'progress') {
                    const pct = document.getElementById(`impPct_${taskId}`);
                    const progressBar = document.getElementById(`impBar_${taskId}`);
                    const stageText = document.getElementById(`impStage_${taskId}`);
                    if (pct) pct.textContent = `${message.percent}%`;
                    if (progressBar) progressBar.style.width = `${message.percent}%`;
                    if (stageText) stageText.textContent = message.stage;
                } else if (message.type === 'done') {
                    cleanup();
                    resolve(message.result);
                } else if (message.type === 'needs_mapping') {
                    cleanup();
                    resolve({ needsMapping: true, ...message.result });
                } else if (message.type === 'fallback') {
                    cleanup();
                    reject(new Error('FALLBACK'));
                } else if (message.type === 'error') {
                    cleanup();
                    reject(new Error(message.message || 'Ошибка парсинга в Worker'));
                }
            };

            const resetWorker = event => {
                console.warn('[PharmaGate] Ошибка потока Worker импорта, откат на основной поток:', event?.message || event);
                cleanup();
                worker.terminate();
                if (this.importWorker === worker) this.importWorker = null;
                reject(new Error('FALLBACK'));
            };
            const onError = resetWorker;
            const onMessageError = resetWorker;

            worker.addEventListener('message', onMessage);
            worker.addEventListener('error', onError);
            worker.addEventListener('messageerror', onMessageError);

            const naklSchema = FormatRegistry.getById('nakl').getSchema();
            const learnedSynonyms = {}; // legacy global synonyms are no longer applied across suppliers
            const brainMappings=this.resilience?.brain.data.mappings||[];
            const brainScope=this.resilience?.scope("editor",file.name);
            try {
                worker.postMessage({
                    taskId,
                    action: 'IMPORT_FILE',
                    payload: {
                        buffer,
                        fileName: file.name,
                        defaultNaklSchema: { fields: naklSchema.fields },
                        learnedSynonyms, brainMappings, brainScope, requestedFormat
                    }
                }, [buffer]);
            } catch (error) {
                console.warn('[PharmaGate] Ошибка передачи буфера Worker импорта:', error);
                cleanup();
                reject(new Error('FALLBACK'));
            }
        });
    },

    async _importFileFallback(file) {
        const naklSchema = FormatRegistry.getById('nakl').getSchema();
        const ext = (file.name || '').split('.').pop().toLowerCase();

        if (/\.dbf$/i.test(file.name || '')) {
            const buffer = await file.arrayBuffer();
            let parsed = WebDBFEngine.readDBF(buffer);
            const detectedDriver = FormatRegistry.detectByFields(parsed.fields);

            if (detectedDriver.id !== 'nakl') {
                const encoding = (parsed.languageByte === 0x00 || parsed.languageByte === undefined)
                    ? detectedDriver.defaultEncoding
                    : parsed.activeEncoding;
                if (encoding === 'cp866' && parsed.activeEncoding !== 'cp866') {
                    try { parsed = WebDBFEngine.readDBF(buffer, 'cp866'); } catch (_) {}
                }

                const schema = detectedDriver.getSchema(parsed.fields);
                return {
                    driverId: detectedDriver.id,
                    customSchemaFields: parsed.fields.map(field => ({
                        name: field.name,
                        type: field.type,
                        length: field.length,
                        decimal: field.decimal
                    })),
                    encoding,
                    records: parsed.records.map(record => detectedDriver.normalizeRecord(record, schema)),
                    metaHeader: {},
                    canonicalHeaders: schema.fields.map(field => field.name)
                };
            }

            const report = await UniversalImporter.importFile(buffer, file.name, naklSchema);
            const analysis = FormatRegistry.scoreFormat?.(parsed.fields.map(f => f.name), file.name, report.mappedRecords);

            return {
                driverId: 'nakl',
                suggestedDriverId: analysis?.driverId !== 'nakl' ? analysis?.driverId : null,
                suggestionReason: analysis?.driverId !== 'nakl' ? analysis?.reason : '',
                encoding: parsed.activeEncoding,
                records: report.mappedRecords,
                metaHeader: report.metaHeader || {},
                canonicalHeaders: report.canonicalHeaders
            };
        }

        const report = await UniversalImporter.importFile(file, file.name, naklSchema);
        const allowed=naklSchema.fields.map(f=>f.name);
        const known=this.resilience?.brain.suggest(report.rawHeaders,this.resilience.scope('editor',file.name),allowed);
        if(known||(['xlsx','xls','csv','tsv','txt'].includes(ext)&&!report.mappedRecords.some(r=>String(r.NAME??'').trim())))return {needsMapping:true,rawHeaders:report.rawHeaders,rawRecords:report.rawRecords,metaHeader:report.metaHeader};
        const analysis = FormatRegistry.scoreFormat?.(report.rawHeaders || [], file.name, report.mappedRecords);

        return {
            driverId: 'nakl',
            suggestedDriverId: analysis?.driverId !== 'nakl' ? analysis?.driverId : null,
            suggestionReason: analysis?.driverId !== 'nakl' ? analysis?.reason : '',
            encoding: ext === 'xml' ? 'cp866' : (ext === 'accdb' || ext === 'mdb' ? 'cp1251' : 'cp866'),
            records: report.mappedRecords,
            metaHeader: report.metaHeader || {},
            warnings: report.warnings,
            canonicalHeaders: report.canonicalHeaders
        };
    },

    async loadFile(file, options = {}) {
        try { EdgeCaseGuard.file(file); } catch(e) { this._showToast(e.message==='Пустой файл'?'В файле нет данных. Выберите другой файл.':e.message); return; }
        if(this.studio && !options.direct) { try { return await this.studio.routeFile(file,{preferred:{nakl:"edi",price:"price",otkaz:"otkaz"}[this.driver?.id||"nakl"]}); } catch(e) { this._showToast('Импорт: '+e.message); return; } }
        if (this._accessBusy) { this._showToast('Операция Access ещё выполняется.'); return; }
        if (AccessWasmDriver.isAccessFile(file?.name)) {
            try { await this._openAccessExplorer(file); }
            catch (e) { console.error(e); this._showToast(`❌ Access: ${e.message}`); }
            return;
        }
        this._closeAccessExplorer();
        try {
            let result;
            try {
                result = await this._parseFileInWorker(file, options.requestedFormat);
            } catch (workerError) {
                if (workerError.message !== 'FALLBACK') throw workerError;
                result = await this._importFileFallback(file);
            }

            if (result.needsMapping) {
                const naklSchema = FormatRegistry.getById('nakl').getSchema();
                const mapped = await ColumnMapperModal.open({
                    rawHeaders: result.rawHeaders,
                    rawRecords: result.rawRecords,
                    schema: naklSchema,
                    fileName: file.name, brain: this.resilience?.brain, scope: this.resilience?.scope("editor",file.name)
                });
                if (!mapped) {
                    this._showToast('Импорт отменён пользователем.');
                    return;
                }
                result = {
                    driverId: 'nakl',
                    encoding: 'cp866',
                    records: mapped,
                    metaHeader: result.metaHeader || {},
                    canonicalHeaders: naklSchema.fields.map(field => field.name)
                };
            }

            if (!result.records?.length) throw Error("Таблица не содержит строк");
            const guardReport=EdgeCaseGuard.audit(result.records,{schema:FormatRegistry.getById(result.driverId).getSchema(result.customSchemaFields||null)});
            this.resilience?.report(guardReport,"Импорт "+file.name);
            if(guardReport.count) this._showToast(`Защитная проверка: ${guardReport.count} замечаний. Подробности в Память и Сессии.`);
            await this.studio?.beforeEditorReplace();
            this.history.clear();
            this._updateUndoCounter?.();

            const targetDriver = FormatRegistry.getById(result.driverId);
            const customSchema = result.customSchemaFields
                ? targetDriver.getSchema(result.customSchemaFields)
                : null;

            this.records = result.records || [];
            this._isDirtySinceSnapshot = true;
            this.metaHeader = result.metaHeader || {};
            this.activeFileName = file.name;
            this.setFormatDriver(targetDriver, customSchema);
            this.activeEncoding = result.encoding || targetDriver.defaultEncoding;

            if (targetDriver.id === 'nakl') {
                const detected = ProfileManager.detectBestProfile(
                    result.canonicalHeaders || [],
                    this.records,
                    this.metaHeader
                );
                if (detected) {
                    this.activeProfileKey = detected;
                    const sel = document.getElementById('profileSelect');
                    if (sel) sel.value = detected;
                }
            }

            if(options.requestedFormat && options.requestedFormat!==this.driver.id) this.switchFormatMode(options.requestedFormat);
            this._revalidateDocument(true);
            if(options.archivedId && this.studio) await this.studio.vfs.metadata(options.archivedId,{rows:this.records.length,type:this.driver.id,route:this.driver.id==='nakl'?'edi':this.driver.id,network:this.activeProfileKey,status:this.issues.length?'issues':this.driver.enableFlk?'valid':'not-applicable',validationScope:'imported-document'});

            // Обработка подсказки полуавтомата
            if (!options.requestedFormat && result.suggestedDriverId && result.suggestedDriverId !== targetDriver.id) {
                this._showFormatHint(result.suggestedDriverId, result.suggestionReason || '');
            } else {
                this._hideFormatHint();
            }

            const badge = document.getElementById('winEditorFileBadge');
            if (badge) {
                badge.innerText = targetDriver.id === 'nakl'
                    ? file.name
                    : `${file.name} · (${this.activeEncoding.toUpperCase()})`;
            }

            if (result.warnings?.length) {
                this.resilience?.report({
                    count: result.warnings.length,
                    issues: result.warnings.map(message => ({ field: 'УПД', message }))
                }, 'Импорт ' + file.name);
                this._showToast(result.warnings[0]);
            } else this._showToast(`✅ '${file.name}' загружен (${this.records.length} строк).`);
        } catch (e) {
            console.error(e);
            this._showToast(`❌ Ошибка чтения файла: ${e.message}`);
        }
    },

    _runAccessWorker(action, buffer, tableName = null) {
        return new Promise((resolve, reject) => {
            let worker;
            try { worker = new Worker(new URL('./workers/access_worker.js', import.meta.url), { type: 'module' }); }
            catch (error) { reject(new Error('Браузер не поддерживает локальные ES-модули Worker.', { cause: error })); return; }
            let finished = false;
            const finish = (error, value) => {
                if (finished) return;
                finished = true; clearTimeout(timer); worker.terminate();
                if (error) reject(error); else resolve(value);
            };
            const timer = setTimeout(() => finish(new Error('Превышено время чтения Access (120 с). Возможно, база слишком велика или повреждена.')), 120000);
            worker.onmessage = ({ data }) => data?.ok ? finish(null, data.value) : finish(new AccessDatabaseError(data?.code || 'READ', data?.message || 'Ошибка чтения Access'));
            worker.onerror = () => finish(new Error('Не удалось запустить локальный Access Worker. Проверьте установку модуля.'));
            worker.onmessageerror = () => finish(new Error('Ошибка передачи результата Access.'));
            // Do not transfer the session buffer: all four actions need the original bytes.
            try { worker.postMessage({ action, buffer, tableName }); }
            catch (error) { finish(error); }
        });
    },

    _closeAccessExplorer() {
        const modal = document.getElementById('accessExplorerModal');
        if (modal?.open) modal.close();
        this._accessSession = null;
        document.getElementById('accessExplorerTables')?.replaceChildren();
    },

    async _openAccessExplorer(file) {
        if (this._accessBusy) return;
        this._closeAccessExplorer();
        const modal = document.getElementById('accessExplorerModal');
        const list = document.getElementById('accessExplorerTables');
        const status = document.getElementById('accessExplorerStatus');
        const close = document.getElementById('accessExplorerClose');
        if (!modal || !list || !status || !close) throw new Error('Не установлена разметка Access Explorer.');
        this._accessBusy = true; close.disabled = true;
        document.getElementById('accessExplorerFile').textContent = file.name;
        status.textContent = 'Чтение каталога и подсчёт записей…';
        close.onclick = () => { if (!this._accessBusy) this._closeAccessExplorer(); };
        modal.oncancel = event => { event.preventDefault(); if (!this._accessBusy) this._closeAccessExplorer(); };
        try {
            modal.showModal();
            const buffer = await file.arrayBuffer();
            const info = await this._runAccessWorker('inspect', buffer);
            this._accessSession = { buffer, fileName: file.name, info };
            status.textContent = `${info.format} · ${info.tables.length} локальных таблиц${info.linkedTables?.length ? ` · ${info.linkedTables.length} связанных таблиц пропущено (данные вне файла)` : ''}`;
            if (!info.tables.length) status.textContent += ' · Пользовательских таблиц нет.';
            for (const table of info.tables) {
                const card = document.createElement('article'); card.className = 'access-explorer-table';
                const title = document.createElement('h3'); title.textContent = table.name;
                const count = document.createElement('p'); count.textContent = table.rowCount == null ? 'Число строк неизвестно' : `${table.rowCount.toLocaleString('ru-RU')} строк · ${table.columns.length} полей`;
                const details = document.createElement('details');
                const summary = document.createElement('summary'); summary.textContent = 'Схема колонок';
                const schema = document.createElement('div'); schema.className = 'access-explorer-schema';
                schema.textContent = table.columns.map(c => `${c.name} — ${c.type}${c.size ? ` (${c.size})` : ''}`).join('\n');
                details.append(summary, schema); card.append(title, count, details);
                if (table.error) { const error = document.createElement('p'); error.textContent = table.error; card.append(error); }
                const actions = document.createElement('div'); actions.className = 'access-explorer-actions';
                for (const [action, label] of [['lite','Открыть в Базах и Формах'], ['edi','Открыть в EDI-редакторе'], ['sqlite','Загрузить в SQLite Mini-ERP'], ['dbf','Экспорт в DBF'], ['xlsx','Экспорт в XLSX']]) {
                    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
                    if(action==='sqlite'||action==='dbf')button.dataset.uiMin='pro';
                    button.disabled = Boolean(table.error || !table.columns.length); button.dataset.unavailable = button.disabled ? '1' : '0';
                    button.onclick = () => this._accessTableAction(table, action); actions.append(button);
                }
                card.append(actions); list.append(card);
            }
        } catch (error) { status.textContent = error.message; throw error; }
        finally { this._accessBusy = false; close.disabled = false; }
    },

    async _accessTableAction(table, action) {
        const session = this._accessSession;
        if (!session || this._accessBusy || table.error || !session.info.tables.includes(table)) return;
        const modal = document.getElementById('accessExplorerModal');
        const status = document.getElementById('accessExplorerStatus');
        const buttons = Array.from(modal.querySelectorAll('button'));
        this._accessBusy = true; buttons.forEach(b => b.disabled = true);
        status.textContent = `Чтение таблицы «${table.name}»…`;
        let completed = false;
        try {
            const records = await this._runAccessWorker('read', session.buffer, table.name);
            if (records.length !== table.rowCount) throw new Error('Число записей не совпало с результатом инспекции. Импорт остановлен.');
            const stem = `${accessFileName(session.fileName.replace(/\.(mdb|accdb)$/i, ''))}_${accessFileName(table.name)}`;
            if (action === 'lite') {
                const workspace = this.accessLite;
                if (!workspace) throw Error('Базы и Формы ещё загружаются.');
                await workspace.importAccessTable(session.fileName, table, records);
                this.openApp('winDb');
                completed = true;
            } else if (action === 'edi') {
                const driver = selectAccessFormat(table, records, session.fileName);
                const schema = driver.getSchema();
                // A native dialog is in the top layer; hide it before displaying the existing mapper.
                modal.close();
                const mapped = await ColumnMapperModal.open({ rawHeaders: table.columns.map(c => c.name), rawRecords: records.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array || typeof v === 'bigint' ? accessText(v) : v]))), schema, fileName: `${session.fileName} / ${table.name}`, preserveMissing: true });
                if (!mapped) { status.textContent = 'Импорт отменён. Исходный документ не изменён.'; return; }
                await this.studio?.beforeEditorReplace();
                this.history.clear(); this._updateUndoCounter?.();
                this.records = mapped.map(r => driver.normalizeRecord(r, schema)); this.metaHeader = {};
                this._isDirtySinceSnapshot = true; this.activeFileName = `${stem}.dbf`;
                if (driver.id === 'nakl') {
                    const detected = ProfileManager.detectBestProfile(schema.fields.map(f => f.name), this.records, this.metaHeader);
                    if (detected) { this.activeProfileKey = detected; const select = document.getElementById('profileSelect'); if (select) select.value = detected; }
                }
                this.setFormatDriver(driver, schema); this.activeEncoding = 'cp1251';
                this._hideFormatHint();
                const badge = document.getElementById('winEditorFileBadge'); if (badge) badge.textContent = `${session.fileName} / ${table.name}`;
                this.openApp('winEditor'); this._revalidateDocument(true);
                this._showToast(`✅ Access → EDI: ${mapped.length} строк (${driver.title}).`); completed = true;
            } else if (action === 'sqlite') {
                const result = await SQLiteWasmService.importAccessTable(session.fileName, table, records);
                this._erpSqlResult = null; this._erpAccessId = result.id; this._erpAccessOffset = 0;
                const search = document.getElementById('erpSearchInput'); if (search) search.value = '';
                this.accessLite?.showLegacy();
                this.openApp('winDb');
                this._showToast(`✅ SQLite: ${result.rowCount} строк.${result.persisted ? '' : ' ⚠️ Снимок IndexedDB не сохранён.'}`); completed = true;
            } else if (action === 'dbf') {
                const { buffer, aliases } = makeAccessDbf(table.columns, records);
                await this.studio?.archiveExport(`${stem}.dbf`,new Blob([buffer],{type:'application/x-dbf'}),{type:'database',rows:records.length});
                WebDBFEngine.downloadAsFile(buffer, `${stem}.dbf`);
                const renamed = aliases.filter(a => a.source !== a.dbf);
                status.textContent = `DBF CP1251: ${records.length} строк. ${renamed.length ? 'Имена полей: ' + renamed.map(a => `${a.source} → ${a.dbf}`).join('; ') + '. ' : ''}NULL и пустые текстовые значения неразличимы в DBF.`;
            } else if (action === 'xlsx') {
                const workbook = makeAccessWorkbook(window.XLSX, table.name, table.columns, records);
                await this.studio?.archiveWorkbook(workbook,`${stem}.xlsx`,{type:'database',rows:records.length});
                window.XLSX.writeFile(workbook, `${stem}.xlsx`); status.textContent = `XLSX: ${records.length} строк.`;
            } else throw new Error('Неизвестное действие Access');
        } catch (error) { console.error(error); status.textContent = error.message; this._showToast(`❌ Access: ${error.message}`); }
        finally {
            this._accessBusy = false;
            if (completed) this._closeAccessExplorer();
            else {
                buttons.forEach(b => b.disabled = b.dataset.unavailable === '1');
                if (!modal.open && this._accessSession === session) modal.showModal();
            }
        }
    },

    _runDocumentWorker(action, payload, timeoutMs) {
        return new Promise((resolve, reject) => {
            let worker;
            try {
                worker = new Worker(new URL('./workers/import_worker.js', import.meta.url), { type: 'module' });
            } catch {
                reject(new Error('FALLBACK'));
                return;
            }
            const taskId = 'document';
            const finish = (error, value) => {
                clearTimeout(timer);
                worker.removeEventListener('message', onMessage);
                worker.removeEventListener('error', onError);
                worker.removeEventListener('messageerror', onError);
                worker.terminate();
                if (error) reject(error);
                else resolve(value);
            };
            const onMessage = ({ data }) => {
                if (data?.taskId !== taskId) return;
                if (data.type === 'done') finish(null, data.result);
                if (data.type === 'error') finish(new Error(data.message));
            };
            const onError = () => finish(new Error('Ошибка обмена данными с фоновым обработчиком'));
            const timer = setTimeout(() => {
                finish(Object.assign(new Error('Истекло время фоновой обработки. Попробуйте меньший документ.'), { code: 'WORKER_TIMEOUT' }));
            }, timeoutMs);
            worker.addEventListener('message', onMessage);
            worker.addEventListener('error', onError);
            worker.addEventListener('messageerror', onError);
            try { worker.postMessage({ taskId, action, payload }); }
            catch (error) { finish(error); }
        });
    },

    async _exportDbfInWorker(fieldsMeta, records, encoding, languageByte = null, timeoutMs = 45000) {
        const { buffer } = await this._runDocumentWorker(
            'EXPORT_DBF', { fieldsMeta, records, encoding, languageByte }, timeoutMs
        );
        return buffer;
    },

    async editUpdHeader(message = 'Введите реквизиты юридических лиц. Укажите адреса, договор и подписанта, если они есть в документе.') {
        if(this.driver.id!=='nakl'||this.studio?.editorDemo||!this.records.length)
            throw Error('Откройте рабочую накладную.');
        const editorId=this.studio.editorId;
        const header=this.metaHeader;
        const input=await this.studio.dialogs.ask({
            title:'Реквизиты для УПД',message,fields:updHeaderFields(header, this.records[0]),submit:'Сохранить реквизиты'
        });
        if(!input)return null;
        if(editorId!==this.studio.editorId||header!==this.metaHeader)
            throw Error('Документ изменился. Откройте реквизиты повторно.');
        const updated=validateUpdHeader({...header,...input}, this.records[0]);
        this.metaHeader=updated;
        this._isDirtySinceSnapshot=true;
        this.resilience?.vault.mark();
        await this.studio.flushEditor({force:true});
        if(editorId!==this.studio.editorId||updated!==this.metaHeader)
            throw Error('Документ изменился. Откройте экспорт УПД повторно.');
        return updated;
    },

    async saveDocumentFile() {
        const prof = ProfileManager.getProfile(this.activeProfileKey);
        const hasNetworkExportSchema = Boolean(prof.dbfFields);
        const encoding = hasNetworkExportSchema
            ? prof.targetEncoding
            : this.crossPlatform?.activeEncoding || this.driver.defaultEncoding || prof.targetEncoding || 'cp866';
        const sourceFileName = this.activeFileName || this.driver.defaultFileName;
        const defaultFileName = /\.dbf$/i.test(sourceFileName)
            ? sourceFileName
            : `${sourceFileName.replace(/\.[^.]*$/, '')}.dbf`;
        const fileName = ProfileManager.getOutputFileName(this.activeProfileKey, defaultFileName, this.records);

        const normalizedRecords = ProfileManager.serializeRecords(
            this.activeProfileKey,
            this.driver.serializeForDbf(this.records, this.schema)
        );
        const fieldsMeta = ProfileManager.getDbfFields(this.activeProfileKey, this.schema);
        const languageByte = hasNetworkExportSchema ? prof.langByte : null;
        const preflight=EdgeCaseGuard.dbf(fieldsMeta,normalizedRecords,{encode:encoding.includes('866')?s=>WebDBFEngine.encodeCP866(s):s=>WebDBFEngine.encodeCP1251(s),decode:encoding.includes('866')?b=>WebDBFEngine.decodeCP866(b):b=>new TextDecoder('windows-1251').decode(b)});
        const issues=[...preflight.errors,...preflight.warnings];
        if(issues.length)this.resilience?.report({count:issues.length,issues},'Экспорт DBF');
        if(preflight.errors.length){this._showToast('DBF заблокирован: '+preflight.errors[0].message);return;}
        if(preflight.warnings.length&&!await this.studio.dialogs.confirm(`${preflight.warnings.length} или более замечаний (длина, кодировка или реквизиты). Проверьте отчёт в Память и Сессии. Исходный документ не меняется. Продолжить?`,'Предупреждение DBF'))return;

        if (normalizedRecords.length > 3000) {
            this._showToast(`⏳ Сборка DBF (${normalizedRecords.length} строк) в фоне...`);
        }

        let buf;
        try {
            buf = await this._exportDbfInWorker(fieldsMeta, normalizedRecords, encoding, languageByte);
        } catch (error) {
            if (error.message !== 'FALLBACK') return this._showToast('Экспорт DBF: ' + error.message);
            try {
                const fields = fieldsMeta.map(f => new DBFFieldDescriptor(f.name, f.type, f.length, f.decimal));
                buf = WebDBFEngine.writeDBF(fields, normalizedRecords, encoding, languageByte);
            } catch (fallbackError) { return this._showToast('Экспорт DBF: ' + fallbackError.message); }
        }
        const blob = new Blob([buf], { type: 'application/x-dbf' });
        try { await this.studio?.archiveExport(fileName,blob,{type:this.driver.id,rows:normalizedRecords.length,route:this.driver.id==='nakl'?'edi':this.driver.id,status:this.studioBus.getState().editor.audit}); } catch(e) { this._showToast('Архив не записан; сохраните файл вручную: '+e.message); }

        if (this.crossPlatform) {
            const saved = await this.crossPlatform.saveNativeFileDialog(fileName, blob);
            if (!saved) return;
        } else {
            WebDBFEngine.downloadAsFile(buf, fileName);
        }
        this._isDirtySinceSnapshot = false;
        this._showToast(`💾 Файл DBF '${fileName}' сохранен (${encoding.toUpperCase()})!`);
    },

    downloadDbf() {
        this.saveDocumentFile();
    }
};
