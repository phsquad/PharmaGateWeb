import {exportPreferences,portablePreferences} from './smart_habits_engine.js';
/** Session Vault — versioned portable gzip, per-tab durable checkpoints. No network. */
import { DocumentSchema, FieldRule } from '../domain/models.js';
import { NETWORK_PROFILES } from '../domain/network_profiles.js';
import { SYSTEM_FOLDERS, validName } from './vfs_manager.js';
import { EdgeCaseGuard } from '../engine/edge_case_guard.js';
const MAX=256*1024*1024, MAX_ROWS=100000;
const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
const $=id=>document.getElementById(id);
const forbidden=new Set(['__proto__','prototype','constructor']);
const TAG='$pgVaultType';
const plain = v => v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const schemaObject = v => plain(v) || v instanceof DocumentSchema;
const fieldObject = v => plain(v) || v instanceof FieldRule;
const rows=v=>Array.isArray(v)&&v.length<=MAX_ROWS&&v.every(plain);
// Lossless JSON for broken/imported cells and sparse history patches. These are data, not executable values.
function cleanJSON(value){return JSON.stringify(value,function(key,val){
    if(forbidden.has(key))throw Error('Недопустимый ключ');
    const original=this[key];
    if(original instanceof Date)return {[TAG]:'date',value:Number.isFinite(original.getTime())?original.toISOString():null};
    if(typeof val==='undefined')return {[TAG]:'undefined'};
    if(typeof val==='number'&&!Number.isFinite(val))return {[TAG]:'number',value:String(val)};
    if(typeof val==='bigint')return {[TAG]:'bigint',value:String(val)};
    if(plain(val)&&Object.hasOwn(val,TAG))throw Error('Зарезервированный ключ снимка');
    return val;
});}
function jsonParse(text){const root=JSON.parse(text,(k,v)=>{if(forbidden.has(k))throw Error('Запрещённое поле в архиве');return v;});
    const restore=(v,depth=0)=>{if(depth>120)throw Error('Слишком глубокая структура снимка');if(!v||typeof v!=='object')return v;
        if(Object.hasOwn(v,TAG)){const type=v[TAG];if(type==='undefined'&&Object.keys(v).length===1)return undefined;if(Object.keys(v).length!==2)throw Error('Некорректный тип снимка');if(type==='number'&&['NaN','Infinity','-Infinity'].includes(v.value))return Number(v.value);if(type==='date'&&(v.value===null||typeof v.value==='string'))return new Date(v.value===null?NaN:v.value);if(type==='bigint'&&typeof v.value==='string'&&/^-?\d{1,1000}$/.test(v.value))return BigInt(v.value);throw Error('Некорректный тип снимка');}
        for(const k of Object.keys(v))v[k]=restore(v[k],depth+1);return v;};return restore(root);}
const windows=new Set(['winEditor','winScanner','winSchema','winDb','winReconcile','winKb','winWizard','winInspector','winSettings','winGuide','winFiles']);
export function validateShift(p){
    if(p?.magic!=='PharmaGateSession'||p.version!==1||!Number.isFinite(new Date(p.at).getTime())||typeof p.at!=='number'||!plain(p.editor)||!plain(p.scanner))throw Error('Неизвестный формат .pgsession');
    const e=p.editor,s=p.scanner;
    if(!['nakl','price','otkaz'].includes(e.format)||typeof e.name!=='string'||e.name.length>512||!['cp866','cp1251','windows-1251'].includes(e.encoding)||!rows(e.records)||!schemaObject(e.schema)||!Array.isArray(e.schema.fields)||!e.schema.fields.length||e.schema.fields.length>1024||!plain(e.metaHeader)||!rows(p.order))throw Error('Некорректный документ в снимке');
    if (e.schema.name !== undefined && typeof e.schema.name !== 'string' ||
        e.schema.title !== undefined && typeof e.schema.title !== 'string' ||
        e.schema.headerFields !== undefined && (!Array.isArray(e.schema.headerFields) ||
            e.schema.headerFields.length > 1024 || e.schema.headerFields.some(field => typeof field !== 'string')))
        throw Error('Некорректная шапка схемы');
    if(e.schema.fields.some(f=>!fieldObject(f)||typeof f.name!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(f.name)||!['C','N','F','D','L'].includes(f.type)||!Number.isInteger(f.length)||f.length<1||f.length>65535||!Number.isInteger(f.decimal??0)||f.decimal<0||f.decimal>100||f.synonyms!=null&&(!Array.isArray(f.synonyms)||f.synonyms.some(alias=>typeof alias!=='string')))||new Set(e.schema.fields.map(f=>f.name.toUpperCase())).size!==e.schema.fields.length)throw Error('Некорректные поля схемы');
    if(!rows(s.lines)||!s.lines.every(l=>plain(l.scan)&&plain(l.product)&&typeof l.source==='string'&&Number.isFinite(l.quantity)&&l.quantity>0)||typeof s.batch!=='string'||s.batch.length>150||s.last!=null&&(!plain(s.last)||(s.last.product!==undefined&&!plain(s.last.product))||(s.last.scan!==undefined&&!plain(s.last.scan))))throw Error('Некорректный скан-лист');
    if(typeof p.profile!=='string'||!Object.hasOwn(NETWORK_PROFILES,p.profile)||typeof p.notes!=='string'||p.notes.length>1000000||!Array.isArray(p.windows)||p.windows.some(w=>!windows.has(w))||p.active!=null&&!windows.has(p.active)||p.reconciliationRows!=null&&!rows(p.reconciliationRows))throw Error('Некорректная среда смены');
    if(p.history){const types=new Set(['ROW_PATCH','ROWS_ADD','ROWS_DELETE','BATCH_DIFF','REPLACE_ALL']);const ix=x=>Number.isSafeInteger(x)&&x>=0&&x<=MAX_ROWS;const valid=t=>plain(t)&&types.has(t.type)&&({ROW_PATCH:()=>ix(t.index)&&plain(t.before)&&plain(t.after),ROWS_ADD:()=>ix(t.index)&&rows(t.rows),ROWS_DELETE:()=>Array.isArray(t.items)&&t.items.length<=MAX_ROWS&&t.items.every(x=>ix(x.index)&&plain(x.row)),BATCH_DIFF:()=>Array.isArray(t.diffs)&&t.diffs.length<=MAX_ROWS&&t.diffs.every(x=>ix(x.index)&&plain(x.oldFields)&&plain(x.newFields)),REPLACE_ALL:()=>rows(t.before)&&rows(t.after)})[t.type]();if(!['undo','redo'].every(k=>Array.isArray(p.history[k])&&p.history[k].length<=50&&p.history[k].every(valid)))throw Error('Некорректная история');}
    if(p.preferences!==undefined)portablePreferences(p.preferences);
    return p;
}
async function boundedStream(stream,max=MAX){const reader=stream.getReader(),chunks=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw Error('Архив превышает лимит распаковки 256 МиБ');}chunks.push(value);}return new Blob(chunks);}finally{reader.releaseLock();}}
export async function encodeShift(p){validateShift(p);const text=cleanJSON(p),blob=new Blob([text]);if(blob.size>MAX)throw Error('Смена превышает лимит 256 МиБ');if(typeof CompressionStream!=='function')throw Error('Для экспорта Gzip нужен современный браузер');return boundedStream(blob.stream().pipeThrough(new CompressionStream('gzip')));}
export async function decodeShift(blob){if(!(blob instanceof Blob)||blob.size<2||blob.size>MAX)throw Error('Недопустимый размер файла смены');const sig=new Uint8Array(await blob.slice(0,2).arrayBuffer());if(sig[0]!==31||sig[1]!==139)throw Error('Ожидается Gzip .pgsession');if(typeof DecompressionStream!=='function')throw Error('Браузер не поддерживает распаковку Gzip');const body=await boundedStream(blob.stream().pipeThrough(new DecompressionStream('gzip')));return validateShift(jsonParse(await body.text()));}
function b64(bytes){let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);}
function unb64(s){if(typeof s!=='string'||s.length>MAX*2||s.length%4!==0||/[^A-Za-z0-9+/=]/.test(s))throw Error('Некорректное бинарное содержимое');return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
export async function packVFS(vfs){const entries=await vfs.exportTree();let total=0;const out=[];for(const {body,...node} of entries){if(node.kind==='file'){if(!(body instanceof Blob))throw Error('Отсутствует содержимое '+node.name);total+=body.size;if(total>160*1024*1024)throw Error('VFS больше 160 МиБ; выгрузите крупные файлы отдельно');out.push({...node,data:b64(new Uint8Array(await body.arrayBuffer())),mime:body.type});}else out.push(node);}return out;}
function validateArchiveData(value, ancestors = new Set(), depth = 0) {
    if (depth > 120) throw Error('Слишком глубокая структура снимка');
    if (value === null || ['string', 'number', 'boolean', 'bigint', 'undefined'].includes(typeof value) ||
        value instanceof Date) return;
    if ((!Array.isArray(value) && !schemaObject(value) && !fieldObject(value)) || ancestors.has(value)) throw Error('Некорректная структура снимка');
    ancestors.add(value);
    for (const [key, child] of Object.entries(value)) {
        if (forbidden.has(key) || key === TAG) throw Error('Недопустимый ключ снимка');
        validateArchiveData(child, ancestors, depth + 1);
    }
    ancestors.delete(value);
}

export function unpackVFS(entries) {
    if (!Array.isArray(entries) || entries.length > 20000) throw Error('Некорректное дерево VFS');
    const fixed = new Set(SYSTEM_FOLDERS.map(folder => folder.id));
    const nodes = new Map();
    const available = new Set(fixed);
    let total = 0;
    for (const n of entries) {
        if (!plain(n) || typeof n.id !== 'string' || !n.id || n.id.length > 200 || nodes.has(n.id) ||
            fixed.has(n.id) || !['folder', 'file'].includes(n.kind) || typeof n.parent !== 'string' ||
            (n.meta !== undefined && !plain(n.meta))) throw Error('Некорректный объект VFS');
        validName(n.name);
        nodes.set(n.id, n);
        if (n.kind === 'file') {
            if (!Number.isSafeInteger(n.size) || n.size < 0 ||
                typeof n.data !== 'string' || n.data.length !== 4 * Math.ceil(n.size / 3))
                throw Error('Неверный размер файлов VFS');
            total += n.size;
            if (total > 160 * 1024 * 1024) throw Error('VFS больше 160 МиБ');
        }
    }
    for (const entry of entries) {
        let id = entry.parent;
        const path = new Set([entry.id]);
        while (!available.has(id)) {
            const parent = nodes.get(id);
            if (path.has(id) || parent?.kind !== 'folder') throw Error('Цикл или отсутствующая папка VFS');
            path.add(id);
            id = parent.parent;
        }
        for (const visited of path) if (nodes.get(visited)?.kind === 'folder') available.add(visited);
    }
    return entries.map(({ data, mime, ...node }) => {
        if (node.kind === 'folder') return node;
        const bytes = unb64(data);
        if (bytes.length !== node.size) throw Error('Неверный размер файлов VFS');
        return { ...node, body: new Blob([bytes], { type: typeof mime === 'string' ? mime : '' }) };
    });
}

function restoreSchema({ name, title, headerFields, fields }, format) {
    return new DocumentSchema(name ?? format, title ?? format, headerFields ?? [], fields.map(f =>
        new FieldRule(f.name, f.type, f.length, f.decimal, f.required, f.userName, f.defaultValue, f.synonyms || [])));
}

const studioStateKeys = [
    'editorId', 'editorDemo', 'editorTouched', 'editorSavedRevision', 'editorSavedAudit', 'editorSignature',
    'scannerArchivePrefix', 'scannerSavedRevision', 'scannerSignature', 'lastArchivedBatch'
];
const notesKey = 'pharmagate_sticky_notes';

export class CheckpointStore {
    constructor({indexedDB=globalThis.indexedDB,name='pharmagate-session-vault-v1'}={}){this.idb=indexedDB;this.name=name;this.promise=null;}
    db(){if(!this.promise)this.promise=new Promise((resolve,reject)=>{if(!this.idb)return reject(Error('IndexedDB недоступна'));const req=this.idb.open(this.name,1);req.onupgradeneeded=()=>req.result.createObjectStore('shifts',{keyPath:'id'});req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();this.promise=null;};resolve(db);};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('IndexedDB заблокирована'));}).catch(e=>{this.promise=null;throw e;});return this.promise;}
    async run(mode,fn){const db=await this.db();return new Promise((resolve,reject)=>{const tx=db.transaction('shifts',mode);let r;try{r=fn(tx.objectStore('shifts'));}catch(e){tx.abort();reject(e);return;}tx.oncomplete=()=>resolve(r?.result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Не удалось записать контрольную точку'));});}
    put(record, consumedId){
        return this.run('readwrite',store=>{
            const write=store.put(record);
            if(consumedId&&consumedId!==record.id)store.delete(consumedId);
            return write;
        });
    } list(){return this.run('readonly',s=>s.getAll());} remove(id){return this.run('readwrite',s=>s.delete(id));}
}
export class SessionVault {
    constructor(app,{store=new CheckpointStore(),onStatus=()=>{}}={}){this.app=app;this.store=store;this.id=uid();this.onStatus=onStatus;this.queue=Promise.resolve();this.dirty=false;this.revision=0;this.savedRevision=-1;this.ready=false;this.restoring=false;this.recovery=null;this.peers=new Map();this.vfsRevision=0;}
    _captureState() {
        const a = this.app, sc = a.scanner;
        const active = document.querySelector?.('.os-window.active-window:not(.minimized)')?.id;
        return structuredClone({
            magic: 'PharmaGateSession', version: 1, at: Date.now(), profile: a.activeProfileKey,
            editor: { format: a.driver?.id, name: a.activeFileName, encoding: a.activeEncoding,
                schema: a.schema, records: a.records, metaHeader: a.metaHeader || {}, demo: Boolean(a.studio.editorDemo) },
            scanner: { lines: sc.lines, batch: sc.batchId, last: sc.last ?? null },
            order: a.orderRecords || [], reconciliationRows: a.scannerReconciliationRows ?? null,
            notes: $('gadgetStickyNotesText')?.value || '',
            windows: [...document.querySelectorAll('.os-window:not(.minimized)')].map(w => w.id).filter(w => windows.has(w)),
            active: windows.has(active) ? active : null,
            history: { undo: a.history.undoStack.slice(-50), redo: a.history.redoStack.slice(-50) }
        });
    }
    capture(){return validateShift(this._captureState());}
    mark(){if(this.restoring)return;this.revision++;this.dirty=true;}
    status(s){this.onStatus(s);}
    async init(){const a=this.app;try{const records=await this.store.list();const candidates=records.filter(r=>r.id!==this.id&&r.pending&&r.blob).sort((a,b)=>b.at-a.at);this.recovery=candidates[0]||null;this.ready=true;this.status('Автосохранение включено. Копия появится после начала работы.');}catch(e){this.status(EdgeCaseGuard.environment(e));return false;}
        this.unsubscribe=a.studioBus.subscribe((_,event)=>{if(/^(editor\.changed|scanner\.changed|reconcile\.changed|catalog\.changed|storage\.)/.test(event.type))this.mark();});
        this.unsubscribeVfs=a.studio.vfs.subscribe(()=>{this.vfsRevision++;});this.onInput=e=>{if(e.target.id==='gadgetStickyNotesText'||e.target.id==='profileSelect')this.mark();};document.addEventListener('input',this.onInput);document.addEventListener('change',this.onInput);
        // Independent of legacy Turbo auto_save. No async guarantee at unload.
        this.timer=setInterval(()=>this.checkpoint().catch(()=>{}),120000);
        this.onHide=()=>{if(document.hidden)this.checkpoint().catch(()=>{});};document.addEventListener('visibilitychange',this.onHide);
        this.onUnload=e=>{if(this.dirty){this.checkpoint().catch(()=>{});e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',this.onUnload);
        this.onPageHide=()=>{this.checkpoint().catch(()=>{});this.channel?.postMessage({id:this.id,kind:'bye'});};window.addEventListener('pagehide',this.onPageHide);
        try{this.channel=new BroadcastChannel('pharmagate-shift-'+this.store.name);this.channel.onmessage=({data})=>{if(!data||data.id===this.id)return;if(data.kind==='bye')this.peers.delete(data.id);else {this.peers.set(data.id,Date.now());if(data.kind==='hello')this.channel.postMessage({id:this.id,kind:'alive'});this.status('Открыта другая вкладка. Снимки раздельные; не редактируйте один документ одновременно.');}};this.channel.postMessage({id:this.id,kind:'hello'});this.heartbeat=setInterval(()=>{this.channel.postMessage({id:this.id,kind:'alive'});for(const [id,t] of this.peers)if(Date.now()-t>90000)this.peers.delete(id);},30000);}catch(_){}
        return true;
    }
    checkpoint({force=false}={}){if(!this.ready||this.restoring||!force&&!this.dirty)return Promise.resolve(false);const job=this.queue.catch(()=>{}).then(async()=>{if(!force&&!this.dirty)return false;const rev=this.revision;try{const p=this.capture();if(p.editor.demo&&!p.scanner.lines.length&&!p.notes&&!p.order.length){if(force)this.status('В смене пока нет рабочих данных для сохранения.');return false;}await this.store.put(await this._checkpointRecord(p));this.savedRevision=rev;this.dirty=this.revision!==rev;this.status('Копия смены сохранена на устройстве: '+new Date(p.at).toLocaleString('ru-RU')+(this.dirty?' · новые правки ещё не вошли в копию':'')+'.');return true;}catch(e){this.dirty=true;this.status('Не удалось сохранить копию смены. '+EdgeCaseGuard.environment(e));throw e;}});this.queue=job;return job;}
    async exportFile(){if(this.restoring)throw Error('Дождитесь восстановления смены');const a=this.app;await a.studio.flushEditor();await a.studio.flushScanner();await a.studio.saveQueue;const rev=this.revision,vfsRev=this.vfsRevision;const p=this.capture();p.preferences=exportPreferences(a.habits);p.vfs=await packVFS(a.studio.vfs);if(rev!==this.revision||vfsRev!==this.vfsRevision)throw Error('Данные изменились во время упаковки; повторите экспорт');return encodeShift(p);}
    async _checkpointRecord(shift) {
        const blob = await encodeShift(shift);
        return { id: this.id, at: shift.at, name: shift.editor.name, rows: shift.editor.records.length,
            scans: shift.scanner.lines.length, pending: true, blob };
    }

    _applyShift(shift, schema) {
        const a = this.app, sc = a.scanner;
        const { editor, scanner, profile, order, reconciliationRows, history } = shift;
        a.activeProfileKey = profile;
        a.records = editor.records;
        a.metaHeader = editor.metaHeader;
        a.activeFileName = editor.name;
        a.history.undoStack = history?.undo ?? [];
        a.history.redoStack = history?.redo ?? [];
        sc.lines = scanner.lines;
        sc.batchId = scanner.batch;
        sc.last = scanner.last ? { scan: {}, product: {}, ...scanner.last } : null;
        a.orderRecords = order;
        a.scannerReconciliationRows = reconciliationRows ?? null;
        a.currentReconciliation = null;
        if ($('profileSelect')) $('profileSelect').value = profile;
        if ($('m5ReconcileSource')) $('m5ReconcileSource').hidden = !reconciliationRows;
        if ($('gadgetStickyNotesText')) $('gadgetStickyNotesText').value = shift.notes;
        if ($('gadgetNotesChars')) $('gadgetNotesChars').textContent = shift.notes.length + ' симв.';
        try { a.setFormatDriver(editor.format, schema); }
        finally { a.activeEncoding = editor.encoding; }
        a._updateUndoCounter?.();
        sc.renderCard();
        sc.renderLines();
        const opened = new Set(shift.windows);
        for (const w of document.querySelectorAll('.os-window:not(.minimized)'))
            if (!opened.has(w.id)) a.minimizeApp?.(w.id);
        for (const id of shift.windows) a.openApp?.(id);
        if (shift.active) a.openApp?.(shift.active);
        a.studio.editorChanged();
        a._revalidateDocument(true);
        a.studio.scannerChanged();
    }

    _clearReconciliation(message) {
        this.app.studio.invalidateReconcile?.(message);
        for (const id of ['btnSaveOtkazDbf', 'btnSaveReconcileActExcel']) {
            const button = $(id);
            if (button) button.disabled = true;
        }
        const gridUpdate = this.app.reconcilerGrid?.setData([]);
        gridUpdate?.catch(error => console.warn('[Session Vault] Не удалось очистить таблицу сверки', error));
    }

    async restore(payload, { portable = false, consumedId } = {}) {
        const a = this.app, sc = a.scanner, studio = a.studio;
        if (this.restoring || sc.busyAction || sc.importing || sc.agentBusy || sc.agentScanInFlight ||
            sc.agentPushInFlight || sc.agentLoginBusy || studio.routing) throw Error('Дождитесь окончания операции');
        if (this.peers.size) throw Error('Закройте другие вкладки PharmaGate перед восстановлением');

        validateArchiveData(payload);
        const shift = validateShift(structuredClone(payload));
        const entries = shift.vfs === undefined ? null : unpackVFS(shift.vfs);
        const schema = restoreSchema(shift.editor.schema, shift.editor.format);
        const folderName = 'Смена ' + new Date(shift.at).toISOString().replace(/[:.]/g, '-');
        // Validate the gzip payload that will be written before changing any working data.
        const checkpoint = {
            magic: shift.magic, version: shift.version, at: Date.now(), profile: shift.profile,
            editor: shift.editor, scanner: shift.scanner, order: shift.order,
            reconciliationRows: shift.reconciliationRows, notes: shift.notes, windows: shift.windows,
            active: shift.active, history: shift.history
        };
        const inert = document.body?.inert;
        this.restoring = true;
        if (document.body) document.body.inert = true;
        let rollbackTree, previous, studioState, previousSchema, previousReport, previousDraft, previousDirty;
        let previousNotes = null, notesPersisted = false;
        try {
            await this.queue.catch(() => {});
            const record = this.ready ? await this._checkpointRecord(checkpoint) : null;
            // Keep the old working documents available in their existing VFS entries.
            await studio.flushEditor({ force: true });
            await studio.flushScanner();
            await studio.saveQueue;
            if (this.peers.size) throw Error('Закройте другие вкладки PharmaGate перед восстановлением');

            previous = this._captureState();
            previousSchema = a.schema;
            previousReport = a.currentReconciliation;
            previousDraft = a._schemaTemplateDraft;
            previousDirty = a._isDirtySinceSnapshot;
            studioState = Object.fromEntries(studioStateKeys.map(key => [key, studio[key]]));
            studio.suspendSnapshots = true;
            clearTimeout(studio.recTimer);
            clearTimeout(studio.noticeTimer);
            sc.stopCamera();
            sc.generation++;
            sc.hideSuggestions?.();
            await studio.beforeEditorReplace({ demo: Boolean(shift.editor.demo) });
            Object.assign(studio, { scannerArchivePrefix: uid(), scannerSavedRevision: -1, scannerSignature: null });
            this._applyShift(shift, schema);
            if (a.orderRecords.length) await a._runReconciliation?.(false);
            else this._clearReconciliation('Заказ не загружен');

            if (portable && entries) {
                await studio.vfs.importTree(entries, folderName, {
                    registerRollback: undo => { rollbackTree = undo; }
                });
            }
            if ($('gadgetStickyNotesText')) {
                try {
                    previousNotes = localStorage.getItem(notesKey);
                    localStorage.setItem(notesKey, shift.notes);
                    notesPersisted = true;
                } catch (error) { this.status(EdgeCaseGuard.environment(error)); }
            }
            if (record) await this.store.put(record, consumedId);
            a._isDirtySinceSnapshot = true;
            this.revision++;
            this.savedRevision = record ? this.revision : this.savedRevision;
            this.dirty = !record;
        } catch (error) {
            const rollbackErrors = [];
            if (previous) {
                try {
                    Object.assign(studio, studioState, { editorSignature: null, scannerSignature: null });
                    this._applyShift(previous, previousSchema);
                    const delivery = previous.reconciliationRows || previous.editor.records;
                    if (previousReport) a._renderReconciliation?.(previousReport, delivery, false);
                    else this._clearReconciliation('Сверка требует обновления');
                } catch (failure) { rollbackErrors.push(failure); }
                finally {
                    a.currentReconciliation = previousReport;
                    a._schemaTemplateDraft = previousDraft;
                    a._isDirtySinceSnapshot = previousDirty;
                }
            }
            try {
                if (notesPersisted) {
                    if (previousNotes === null) localStorage.removeItem(notesKey);
                    else localStorage.setItem(notesKey, previousNotes);
                }
            } catch (failure) { rollbackErrors.push(failure); }
            try { await rollbackTree?.(); }
            catch (failure) { rollbackErrors.push(failure); }
            if (rollbackErrors.length)
                throw new AggregateError([error, ...rollbackErrors], error.message + '. Откат смены завершён с ошибкой: ' + rollbackErrors[0].message);
            throw error;
        } finally {
            studio.suspendSnapshots = false;
            if (document.body) document.body.inert = inert;
            this.restoring = false;
        }
        studio.scheduleEditor?.();
        studio.scheduleScanner?.();
        return true;
    }
    async recover(candidate=this.recovery){
        if(!candidate)return false;
        const shift=await decodeShift(candidate.blob);
        if(candidate!==this.recovery)throw Error('Копия изменилась. Откройте её заново.');
        await this.restore(shift,{consumedId:candidate.id});
        if(this.recovery===candidate)this.recovery=null;
        return true;
    }
    async dismiss(){if(this.recovery){if(this.peers.has(this.recovery.id))throw Error('Эта контрольная точка принадлежит открытой вкладке');await this.store.remove(this.recovery.id);this.recovery=null;}}
    destroy(){this.unsubscribe?.();this.unsubscribeVfs?.();document.removeEventListener('input',this.onInput);document.removeEventListener('change',this.onInput);clearInterval(this.timer);clearInterval(this.heartbeat);this.channel?.postMessage({id:this.id,kind:'bye'});this.channel?.close();document.removeEventListener('visibilitychange',this.onHide);window.removeEventListener('beforeunload',this.onUnload);window.removeEventListener('pagehide',this.onPageHide);}
}
