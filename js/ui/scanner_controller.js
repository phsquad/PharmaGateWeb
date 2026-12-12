import {capitalizeDoctor,exportPreferences,portablePreferences} from '../services/smart_habits_engine.js';
import { inspectAgentNumbers, AGENT_COLUMNS, normalizeAgentQR, agentNumbers, agentRows, agentIndex, makeAgentRow, appendAgentRow, cleanAgentCode, agentBonus, agentCacheInfo, agentDebounce, agentConflicts, removeAgentConflicts, planAgentInput, previewAgentInput, prepareAgentPaste, agentSuggestions } from '../domain/scanner_engine.js';
import { agentStore, fetchAgentRegistry, pushAgentRegistry, agentCSV, AGENT_DEFAULT_URL, agentSavedURL, agentBridgeURL, agentShareURL, loadAgentKey, persistAgentKey, GoogleAgentSheets, loadAgentGIS, googleSheetTarget, agentInviteTarget, SAVED_SHEETS_KEY, SHEET_ACCESS42, sheetURL42, normalizeSavedSheets42, savedSheetEntry42, sheetAccessAfter42, planDraftSwitch42, filterCloudRows42, summarizeCloudRows42 } from '../services/scanner_catalog.js';
import { parseCSV, decodeCsv } from '../engine/csv_engine.js';
import { PhoneTerminalBridge, terminalFrames, drawQR, terminalRelayURL, terminalIce, terminalLink } from '../services/phone_terminal_bridge.js';
import { EdgeCaseGuard } from '../engine/edge_case_guard.js';
import { renderFinance, scannerFinanceRows } from '../services/print_forms_service.js';
import { ScannerCatalog, readCatalogFile } from '../services/scanner_catalog.js';
import { registryMapping } from '../domain/scanner_registry.js';
import { productKeys } from '../domain/scanner_engine.js';
import { ScannerCamera, clipboardImage } from '../engine/scanner_camera.js';
import { FIELDS, NETWORKS, parseScan, expiryStatus, retailEstimate, suggestMapping, demoCatalog, demoCodes, addScan, invoiceRows } from '../domain/scanner_engine.js';
import { JNVLP_REGIONAL_REGISTRY } from '../domain/jnvlp_regions.js';
import { WebDBFEngine, DBFFieldDescriptor } from '../engine/dbf_engine.js';
import { SQLiteWasmService } from '../services/sqlite_wasm_service.js';
const $=id=>document.getElementById(id);
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=String(text);return e;};
const option=(value,label)=>{const o=el('option',label);o.value=value;return o;};
const display=v=>v==null||v===''?'—':String(v);
const cardFields={...FIELDS,SCANTYPE:'Тип кода',SGTIN:'SGTIN',CRYPTO:'Криптохвост (наличие не означает проверку)'};
const csvCell=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
export function downloadCSV(rows){const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];return '\uFEFF'+[keys.map(csvCell).join(';'),...rows.map(r=>keys.map(k=>csvCell(r[k])).join(';'))].join('\r\n');}
export function makeScannerDBF(rows,encoding='cp866'){
    const fields=[['CODEPST','C',36],['NAME','C',250],['EAN13','C',13],['GTIN','C',14],['SCANCODE','C',254],['SGTIN','C',40],['SER','C',25],['GDATE','D',8],['QNT','N',12,0],['PRICE2','N',14,2],['NDS','N',6,2],['REGPRC','N',14,2],['SCAN_SRC','C',100]].map(f=>new DBFFieldDescriptor(...f));
    const data=rows.map(r=>({...r,SCAN_SRC:String(r.SCAN_SOURCE??'').replaceAll(' · ',' - ')}));
    for(const r of data)for(const f of fields){const v=r[f.name];if(v==null||v==='')continue;if(f.type==='C'){const value=String(v);const bytes=encoding==='cp1251'?WebDBFEngine.encodeCP1251(value):WebDBFEngine.encodeCP866(value);const restored=encoding==='cp1251'?new TextDecoder('windows-1251').decode(bytes):WebDBFEngine.decodeCP866(bytes);if(bytes.length>f.length||restored!==value)throw Error(`DBF: поле ${f.name} не помещается или содержит неподдерживаемые символы. Используйте XLSX/CSV.`);}if(f.type==='N'&&(!Number.isFinite(Number(v))||Number(v).toFixed(f.decimal).length>f.length))throw Error(`DBF: переполнение ${f.name}`);}
    return WebDBFEngine.writeDBF(fields,data,encoding);
}
export class ScannerController {
    get lines(){return this.app.studioBus?this.app.studioBus.getDocument('scanner.lines'):this._lines;}
    set lines(value){if(this.app.studioBus)this.app.studioBus.setDocument('scanner.lines',value);else this._lines=value;}
    async confirm(message){return this.app.studio?this.app.studio.dialogs.confirm(message):confirm(message);}
    constructor(app){this.app=app;this.catalog=new ScannerCatalog();this.lines=[];this.visibleFields=read('pharmagate_scan_fields',Object.keys(cardFields));if(!Array.isArray(this.visibleFields))this.visibleFields=Object.keys(cardFields);this.visibleFields=new Set(this.visibleFields);if(!read('pharmagate_scan_m6_fields',false)){for(const k of ['TRADE','INN','FORM','JNVLP','KIND','REFERENCE'])this.visibleFields.add(k);save('pharmagate_scan_fields',[...this.visibleFields]);save('pharmagate_scan_m6_fields',true);}this.pending=Promise.resolve();this.generation=0;this.last=null;this.importing=false;this.busyAction=false;this.batchId=crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;}
    init(){
        if(this.initialized)return;this.initialized=true;
        this.camera=new ScannerCamera($('m5Video'),(value,format)=>this.acceptOptical(value,format),msg=>$('m5CameraStatus').textContent=msg,{onState:state=>this.renderCameraState(state)});
        this.initOpticalControls();
        this.initFieldAgent();
        const bind=(id,fn)=>$(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>this.status(e.message,true)));
        $('m5ScanForm').addEventListener('submit',e=>{e.preventDefault();this.submitScanInput();});
        let searchTimer;const input=$('m5ScanInput');input.addEventListener('input',()=>{clearTimeout(searchTimer);this.hideSuggestions();const q=input.value.trim();if(this.agentMode!=='agent'&&this.terminal?.role!=='phone'&&q.length>=2&&!this.isScan(q))searchTimer=setTimeout(()=>this.suggest(q,false),160);});
        input.addEventListener('keydown',e=>{if(e.key==='Escape'){this.hideSuggestions();}if(e.key==='ArrowDown'&&!$('m6Suggestions').hidden){e.preventDefault();$('m6Suggestions').querySelector('button')?.focus();}});
        const config=read('pharmagate_scan_m6_online',{});$('m6Proxy').value=config.proxy||'';$('m6NationalTemplate').value=config.nationalTemplate??'https://национальный-каталог.рф/product/{gtin}';$('m6PublicFallback').checked=Boolean(config.publicFallback);try{this.catalog.configureOnline(config);}catch(e){this.status(e.message,true);}
        bind('m6SaveOnline',()=>{const c={proxy:$('m6Proxy').value.trim(),nationalTemplate:$('m6NationalTemplate').value.trim(),publicFallback:$('m6PublicFallback').checked};this.catalog.configureOnline(c);save('pharmagate_scan_m6_online',c);this.status('Настройки онлайн-поиска сохранены');});
        bind('m6ImportRegistry',()=>$('m6RegistryFile').click());$('m6RegistryFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)await this.importFile(f,true);});
        document.addEventListener('keydown',e=>{if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||document.querySelector('dialog[open]')||($('columnMapperOverlay')&&!$('columnMapperOverlay').classList.contains('hidden')&&!$('columnMapperOverlay').hidden)||!$('commandPaletteModal')?.classList.contains('hidden')||!$('winScanner').classList.contains('active-window')||$('winScanner').classList.contains('minimized')||e.target.closest('input,textarea,select,button,[contenteditable=true]'))return;if(e.key.length===1){const input=$('m5ScanInput');input.focus();input.value+=e.key;this.renderAgentPreview();e.preventDefault();}},true);
        $('m5ScanInput').addEventListener('keydown',e=>{if(e.ctrlKey&&!e.altKey&&(e.key===']'||e.code==='BracketRight')){e.preventDefault();const input=e.currentTarget;input.setRangeText('\x1d',input.selectionStart,input.selectionEnd,'end');this.renderAgentPreview();}});
        $('m5ScanInput').addEventListener('paste',e=>{if(this.handleAgentPaste43(e))return;const code=e.clipboardData?.getData('text/plain');if(code&&code.includes('\x1d')){e.preventDefault();$('m5ScanInput').value=code;this.renderAgentPreview();}});
        bind('m5CameraStart',()=>this.startCamera());bind('m5CameraStop',()=>{this.stopCamera();});
        $('m5Region').append(...Object.values(JNVLP_REGIONAL_REGISTRY).filter(r=>r.regionCode&&r.regionCode!=='default').map(r=>option(r.regionCode,r.name)));$('m5Region').value=read('pharmagate_scan_region',this.app.metaHeader?.REGION_CODE||'');$('m5Region').addEventListener('change',()=>{save('pharmagate_scan_region',$('m5Region').value);this.renderCard();});
        $('m5Network').append(...NETWORKS.map(n=>option(n,n)));$('m5Network').value=read('pharmagate_scan_network','Другая сеть');if(!$('m5Network').value)$('m5Network').value='Другая сеть';$('m5Network').addEventListener('change',()=>save('pharmagate_scan_network',$('m5Network').value));
        for(const [key,label] of Object.entries(cardFields)){if(key==='NAME')continue;const l=el('label'),c=el('input');c.type='checkbox';c.checked=this.visibleFields.has(key);c.addEventListener('change',()=>{if(c.checked)this.visibleFields.add(key);else this.visibleFields.delete(key);save('pharmagate_scan_fields',[...this.visibleFields]);this.renderCard();});l.append(c,document.createTextNode(' '+label));$('m5FieldSettings').append(l);}
        bind('m5PickFile',()=>$('m5CatalogFile').click());$('m5CatalogFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)await this.importFile(f);});
        bind('m5ClearCatalog',async()=>{if(this.importing||!await this.confirm('Очистить импортированные каталоги Сканкода? Данные редактора и ERP не изменятся.'))return;await this.catalog.clear();this.catalogStatus();});
        bind('m5DemoLoad',()=>this.loadDemo());document.querySelectorAll('[data-m5-demo]').forEach(b=>b.addEventListener('click',()=>{if(!this.catalog.demo.length)this.loadDemo();this.enqueue(demoCodes()[Number(b.dataset.m5Demo)],'',true);}));
        bind('m5ClearScans',()=>this.exclusive(async()=>{if(this.lines.length&&!await this.confirm('Очистить документ сканирования? Снимок будет сохранён в Файлах студии.'))return;await this.app?.studio?.flushScanner?.();this.stopCamera();this.generation++;this.lines=[];this.last=null;this.batchId=crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;this.renderCard();this.renderLines();this.status('Документ очищен');}));
        bind('m5ToEditor',()=>this.exclusive(()=>this.toEditor()));bind('m5ToReconcile',()=>this.exclusive(()=>this.toReconcile()));bind('m5ToErp',()=>this.exclusive(()=>this.toErp()));bind('m5ExportCsv',()=>this.export('csv'));bind('m5ExportXlsx',()=>this.export('xlsx'));bind('m5ExportDbf',()=>this.export('dbf'));
        bind('m5ReconcileReset',()=>{this.app.scannerReconciliationRows=null;$('m5ReconcileSource').hidden=true;if(this.app.orderRecords.length)this.app._runReconciliation(false);});
        this.restorePromise=this.catalog.restore().then(()=>this.catalogStatus()).catch(e=>this.status('Локальное хранилище: '+e.message,true));this.renderLines();
        document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stopCamera();});window.addEventListener('pagehide',()=>this.stopCamera());
    }
    initFieldAgent(){
        this.agentMode=read('pg34_mode','pharmacy');this.agentInputMode=read('pg39_input','qr')==='manual'?'manual':'qr';this.agentAction='write';this.agentScanInFlight=false;this.agentRows=[];this.agentRegistry=[];this.agentMap=new Map();this.agentReady=false;this.agentBusy=false;this.agentCacheAt=0;this.agentOpticalSeen=new Map();this.agentWriteGuard=null;this.agentPushInFlight=false;this.agentBeforeUnload=e=>{if(this.agentRows.length||this.agentPushInFlight){e.preventDefault();e.returnValue='';}};
        const bind=(id,fn)=>$(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>this.agentStatus(e.message,true)));
        $('pg34Name').value=read('pg34_name','');$('pg34Name').addEventListener('input',()=>save('pg34_name',$('pg34Name').value));
        $('pg39QRMode').addEventListener('click',()=>{this.setAgentInputMode('qr');if(this.camera.phase==='idle')void this.startCamera();});
        $('pg39ManualMode').addEventListener('click',()=>this.setAgentInputMode('manual',true));
        $('pg39WriteMode').addEventListener('click',()=>this.setAgentAction('write'));
        $('pg39CheckMode').addEventListener('click',()=>this.setAgentAction('check'));
        $('m5ScanInput').addEventListener('input',()=>{this.agentPaste43=null;this.renderAgentPreview();});
        $('pg34URL').value=agentSavedURL(read('pg34_url',AGENT_DEFAULT_URL));const oldConnection=read('pg37_connection','google'),oldSheet=read('pg37_sheet','Лист1'),oldURL=$('pg34URL').value.trim();let legacySource;try{legacySource=oldConnection==='script'?JSON.stringify(['script',oldURL,agentSavedURL(read('pg34_bridge',AGENT_DEFAULT_URL))]):googleSheetTarget(oldURL,oldSheet).key;}catch{legacySource=JSON.stringify(['google-invalid',oldURL,String(oldSheet).trim()]);}this.initAgentAccess();this.initGoogleAgent();this.initSheetManager42();
        $('pg34URL').addEventListener('input',()=>this.invalidateAgentRegistry('Источник изменён. Обновите реестр.'));$('pg34URL').addEventListener('change',()=>save('pg34_url',$('pg34URL').value.trim()));
        $('pg34Doctor').addEventListener('change',()=>{$('pg34Doctor').value=capitalizeDoctor($('pg34Doctor').value);});$('pg34Bonus').addEventListener('change',()=>{try{$('pg34Bonus').value=String(agentBonus($('pg34Bonus').value));this.saveAgentVisit();}catch{}});for(const [id,k] of [['pg34Drug','drug'],['pg34Bonus','bonus']]){try{const v=sessionStorage.getItem('pg38_visit_'+k);if(v!==null)$(id).value=v;}catch{}$(id).addEventListener('input',()=>this.saveAgentVisit());}
        for(const b of document.querySelectorAll('[data-pg34-drug]'))b.onclick=()=>{$('pg34Drug').value=b.dataset.pg34Drug;this.saveAgentVisit();};
        for(const b of document.querySelectorAll('[data-pg34-bonus]'))b.onclick=()=>{$('pg34Bonus').value=b.dataset.pg34Bonus;this.saveAgentVisit();};
        bind('pg38Camera',()=>{if(this.camera.phase!=='idle')return this.stopCamera();this.setAgentInputMode('qr');return this.startCamera();});$('pg38ManualInput').addEventListener('click',()=>this.setAgentInputMode('manual',true));bind('pg38Send',()=>this.sendAgentOnce());bind('pg38Update',()=>this.updateAgentPWA());
        document.addEventListener('visibilitychange',()=>{if(document.hidden)this.releaseAgentWake();else if(this.agentMode==='agent'&&this.camera.phase==='running')void this.acquireAgentWake();this.renderAgentCache();});
        setInterval(()=>{if(!document.hidden&&this.agentMode==='agent'&&$('winScanner')?.classList.contains('active-window'))this.renderAgentCache();},60000);
        bind('pg34Pharmacy',()=>this.setAgentMode('pharmacy'));bind('pg34Agent',()=>{this.setAgentMode('agent');if(this.agentMode==='agent')this.setAgentAction('write');});bind('pg34Exit',()=>this.exitAgentDirect());
        bind('pg34Refresh',()=>this.agentExclusive(()=>this.refreshAgentCloud()));
        $('pg34File').addEventListener('change',()=>{const f=$('pg34File').files[0];$('pg34File').value='';if(!f)return;const source=this.agentSourceKey(),revision=this.agentSourceRevision;void this.agentExclusive(async()=>{const buf=await f.arrayBuffer();if(source!==this.agentSourceKey()||revision!==this.agentSourceRevision)throw Error('Источник изменён. Повторите импорт.');if(buf.byteLength>25*1024*1024)throw Error('Файл больше 25 МБ');let matrix;if(/\.xlsx?$/i.test(f.name)){if(!globalThis.XLSX)throw Error('SheetJS недоступен');const wb=XLSX.read(buf,{type:'array'});matrix=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames.includes('Лист1')?'Лист1':wb.SheetNames[0]],{header:1,defval:'',raw:false});}else matrix=parseCSV(decodeCsv(buf));await this.installAgentRegistry(agentRows(matrix),source,'локальный файл');}).catch(e=>this.agentStatus(e.message,true));});
        bind('pg34Push',()=>this.sendAgentOnce());
        bind('pg34CSV',()=>this.exportAgent('csv'));bind('pg34XLSX',()=>this.exportAgent('xlsx'));
        this.agentRestore=Promise.all([agentStore('registry'),agentStore('pending'),agentStore('pg38_uncertain'),agentStore('pg42_pending_source'),agentStore('pg42_parked')]).then(async ([cache,rows,guard,owner,parked])=>{
            this.agentWriteGuard=guard||null;
            if(rows!=null&&!Array.isArray(rows))throw Error('Повреждена локальная ведомость');if(Array.isArray(rows)){agentIndex(rows);this.agentRows=rows;}
            this.agentDraftSource42=this.agentRows.length?(typeof owner==='string'&&owner?owner:guard||legacySource):null;const restoredParked=parked??[];planDraftSwitch42(this.agentRows,this.agentDraftSource42,restoredParked,this.agentDraftSource42||this.agentSourceKey());this.agentParked42=restoredParked;if(this.agentRows.length&&!owner)await agentStore('pending',this.agentRows,undefined,{pg42_pending_source:this.agentDraftSource42,pg42_parked:this.agentParked42});
            const legacy=this.agentConnection()==='script'&&cache&&!cache.key&&cache.source===$('pg34URL').value.trim()&&cache.bridge===$('pg34BridgeURL').value.trim();
            if(cache&&(cache.key===this.agentSourceKey()||legacy)){try{if(!Array.isArray(cache.rows))throw Error('Неверный снимок');this.agentMap=agentIndex(cache.rows);this.agentRegistry=cache.rows;this.agentReady=true;this.agentCacheAt=cache.at;this.agentCacheKind=cache.kind;this.agentStatus('Кэш реестра: '+new Date(cache.at).toLocaleString()+' · может быть устаревшим');}catch(e){this.agentStatus('Кэш реестра не прочитан: '+e.message+'. Обновите из таблицы; ведомость сохранена.',true);}}
            this.renderAgent();if(this.agentWriteGuard)this.agentStatus('Предыдущая отправка не сверена. Сначала нажмите «Обновить из таблицы» для прежнего источника.',true);
        }).catch(e=>{this.agentStorageFailed=true;this.renderSavedSheets42();this.agentStatus('Хранилище: '+e.message+'. Перезагрузите приложение; новые записи заблокированы для защиты ведомости.',true);});
        this.initPhoneTerminal();this.setAgentMode(this.agentMode);
    }
    initAgentAccess(){
        const bridge=$('pg34BridgeURL'),key=$('pg34Token'),remember=$('pg35Remember'),include=$('pg35IncludeToken'),status=$('pg35AccessStatus');
        const note=message=>{status.textContent=message;};
        const setup=window.__pg35AgentSetup;delete window.__pg35AgentSetup;this.agentScriptProvisioned=Boolean(setup?.exec||setup?.token);
        bridge.value=agentSavedURL(read('pg34_bridge',AGENT_DEFAULT_URL));
        let accepted=true;
        if(setup?.exec!==null&&setup?.exec!==undefined){
            try{bridge.value=agentBridgeURL(setup.exec);save('pg34_bridge',bridge.value);}
            catch{accepted=false;note('Некорректный exec в ссылке: настройки не изменены, входящий ключ отклонён.');}
        }
        let current=bridge.value;
        const restore=()=>{const saved=loadAgentKey(bridge.value);key.value=saved.token;remember.checked=saved.remember;include.checked=false;};
        const persist=()=>persistAgentKey(bridge.value,key.value,remember.checked);
        restore();
        if(accepted&&setup?.token!==null&&setup?.token!==undefined){
            try{
                agentBridgeURL(bridge.value);
                if(setup.token!==key.value)remember.checked=false;
                key.value=setup.token;
                const ok=persist();
                note(ok?'Ключ из ссылки подставлен; '+(remember.checked?'запомнен на устройстве.':'хранится только в сеансе.'):'Ключ подставлен, но хранилище недоступно; проверьте настройки браузера.');
            }catch{note('Ключ из ссылки не принят: сначала настройте корректный Apps Script /exec.');}
        }else if(accepted&&setup?.exec)note('Apps Script настроен из ссылки. Введите ключ, если он ещё не сохранён.');
        if(setup&&!setup.cleaned)note(status.textContent+' Не удалось очистить URL автоматически: удалите token из адреса вручную.');
        bridge.addEventListener('change',()=>{
            let next=agentSavedURL(bridge.value),valid=true;
            if(next!==AGENT_DEFAULT_URL){try{next=agentBridgeURL(next);}catch{valid=false;}}
            bridge.value=next;
            if(next!==current){
                current=next;restore();
                if(this.agentConnection()==='script')this.invalidateAgentRegistry('Apps Script изменён. Проверьте источник.');
            }
            if(valid){save('pg34_bridge',next);note(next===AGENT_DEFAULT_URL?'Укажите рабочий адрес Apps Script /exec.':'Адрес сохранён. Ключ привязан к этому /exec.');}
            else note('Некорректный /exec: адрес не сохранён.');
        });
        key.addEventListener('input',()=>{include.checked=false;note(persist()?'Ключ '+(key.value?(remember.checked?'запомнен на устройстве.':'сохранён на сеанс.'):'удалён из хранилищ.'):'Ключ не сохранён: проверьте /exec и доступность хранилища.');});
        remember.addEventListener('change',()=>{
            if(remember.checked&&!key.value){remember.checked=false;note('Сначала введите ключ.');return;}
            const ok=persist();if(!ok)remember.checked=false;
            note(ok?(remember.checked?'Ключ запомнен на этом устройстве.':'Постоянное хранение отключено; ключ остаётся в сеансе.'):'Не удалось изменить хранение ключа; проверьте настройки браузера.');
        });
        $('pg35CopyLink').addEventListener('click',async()=>{
            try{
                const script=this.agentConnection()==='script',withToken=script&&include.checked;
                if(withToken&&!key.value)throw Error('Введите ключ или отключите его включение в ссылку');
                let target=null;try{const t=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);target={url:$('pg34URL').value,sheet:script?'Лист1':t.sheet};}catch(e){if(!script)throw e;}
                const link=agentShareURL(location.href,script?bridge.value:'',withToken?key.value:'',target);
                $('pg38InviteStatus').textContent='Ссылка подготовлена'+(target?' с таблицей и вкладкой.':'.');
                try{await navigator.clipboard.writeText(link);note(withToken?'Ссылка с секретным ключом скопирована. Передавайте только доверенному сотруднику.':'Ссылка без ключа скопирована.');$('pg38InviteStatus').textContent=status.textContent;}
                catch{window.prompt('Скопируйте ссылку вручную'+(withToken?' (содержит секретный ключ)':''),link);note('Ручное копирование ссылки.');$('pg38InviteStatus').textContent=status.textContent;}
                include.checked=false;
            }catch(e){note(e.message);$('pg38InviteStatus').textContent=e.message;}
        });
    }
    agentConnection(){return $('pg37Connection').value==='script'?'script':'google';}
    agentSourceKey(){
        const url=$('pg34URL').value.trim();
        if(this.agentConnection()==='google'){try{return googleSheetTarget(url,$('pg37Sheet').value).key;}catch{return JSON.stringify(['google-invalid',url,$('pg37Sheet').value.trim()]);}}
        return JSON.stringify(['script',url,$('pg34BridgeURL').value.trim()]);
    }
    invalidateAgentRegistry(message){this.cloudVerifiedKey42=null;this.agentSourceRevision=(this.agentSourceRevision||0)+1;this.agentCacheAt=0;this.agentReady=false;this.agentMap=new Map();this.agentRegistry=[];$('pg34Result').hidden=true;this.renderAgent();if(message)this.agentStatus(message);}
    initGoogleAgent(){
        const method=$('pg37Connection'),sheet=$('pg37Sheet'),login=$('pg37GoogleLogin'),logout=$('pg37GoogleLogout'),status=$('pg37GoogleStatus');
        const note=(text,error=false)=>{status.textContent=text;status.dataset.state=error?'error':'normal';};
        this.googleAgent=new GoogleAgentSheets({onChange:(message,connected)=>{note(message);logout.disabled=Boolean(this.agentBusy||this.agentLoginBusy);const epoch=this.googleAgent?.sessionVersion;if(epoch!==undefined&&this.sheetAuthEpoch42!==undefined&&epoch!==this.sheetAuthEpoch42)this.resetSavedAccess42();this.sheetAuthEpoch42=epoch;if(!connected)this.cloudVerifiedKey42=null;this.renderSavedSheets42?.();this.renderCloudViewer42?.();}});
        method.value=this.agentScriptProvisioned?'script':read('pg37_connection','google');if(!method.value)method.value='google';sheet.value=read('pg37_sheet','Лист1');logout.disabled=false;
        const q=new URLSearchParams(location.search);if(['agent','simple'].includes(q.get('mode'))){try{const invite=agentInviteTarget(q);if(invite){$('pg34URL').value=invite.url;sheet.value=invite.sheet;save('pg34_url',invite.url);save('pg37_sheet',invite.sheet);if(!this.agentScriptProvisioned)method.value='google';$('pg38InviteStatus').textContent='Таблица и вкладка настроены из приглашения.';}}catch(e){$('pg38InviteStatus').textContent=e.message;}}
        const show=()=>{$('pg37GooglePanel').hidden=method.value!=='google';$('pg37ScriptPanel').hidden=method.value!=='script';};show();save('pg37_connection',method.value);
        method.addEventListener('change',()=>{if(method.value==='script')this.googleAgent.clear();save('pg37_connection',method.value);show();this.invalidateAgentRegistry('Способ подключения изменён. Обновите реестр.');});
        sheet.addEventListener('input',()=>this.invalidateAgentRegistry('Вкладка изменена. Обновите реестр.'));
        sheet.addEventListener('change',()=>save('pg37_sheet',sheet.value.trim()));
        // Call requestAccessToken from a user gesture. On a slow first load, a second click is necessary.
        login.addEventListener('click',async()=>{
            if(this.agentBusy||this.agentLoginBusy)return;this.agentLoginBusy=true;this.resetSavedAccess42();login.disabled=true;method.disabled=true;logout.disabled=true;$('pg34Refresh').disabled=true;$('pg34Push').disabled=$('pg38Send').disabled=true;
            try{
                if(!globalThis.google?.accounts?.oauth2?.initTokenClient){note('Загрузка Google Identity Services…');await loadAgentGIS();if(navigator.userActivation&&!navigator.userActivation.isActive){note('Google загружен. Нажмите «Войти через Google» ещё раз, чтобы открыть окно входа.');return;}}
                this.invalidateAgentRegistry('Вход Google: обновите реестр после авторизации.');await this.googleAgent.authorize();await this.agentRestore;const cache=await agentStore('registry');if(typeof cache?.key==='string'&&cache.key.startsWith('["google"'))await agentStore('registry',null);this.invalidateAgentRegistry('Google: обновите реестр для текущего аккаунта.');
            }catch(e){note(e.message,true);}finally{this.agentLoginBusy=false;this.renderSavedSheets42?.();this.renderCloudViewer42?.();login.disabled=this.agentBusy;method.disabled=this.agentBusy;logout.disabled=this.agentBusy;$('pg34Refresh').disabled=this.agentBusy;$('pg34Push').disabled=$('pg38Send').disabled=this.agentBusy||this.agentPushInFlight||this.agentAction==='check';}
        });
        logout.addEventListener('click',()=>void this.agentExclusive(async()=>{
            this.resetSavedAccess42();this.googleAgent.clear('Вы вышли из приложения. Локальная ведомость сохранена.');this.invalidateAgentRegistry('Google: выход. Обновите реестр после входа.');
            const cache=await agentStore('registry');if(typeof cache?.key==='string'&&cache.key.startsWith('["google"'))await agentStore('registry',null);
        }).catch(e=>note(e.message,true)));
    }
    agentStatus(message,error=false){$('pg34CloudStatus').textContent=message;this.visitWizard?.refreshStatus();if(error){if(/Войти через Google|всплывающее окно|401/.test(message))$('pg38Settings').open=true;this.status(message,true);}}
    async agentExclusive(fn){const job=this.pending.then(async()=>{await this.agentRestore;if(this.agentStorageFailed)throw Error('Не удалось восстановить локальную ведомость. Перезагрузите приложение.');this.agentBusy=true;const ids=['pg34URL','pg34BridgeURL','pg34Token','pg35Remember','pg37Connection','pg37Sheet','pg37GoogleLogin','pg37GoogleLogout','pg34Refresh','pg34Push','pg34File','pg38Send','pg38Update'];const controls=ids.map($),old=controls.map(e=>e.disabled);controls.forEach(e=>e.disabled=true);this.renderSavedSheets42?.();try{return await fn();}finally{this.agentBusy=false;controls.forEach((e,i)=>e.disabled=old[i]);$('pg37GoogleLogout').disabled=Boolean(this.agentLoginBusy);$('pg34Refresh').disabled=Boolean(this.agentLoginBusy);$('pg34Push').disabled=$('pg38Send').disabled=Boolean(this.agentLoginBusy||this.agentPushInFlight||this.agentAction==='check');$('pg37GoogleLogin').disabled=Boolean(this.agentLoginBusy);$('pg37Connection').disabled=Boolean(this.agentLoginBusy);this.renderSavedSheets42?.();this.renderCloudViewer42?.();}});this.pending=job.catch(()=>{});return job;}
    async installAgentRegistry(rows,key,kind='облачный реестр'){
        if(key!==this.agentSourceKey())throw Error('Источник изменился. Обновите нужный реестр.');
        const map=agentIndex(rows),at=Date.now();await agentStore('registry',{rows,key,at,source:$('pg34URL').value.trim(),bridge:$('pg34BridgeURL').value.trim(),kind});
        if(key!==this.agentSourceKey())throw Error('Источник изменился. Обновите нужный реестр.');
        this.agentRegistry=rows;this.agentMap=map;this.agentReady=true;this.agentCacheAt=at;this.agentCacheKind=kind;this.renderAgent();this.agentStatus(`Реестр: ${map.size} номеров · ${new Date(at).toLocaleString()} · ${kind}`);
    }
    async refreshAgentCloud(){
        if(this.agentLoginBusy)throw Error('Дождитесь завершения входа Google.');
        const key=this.agentSourceKey();let rows,target,title,epoch;
        if(this.agentConnection()==='google'){
            target=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);this.cloudVerifiedKey42=null;
            try{rows=await this.googleAgent.read(target);epoch=this.googleAgent.sessionVersion;}catch(e){await this.handleSheetError42(target,e);this.renderCloudViewer42?.();throw e;}
            // Title lookup is independent of the successful values read; do not discard a valid snapshot for metadata throttling.
            if(typeof this.googleAgent.metadata==='function'){try{title=await this.googleAgent.metadata(target);}catch(e){if(e.httpStatus===401||e.httpStatus===404||e.permissionDenied){await this.handleSheetError42(target,e);throw e;}}}
        }else{const bridge=$('pg34BridgeURL').value.trim(),token=$('pg34Token').value;rows=token.length>=24&&bridge!==AGENT_DEFAULT_URL?(await pushAgentRegistry(bridge,token,[])).rows:await fetchAgentRegistry($('pg34URL').value.trim());}
        if(target&&epoch!==this.googleAgent.sessionVersion)throw Error('Google: сеанс изменился. Обновите реестр ещё раз.');
        await this.installAgentRegistry(rows,key);
        if(target){this.cloudVerifiedKey42=key;this.observeSheet42(target,'read',null,{title,rowCount:rows.length});this.renderCloudViewer42?.();}
        if(this.agentWriteGuard===key&&(this.agentConnection()==='google'||($('pg34Token').value.length>=24&&$('pg34BridgeURL').value.trim()!==AGENT_DEFAULT_URL))){await agentStore('pg38_uncertain',null);this.agentWriteGuard=null;this.renderAgent();this.agentStatus('Реестр обновлён после неопределённой отправки. Сверьте подсвеченные номера перед повтором.');}
        $('pg38Settings').open=false;
    }
    async pushAgentCloud(){
        this.assertDraftSource42?.();
        if(this.agentAction==='check')throw Error('Только проверка: отправка отключена');
        const key=this.agentSourceKey(),direct=this.agentConnection()==='google',rows=structuredClone(this.agentRows);let data;
        if(!rows.length)throw Error('Ведомость пуста');if(this.agentWriteGuard)throw Error('Предыдущая отправка не сверена. Сначала нажмите «Обновить из таблицы» для прежнего источника.');
        if(direct){
            const target=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);
            await this.googleAgent.ensureAccess();
            if(!await this.confirm(`Отправить ${rows.length} строк в Google Таблицу, вкладка «${target.sheet}» (ID ${target.id})? Проверьте назначение. Дубли при одновременной записи с разных устройств возможны.`))return;
            if(key!==this.agentSourceKey())throw Error('Источник изменён');
            try{data=await this.googleAgent.push(target,rows,{beforeWrite:()=>this.markAgentWrite(key)});}catch(e){await this.handleSheetError42(target,e);throw e;}
            if(data.accepted>0)this.observeSheet42(target,'write',null,{rowCount:data.rows?.length});else if(data.rows)this.observeSheet42(target,'read',null,{rowCount:data.rows.length});if(data.rows&&this.googleAgent.connected)this.cloudVerifiedKey42=key;
        }else{
            const url=agentBridgeURL($('pg34BridgeURL').value),token=$('pg34Token').value;if(token.length<24)throw Error('Укажите AGENT_TOKEN (от 24 символов)');
            if(!await this.confirm(`Отправить ${rows.length} строк в настроенный Google Apps Script?`))return;
            if(key!==this.agentSourceKey())throw Error('Источник изменён');await this.markAgentWrite(key);try{data=await pushAgentRegistry(url,token,rows);}catch(e){throw Error(e.message+' Запись могла состояться. Сначала нажмите «Обновить из таблицы».');}
        }
        if(key!==this.agentSourceKey())throw Error('Источник изменился после отправки; обновите прежний реестр для сверки');
        if(data.rows)await this.installAgentRegistry(data.rows,key);else this.invalidateAgentRegistry('Запись подтверждена, но обновить снимок не удалось.');
        const confirmed=new Set(data.acceptedNumbers||[]);
        // Direct API: remove only acknowledged numbers, retain all conflict groups for explicit reconciliation.
        const matched=r=>{const nums=agentNumbers(r['Номер']);return nums.length>0&&nums.every(n=>confirmed.has(n)||(!direct&&(this.agentMap.get(n)||[]).some(h=>['Агент','ФИО','Препарат','Комментарии'].every(k=>String(h.row[k])===String(r[k]))&&(()=>{try{return agentBonus(h.row['Бонус'])===agentBonus(r['Бонус']);}catch{return false;}})())));};
        const acceptedIndexes=new Set(data.acceptedIndexes||[]);const left=this.agentRows.filter((r,i)=>direct?!acceptedIndexes.has(i):!matched(r));await this.persistDraft42(left);this.agentRows=left;if(!data.refreshError){await agentStore('pg38_uncertain',null);this.agentWriteGuard=null;}this.renderAgent();
        this.agentStatus(`Подтверждено сервером: ${data.accepted}; осталось ${left.length} строк. Конфликты: ${(data.conflicts||[]).join(', ')||'нет'}.`+(data.refreshError?' Снимок не обновлён: '+data.refreshError+'; нажмите «Обновить из таблицы».':''),Boolean(data.refreshError));
    }
    setAgentMode(mode){const next=mode==='agent'?'agent':'pharmacy';if(this.agentMode!==next){if(this.agentBusy||this.agentScanInFlight||this.agentPushInFlight){this.agentStatus('Дождитесь завершения операции перед сменой роли.',true);return;}this.stopCamera();this.hideSuggestions();this.agentPaste43=null;this.generation++;}this.agentMode=next;save('pg34_mode',this.agentMode);const active=this.agentMode==='agent';$('winScanner').classList.toggle('pg34-agent',active);$('pg34Visit').hidden=$('pg34Ledger').hidden=!active;$('pg34Result').hidden=true;$('pg38MobileActions').hidden=!active;if(!active)this.releaseAgentWake();else if(this.camera?.phase==='running')void this.acquireAgentWake();$('pg34Agent').setAttribute('aria-pressed',String(active));$('pg34Pharmacy').setAttribute('aria-pressed',String(!active));$('m5ScanInput').placeholder=active?'C280826-2541 / номер / QR-ссылка':'Ренгалин, Ибупрофен, EAN / GTIN…';this.hideSuggestions();this.renderAgentModes();this.app?.studio?.syncScannerSettings?.();this.renderSavedSheets42?.();this.renderCloudViewer42?.();}
    setAgentInputMode(mode,focus=false){
        this.agentInputMode=mode==='manual'?'manual':'qr';save('pg39_input',this.agentInputMode);
        this.renderAgentModes();
        if(focus&&this.agentMode==='agent'&&this.agentInputMode==='manual')this.focusAgentNumber(false);
    }
    setAgentAction(action){
        if(this.agentBusy||this.agentPushInFlight||this.agentScanInFlight){this.agentStatus('Дождитесь завершения операции перед сменой действия.',true);return;}
        this.agentAction=action==='check'?'check':'write';
        $('pg34Result').hidden=true;this.renderAgentModes();this.renderAgent();this.app?.studio?.syncScannerSettings?.();
    }
    renderAgentModes(){
        const active=this.agentMode==='agent',manual=active&&this.agentInputMode==='manual',check=active&&this.agentAction==='check';
        const win=$('winScanner');win.classList.toggle('pg39-manual',manual);win.classList.toggle('pg39-check',check);
        $('pg39Modes').hidden=!active;
        $('pg39QRMode').setAttribute('aria-pressed',String(!manual));$('pg39ManualMode').setAttribute('aria-pressed',String(manual));
        $('pg39WriteMode').setAttribute('aria-pressed',String(!check));$('pg39CheckMode').setAttribute('aria-pressed',String(check));
        $('pg39Submit').textContent=active?(check?'Проверить':manual?'Добавить':'Проверить / добавить'):'Проверить';
        $('pg39ActionHint').textContent=check?'Только проверка на этом устройстве: ведомость не изменяется, отправка и передача сканов на ПК отключены.':this.terminal?.role==='phone'?'ТСД: сканы передаются на ПК; действие определяется режимом приёмника.':'Новые номера попадут в ведомость после проверки по снимку реестра.';
        if(active){$('pg34Push').disabled=$('pg38Send').disabled=Boolean(check||this.agentBusy||this.agentLoginBusy||this.agentPushInFlight);}
        if(manual&&(this.camera?.phase!=='idle'||this.photoBusy))this.stopCamera();
        if(manual)this.releaseAgentWake();
        this.renderAgentPreview();
    }
    submitScanInput(){
        const input=$('m5ScanInput'),value=input.value.trim();if(!value)return;
        const paste=this.agentPasteNotice43();
        if(this.agentMode==='agent'&&paste?.blocked){this.showAgentResult('unknown','⚠ Проверьте номер',paste.warning);this.focusAgentNumber();return;}
        if(this.agentMode==='agent'||this.terminal?.role==='phone'||value.startsWith('PGT1:')||this.isScan(value)||this.catalog.index.has('c:'+value)){
            this.hideSuggestions();
            if(this.agentMode==='agent'&&(this.terminal?.role!=='phone'||this.agentAction==='check')&&!value.startsWith('PGT1:')){
                try{agentNumbers(value,{maxTotal:1000});}catch(e){this.showAgentResult('unknown','⚠ Проверьте номер',e.message);this.focusAgentNumber();return;}
            }
            input.value='';this.renderAgentPreview();return this.enqueue(value,'',false,false,true);
        }
        return this.suggest(value,true);
    }
    // Handle multiline clipboard data before input[type=text] removes newlines.
    // Never auto-submit, and keep the regular queue / check-only / dedupe path intact.
    handleAgentPaste43(event){
        const raw=event.clipboardData?.getData('text/plain');
        if(this.agentMode!=='agent'||(this.terminal?.role==='phone'&&this.agentAction!=='check')||!raw||!/[\r\n\u2028\u2029]/.test(raw)||raw.trimStart().startsWith('PGT1:'))return false;
        event.preventDefault();
        const input=$('m5ScanInput');let parsed;
        try{parsed=prepareAgentPaste(raw);}catch(e){this.agentPaste43={value:input.value,warning:e.message,blocked:false};this.renderAgentPreview();return true;}
        if(!parsed.value)return true;
        const before=input.value.slice(0,input.selectionStart??input.value.length),after=input.value.slice(input.selectionEnd??input.value.length);
        // A multiline paste represents complete stickers, not digits to concatenate.
        const join=(a,b)=>a&&b&&!/[,;\s]$/.test(a)&&!/^([,;\s])/.test(b)?a+'; '+b:a+b;
        input.value=join(join(before,parsed.value),after);
        const preview=previewAgentInput(input.value);
        const warning=[parsed.warning,preview.error&&!parsed.blocked?preview.error:''].filter(Boolean).join(' ');
        this.agentPaste43=warning?{value:input.value,warning,blocked:parsed.blocked||Boolean(preview.error)}:null;
        this.hideSuggestions();this.renderAgentPreview();return true;
    }
    agentPasteNotice43(){
        const notice=this.agentPaste43;if(notice&&notice.value===$('m5ScanInput').value)return notice;
        this.agentPaste43=null;return null;
    }
    renderAgentPreview(){
        const free=this.freeNumbersButton;
        if(free)free.hidden=true;
        const out=$('pg39Preview');if(!out)return;
        const notice=this.agentPasteNotice43();
        out.hidden=this.agentMode!=='agent'||(this.agentInputMode!=='manual'&&!notice);if(out.hidden)return;
        const raw=$('m5ScanInput').value.trim();
        if(raw.startsWith('PGT1:')){out.dataset.state='idle';out.textContent='QR-пакет ТСД';return;}
        if(this.terminal?.role==='phone'&&this.agentAction!=='check'){out.dataset.state='idle';out.textContent='ТСД: код будет передан на ПК';return;}
        const p=previewAgentInput(raw);out.dataset.state=notice?.warning||p.error?'error':p.count?'ok':'idle';
        if(free&&this.agentReady&&this.agentAction==='write'&&!notice?.blocked&&!p.error&&p.count>1&&!this.draftDetached42()){
            const plan=inspectAgentNumbers(raw,this.agentMap,agentIndex(this.agentRows),{ready:true});
            if(plan.missing.length&&plan.missing.length<plan.numbers.length){
                free.textContent='Записать только '+plan.missing.length+' свободных номеров';
                free.hidden=false;
                free.onclick=()=>{
                    if(this.agentAction!=='write'||!this.agentReady||$('m5ScanInput').value.trim()!==raw)return;
                    free.hidden=true;
                    this.submitScanInput();
                };
            }
        }
        const valid=p.count?`${p.count} шт. · ${p.numbers.slice(0,20).join(', ')}${p.count>20?' …':''}`:'';
        out.textContent=notice?.warning?[notice.warning,notice.blocked?'Исправьте список перед отправкой на проверку.':valid].filter(Boolean).join(' · '):p.error?p.error:valid||'Введите номер, список или диапазон (до 200 в диапазоне)';
    }
    rememberAgentRows(rows){
        const stored=read('pg39_visit_history',{});const history=agentSuggestions([],rows,stored);
        // Bounded local visit history, never persist the cloud autocomplete dictionary here.
        for(const key of Object.keys(history))history[key]=history[key].slice(0,200);
        save('pg39_visit_history',history);
    }
    renderAgentSuggestions(){
        const legacy=read('pg34_doctors',[]),saved=read('pg39_visit_history',{}),history={};
        for(const field of ['ФИО','Агент','Препарат'])history[field]=Array.isArray(saved?.[field])?saved[field].slice():[];
        if(Array.isArray(legacy))history['ФИО'].push(...legacy);
        history['Агент'].push(read('pg34_name',''));
        history['Препарат'].push('суприм','плюс',$('pg34Drug').value);
        const suggestions=agentSuggestions(this.agentRegistry,this.agentRows,history);
        for(const [field,id] of [['ФИО','pg34History'],['Агент','pg39Agents'],['Препарат','pg34Drugs']]){
            const fragment=document.createDocumentFragment();for(const value of suggestions[field])fragment.append(option(value,value));$(id).replaceChildren(fragment);
        }
    }
    setupVisitWizard(){
        if(this.visitWizard)return;
        const body=$('winScanner').querySelector('.m5-scanner-body');
        const head=el('section'),title=el('h2'),note=el('p'),steps=el('nav'),foot=el('footer');
        head.className='visit-head';foot.className='visit-foot';
        title.tabIndex=-1;
        steps.setAttribute('aria-label','Этапы визита');
        head.append(steps,title,note);
        const cloud=el('p');cloud.setAttribute('role','status');
        head.append(cloud);
        const refreshStatus=()=>{cloud.textContent=body.dataset.visitStep==='1'?$('pg34CloudStatus').textContent:'';};
        const labels=['Таблица','Визит','Сканер'];
        const add=(parent,label,fn)=>{
            const b=el('button',label);b.type='button';b.onclick=fn;parent.append(b);return b;
        };
        let current=0;
        const show=index=>{
            if(index!==2&&this.camera?.phase!=='idle')this.stopCamera();
            current=index;
            body.dataset.visitStep=String(index+1);refreshStatus();
            [...steps.children].forEach((b,i)=>{
                b.setAttribute('aria-current',i===index?'step':'false');
                b.disabled=i>index;
            });
            title.textContent=['Выберите Google Таблицу','Заполните данные визита','Проверьте номер'][index];
            note.textContent=[
                'Выберите сохранённую таблицу или подключите новую. Для проверки нужен загруженный реестр.',
                'Укажите агента, врача и препарат. Эти данные попадут в ведомость.',
                'Сканируйте QR или введите номер. После проверки отправьте ведомость в таблицу.'
            ][index];
            $('pg38Settings').open=index===0&&!this.agentReady;
            next.hidden=index===2;
            next.textContent=index===0?'К визиту →':'К сканеру →';
            back.hidden=!index;
            back.textContent=index===2?'← Изменить визит':'← Выбрать таблицу';
            body.scrollTop=0;if(index>0)title.focus({preventScroll:true});
        };
        labels.forEach((name,i)=>add(steps,(i+1)+' · '+name,()=>show(i)));
        const back=add(foot,'',()=>show(current-1));
        const next=add(foot,'',()=>show(current+1));
        next.className='visit-next';
        const expand=add(foot,'Расширенный режим',()=>{
            delete body.dataset.visitStep;
            document.body.classList.remove('pg50-visit');
            this.exitAgentDirect();
            restore.hidden=false;
        });
        expand.className='visit-link';
        const restore=add(body.querySelector('.pg34-modes'),'К шагам визита',()=>{
            this.setAgentMode('agent');
            if(this.agentMode!=='agent')return;
            document.body.classList.add('pg34-direct','pg50-visit');
            $('pg34Exit').hidden=false;
            restore.hidden=true;
            const url=new URL(location.href);
            url.searchParams.set('mode','agent');
            history.replaceState(null,'',url);
            show(current);
        });
        restore.hidden=true;
        body.prepend(head);body.append(foot);
        this.visitWizard={show,refreshStatus};
        document.body.classList.add('pg50-visit');
        show(0);
    }
    launchAgentDirect(){
        const q=new URLSearchParams(location.search),code=q.get('tsd')??q.get('terminal');
        if(['agent','simple'].includes(q.get('mode'))||code!==null){this.setAgentMode(['agent','simple'].includes(q.get('mode'))?'agent':'pharmacy');this.app.openApp('winScanner');document.body.classList.add('pg34-direct');$('pg34Exit').hidden=false;}
        if(code===null&&['agent','simple'].includes(q.get('mode')))this.setupVisitWizard();
        if(code!==null){$('pg34Code').value=code;const key=window.__pg36TsdKey??new URLSearchParams(location.hash.slice(1)).get('tsdkey');delete window.__pg36TsdKey;if(key)$('pg36SessionKey').value=key;if(q.has('relay')){$('pg36Transport').value='https';$('pg36RelayURL').value=q.get('relay');}else{$('pg36Transport').value='wss';$('pg34Signal').value=q.get('signal')||'';}$('pg34Terminal').showModal();if(/^\d{6}$/.test(code))void this.startTerminal('phone').then(()=>{if(this.terminal.https){this.keepTerminal=true;$('pg34Terminal').close();}}).catch(e=>this.terminalStatus(e.message));}
    }
    exitAgentDirect(){document.body.classList.remove('pg50-visit');this.terminal?.close();document.body.classList.remove('pg34-direct');$('pg34Exit').hidden=true;const u=new URL(location.href);for(const key of ['mode','terminal','tsd','relay','signal','sheet','tab'])u.searchParams.delete(key);const f=new URLSearchParams(u.hash.slice(1));if(f.has('tsdkey')){f.delete('tsdkey');u.hash=f.toString();}history.replaceState(null,'',u);this.app.openApp('winScanner');}
    agentVisit(){return {agent:$('pg34Name').value,doctor:capitalizeDoctor($('pg34Doctor').value),drug:$('pg34Drug').value,bonus:$('pg34Bonus').value,comments:$('pg34Comments').value};}
    showAgentResult(state,title,detail,feedback=true){const r=$('pg34Result');r.hidden=false;r.dataset.state=state;const toggle=el('button','⛶ На весь экран');toggle.type='button';toggle.onclick=()=>{const expanded=r.classList.toggle('pg34-result-expanded');toggle.textContent=expanded?'Продолжить сканирование':'⛶ На весь экран';};r.classList.remove('pg34-result-expanded');r.replaceChildren(el('strong',title),el('small',detail),toggle);if(feedback){this.app.crossPlatform?.playSound(state==='found'?'error':'success');try{navigator.vibrate?.(state==='found'?[100,50,100]:70);}catch{}} }
    saveAgentVisit(){try{sessionStorage.setItem('pg38_visit_drug',$('pg34Drug').value);sessionStorage.setItem('pg38_visit_bonus',$('pg34Bonus').value);}catch{}}
    focusAgentNumber(alert=true){const input=$('m5ScanInput');input.scrollIntoView({block:'center',behavior:'auto'});try{input.focus({preventScroll:true});}catch{input.focus();}if(alert){input.classList.add('pg38-focus');clearTimeout(this.agentFocusTimer);this.agentFocusTimer=setTimeout(()=>input.classList.remove('pg38-focus'),2000);try{navigator.vibrate?.(70);}catch{}}}
    renderAgentCache(){const info=agentCacheInfo(this.agentCacheAt,this.agentRegistry?.length||0);const node=$('pg38Cache');if(!node)return;node.textContent=info.text;node.dataset.stale=String(info.stale);if(this.app?.studio?.adaptiveInitialized)this.app.studio.syncScannerSettings();this.renderCloudViewer42?.();}
    async markAgentWrite(key){this.assertDraftSource42?.();if(key!==this.agentSourceKey())throw Error('Источник изменён.');await agentStore('pg38_uncertain',key);this.agentWriteGuard=key;this.renderAgent();}
    async sendAgentOnce(){this.assertDraftSource42?.();if(this.agentAction==='check')throw Error('Только проверка: отправка отключена');if(this.agentPushInFlight||this.agentLoginBusy)return;this.agentPushInFlight=true;const source=this.agentSourceKey(),revision=this.agentSourceRevision;$('pg34Push').disabled=$('pg38Send').disabled=true;try{return await this.agentExclusive(async()=>{if(source!==this.agentSourceKey()||revision!==this.agentSourceRevision)throw Error('Источник изменён. Проверьте таблицу и повторите отправку.');const rows=this.agentRows;const qty=rows.reduce((n,r)=>n+agentNumbers(r['Номер']).length,0),sum=rows.reduce((n,r)=>n+agentBonus(r['Бонус']),0),dupes=rows.reduce((n,r)=>n+agentConflicts(r,this.agentMap).length,0);if(!rows.length)throw Error('Ведомость пуста');if(!await this.confirm(`Перед отправкой: ${qty} упаковок · ${sum.toLocaleString('ru-RU')} ₽ (бонус на строку) · ${this.agentReady?dupes:'неизвестно'} дублей в снимке. Серверный реестр будет проверен перед записью. Отправить?`))return;if(source!==this.agentSourceKey()||revision!==this.agentSourceRevision||rows!==this.agentRows)throw Error('Ведомость или источник изменены; повторите отправку.');this.clearUndo41();return this.pushAgentCloud();});}catch(e){this.renderAgent();throw e;}finally{this.agentPushInFlight=false;$('pg34Push').disabled=$('pg38Send').disabled=Boolean(this.agentLoginBusy||this.agentAction==='check');}}
    async scanAgent(value,visit=this.agentVisit(),group=$('pg34Group').checked,action=this.agentAction,expectedSource=null,expectedRevision=this.agentSourceRevision,expectedGeneration=this.generation){
        await this.agentRestore;if(expectedSource!==null&&(this.agentMode!=='agent'||expectedSource!==this.agentSourceKey()||expectedRevision!==this.agentSourceRevision||expectedGeneration!==this.generation))throw Error('Роль или источник изменены; повторите сканирование.');if(this.agentStorageFailed)throw Error('Локальное хранилище не восстановлено');if(this.agentBusy)throw Error('Дождитесь синхронизации');
        // A queued check remains a check, even if the user switches back before processing.
        const check=action==='check'||this.agentAction==='check';if(!check)this.assertDraftSource42?.();const detached=this.draftDetached42?.();let plan;
        try{plan=planAgentInput(value,{registry:this.agentMap,rows:detached?[]:this.agentRows,ready:this.agentReady,action:check?'check':'write',visit,group:group&&!this.agentWriteGuard});}
        catch(e){if(e.code==='AGENT_NUMBER_REQUIRED'&& /^https?:\/\//i.test(cleanAgentCode(value))){if(this.camera.phase!=='idle')this.stopCamera();this.setAgentInputMode('manual');this.showAgentResult('unknown','⚠ Введите номер со стикера',e.message,false);this.focusAgentNumber();}throw e;}
        const {found,duplicates,missing,unknown,added}=plan;
        if(added.length){
            this.agentScanInFlight=true;
            try{await this.persistDraft42(plan.rows);this.agentRows=plan.rows;this.saveAgentVisit();this.rememberAgentRows(this.agentRows);this.app?.habits?.recordVisit?.(visit);const legacy=read('pg34_doctors',[]);save('pg34_doctors',[...new Set([visit.doctor.trim(),...(Array.isArray(legacy)?legacy:[])])].slice(0,200));this.renderAgent();}
            finally{this.agentScanInFlight=false;}
        }
        const details=[];
        if(found.length)details.push('✅ ПРОВЕДЕНО: '+found.map(({number,hits})=>number+' · '+hits.map(h=>'строка '+h.index+': '+AGENT_COLUMNS.filter(k=>k!=='Номер').map(k=>k+': '+display(h.row[k])).join(' · ')).join(' / ')).join('\n'));
        if(missing.length)details.push('⛔ НЕ ПРОВЕДЕНО по снимку: '+missing.join(', ')+(check?' · без записи':' · добавлено в ведомость'));
        if(duplicates.length)details.push((this.agentReady?'⛔ НЕ ПРОВЕДЕНО по снимку; ':'⚠ Статус в облаке неизвестен; ')+'уже в локальной ведомости, повтор не добавлен: '+duplicates.join(', '));
        if(unknown.length)details.push('⚠ Реестр не загружен, статус неизвестен: '+unknown.join(', ')+'. Обновите из таблицы; новые строки не добавлены.');
        if(check)details.push('🔍 Только проверка · ведомость не изменена.');
        if(this.agentReady&&agentCacheInfo(this.agentCacheAt,this.agentRegistry.length).stale)details.push('⚠ Снимок старше 4 часов. Перед отправкой обновите реестр.');
        const notConducted=missing.length+(this.agentReady?duplicates.length:0);
        const mixed=found.length&&(notConducted||unknown.length);
        const state=mixed?'mixed':found.length?'found':notConducted?'new':'unknown';
        const title=mixed?'ℹ Результаты проверки: '+found.length+' проведено / '+notConducted+' не проведено':found.length?'✅ ПРОВЕДЕНО':notConducted?'⛔ НЕ ПРОВЕДЕНО':unknown.length?'⚠ Реестр не проверен':'⚠ Уже в ведомости';
        this.showAgentResult(state,title,details.join('\n'));
        if(!check&&unknown.length){const error=Error('Реестр не загружен. Сначала обновите из таблицы.');error.code='AGENT_REGISTRY_REQUIRED';throw error;}
        return plan;
    }
    async editAgentRow(row,key,value){return this.agentExclusive(async()=>{if(this.agentAction==='check')throw Error('Только проверка: редактирование отключено');const i=this.agentRows.indexOf(row);if(i<0)throw Error('Строка изменилась. Повторите редактирование.');if(this.agentWriteGuard)throw Error('Сначала сверка с таблицей после отправки');const v=key==='Бонус'?agentBonus(value):key==='ФИО'?capitalizeDoctor(value):String(value).trim();if(key!=='Комментарии'&&key!=='Бонус'&&!v)throw Error('Поле не может быть пустым');if(String(v).length>20000)throw Error('Слишком длинное значение');const next=this.agentRows.map((r,j)=>j===i?{...r,[key]:v}:r);await this.persistDraft42(next);this.agentRows=next;this.rememberAgentRows(next);this.renderAgent();});}
    async removeAgentRowDuplicates(row){return this.agentExclusive(async()=>{if(this.agentAction==='check')throw Error('Только проверка: изменение ведомости отключено');const i=this.agentRows.indexOf(row);if(i<0||!this.agentReady||this.agentWriteGuard||this.draftDetached42?.())throw Error('Сначала обновите реестр');if(agentCacheInfo(this.agentCacheAt,this.agentRegistry.length).stale||this.agentCacheKind==='локальный файл')throw Error('Сначала обновите облачный реестр: снимок устарел или загружен из файла');const hits=agentConflicts(row,this.agentMap);if(!hits.length)return;if(!await this.confirm('Убрать уже проведённые номера '+hits.join(', ')+'? Бонус остаётся на строку; проверьте его сумму.'))return;const replacement=removeAgentConflicts(row,this.agentMap);const next=this.agentRows.flatMap((r,j)=>j!==i?[r]:replacement?[replacement]:[]);await this.persistDraft42(next);this.agentRows=next;this.renderAgent();});}
    clearUndo41(){clearTimeout(this.undoTimer41);this.undoEntry41=null;if($('pg41Undo'))$('pg41Undo').hidden=true;}
    offerUndo41(row,index){this.clearUndo41();const entry={row:structuredClone(row),index,until:Date.now()+5000,source:this.agentSourceKey(),revision:this.agentSourceRevision};this.undoEntry41=entry;$('pg41Undo').hidden=false;$('pg41UndoButton').onclick=()=>{if(this.undoEntry41!==entry||Date.now()>entry.until)return;this.clearUndo41();void this.agentExclusive(async()=>{if(this.agentAction==='check'||this.agentWriteGuard||entry.source!==this.agentSourceKey()||entry.revision!==this.agentSourceRevision)throw Error('Отмена недоступна: режим или источник изменён');const ns=agentNumbers(entry.row['Номер']),index=agentIndex(this.agentRows);if(ns.some(n=>index.has(n)||this.agentMap.has(n)))throw Error('Отмена невозможна: номер уже проведён или добавлен');const next=[...this.agentRows];next.splice(Math.min(entry.index,next.length),0,entry.row);await this.persistDraft42(next);this.agentRows=next;this.renderAgent();}).catch(e=>this.agentStatus(e.message,true));};this.undoTimer41=setTimeout(()=>this.clearUndo41(),5000);}
    renderAgent(){
        const body=$('pg34Rows');body.replaceChildren();let conflicts=0;
        const detached=this.draftDetached42?.();this.agentRows.forEach(row=>{const tr=el('tr'),hits=this.agentReady&&!detached?agentConflicts(row,this.agentMap):[];conflicts+=hits.length;
            for(const k of AGENT_COLUMNS){const td=el('td');td.dataset.pg40Label=k;if(['Препарат','Бонус','ФИО','Комментарии'].includes(k)){const input=el('input');input.type='text';input.value=row[k]??'';input.setAttribute('aria-label',k+' · '+row['Номер']);if(k==='Бонус')input.inputMode='decimal';if(k==='ФИО')input.setAttribute('list','pg34History');if(k==='Препарат')input.setAttribute('list','pg34Drugs');input.disabled=Boolean(this.agentWriteGuard||this.agentAction==='check'||this.draftDetached42?.());input.addEventListener('change',()=>{void this.editAgentRow(row,k,input.value).catch(e=>{input.value=row[k]??'';this.agentStatus(e.message,true);});});td.append(input);}else if(k==='Номер'){agentNumbers(row[k]).forEach((n,j)=>{if(j)td.append(document.createTextNode(', '));const span=el('span',n);if(hits.includes(n)){span.className='pg38-duplicate';span.title='Номер уже проведён';}td.append(span);});}else td.textContent=row[k];tr.append(td);}
            const td=el('td'),b=el('button','Удалить');td.dataset.pg40Label='Действия';b.type='button';b.disabled=Boolean(this.agentWriteGuard||this.agentAction==='check'||this.draftDetached42?.());b.onclick=()=>void this.agentExclusive(async()=>{if(this.agentAction==='check')throw Error('Только проверка: удаление отключено');if(this.agentWriteGuard)throw Error('Сначала сверка с таблицей');const index=this.agentRows.indexOf(row);if(index<0)return;const next=this.agentRows.filter(r=>r!==row);await this.persistDraft42(next);this.agentRows=next;this.renderAgent();this.offerUndo41(row,index);}).catch(e=>this.agentStatus(e.message,true));td.append(b);if(hits.length){const trim=el('button','Убрать дубли из группы');trim.type='button';trim.disabled=Boolean(this.agentWriteGuard||this.agentAction==='check'||this.draftDetached42?.());trim.onclick=()=>void this.removeAgentRowDuplicates(row).catch(e=>this.agentStatus(e.message,true));td.append(trim);}tr.append(td);body.append(tr);
        });
        const count=this.agentRows.reduce((n,r)=>n+agentNumbers(r['Номер']).length,0);$('pg34Count').textContent=`${count} шт. / ${this.agentRows.length} строк`;$('pg38Send').textContent='☁ Отправить ('+count+')';const notice=$('pg38ConflictStatus');notice.hidden=!conflicts&&!this.agentWriteGuard&&!detached;notice.textContent=detached?'⚠ Ведомость принадлежит другому источнику. Восстановите черновик или явно привяжите его перед отправкой.':this.agentWriteGuard?'⚠ Отправка не сверена: сначала обновите прежний реестр.':conflicts?'⚠ Дубли: '+conflicts+' номеров. Уберите их из группы после сверки.':'';
        window.removeEventListener('beforeunload',this.agentBeforeUnload);if(this.agentRows.length||this.agentPushInFlight)window.addEventListener('beforeunload',this.agentBeforeUnload);
        this.renderAgentSuggestions();this.renderAgentCache();this.app.studio?.updateStatus41?.();this.renderSavedSheets42?.();this.renderCloudViewer42?.();
    }
    // 2026.4.2 — one directory and one active snapshot across both settings surfaces.
    initSheetManager42(){
        if(this.sheetManager42Ready)return;this.sheetManager42Ready=true;
        const stored=read(SAVED_SHEETS_KEY,null);this.savedSheets42=normalizeSavedSheets42(stored);if(stored!==null)this.saveSheetDirectory42();this.agentParked42=[];this.agentDraftSource42=null;this.cloudPage42=0;
        const fail=e=>{this.agentStatus(e.message,true);$('pg42SettingsStatus').textContent=e.message;};
        const action=fn=>{void this.cloudExclusive42(fn).catch(fail);};
        for(const id of ['pg42ScannerSelect','pg42SettingsSelect'])$(id).addEventListener('change',()=>{const key=$(id).value;const entry=this.savedSheets42.find(x=>x.id===key);this.renderSavedSheets42();if(entry)action(()=>this.selectSavedSheet42(entry));});
        for(const id of ['pg42ScannerRefresh','pg42SettingsRefresh','pg42ViewerRefresh'])$(id).addEventListener('click',()=>action(()=>this.refreshAgentCloud()));
        for(const id of ['pg42ScannerCreate','pg42SettingsCreate'])$(id).addEventListener('click',()=>action(()=>this.createSavedSheet42()));
        $('pg42RestoreDraft').addEventListener('click',()=>action(async()=>{if(this.agentWriteGuard)throw Error('Сначала сверка с прежним реестром.');const key=this.agentSourceKey();if(!await this.confirm('Сохранить текущую ведомость за её исходной таблицей и восстановить черновик выбранного источника?'))return;await this.activateDraft42(key);this.renderAgent();}));
        $('pg42RebindDraft').addEventListener('click',()=>action(async()=>{if(!this.draftDetached42())return;if(this.agentWriteGuard)throw Error('Сначала сверка с прежним реестром.');const key=this.agentSourceKey();if(key.startsWith('["google-invalid"'))throw Error('Укажите действительную таблицу.');if(this.agentParked42.some(([k,rs])=>k===key&&rs.length))throw Error('У этого источника уже есть черновик. Сначала восстановите его либо экспортируйте текущий.');if(!await this.confirm('Перенести текущую ведомость в другой источник? Это изменит таблицу назначения всех её строк. Проверьте назначение и дубли перед отправкой.'))return;await agentStore('pending',this.agentRows,undefined,{pg42_pending_source:key,pg42_parked:this.agentParked42});this.agentDraftSource42=key;this.renderAgent();}));
        $('pg42CloudSearch').addEventListener('input',()=>{this.cloudPage42=0;this.renderCloudViewer42();});$('pg42CloudViewer').addEventListener('toggle',()=>this.renderCloudViewer42());
        $('pg42CloudPrev').onclick=()=>{this.cloudPage42=Math.max(0,this.cloudPage42-1);this.renderCloudViewer42();};$('pg42CloudNext').onclick=()=>{this.cloudPage42++;this.renderCloudViewer42();};
        const d=$('pg42EditDialog');$('pg42EditCancel').onclick=()=>{if(!this.cloudBusy42)d.close();};d.addEventListener('cancel',e=>{if(this.cloudBusy42)e.preventDefault();});d.addEventListener('close',()=>{this.cloudEdit42=null;});
        $('pg42EditForm').addEventListener('submit',e=>{e.preventDefault();if(!this.cloudEdit42||this.cloudBusy42)return;const ctx=this.cloudEdit42,changes={'Препарат':$('pg42EditDrug').value,'Бонус':$('pg42EditBonus').value,'ФИО':$('pg42EditDoctor').value,'Комментарии':$('pg42EditComments').value};$('pg42EditStatus').textContent='Проверяем исходную строку…';void this.cloudExclusive42(()=>this.saveCloudRow42(ctx,changes)).then(()=>{if(d.open)d.close();}).catch(error=>{if(d.open)$('pg42EditStatus').textContent=error.message;fail(error);});});
        this.renderSavedSheets42();
    }
    async cloudExclusive42(fn){if(this.cloudBusy42||this.agentBusy||this.agentScanInFlight||this.agentPushInFlight||this.agentLoginBusy)throw Error('Дождитесь завершения текущей операции.');this.cloudBusy42=true;this.renderSavedSheets42();try{return await this.agentExclusive(fn);}finally{this.cloudBusy42=false;this.renderSavedSheets42();this.renderCloudViewer42();}}
    draftDetached42(){return Boolean(this.agentRows?.length&&this.agentDraftSource42&&this.agentDraftSource42!==this.agentSourceKey());}
    assertDraftSource42(){if(this.draftDetached42())throw Error('Ведомость принадлежит другому источнику. Восстановите его черновик или явно перенесите строки.');}
    async persistDraft42(rows){this.assertDraftSource42();const owner=rows.length?(this.agentDraftSource42||this.agentSourceKey()):null;if(this.agentParked42?.some(([k,r])=>k===owner&&r.length))throw Error('У этого источника есть отложенная ведомость. Сначала восстановите её.');await agentStore('pending',rows,undefined,{pg42_pending_source:owner,pg42_parked:this.agentParked42||[]});this.agentDraftSource42=owner;}
    async activateDraft42(target){const plan=planDraftSwitch42(this.agentRows,this.agentDraftSource42||this.agentSourceKey(),this.agentParked42||[],target);await agentStore('pending',plan.rows,undefined,{pg42_pending_source:plan.owner,pg42_parked:plan.parked});this.agentRows=plan.rows;this.agentDraftSource42=plan.owner;this.agentParked42=plan.parked;this.clearUndo41();}
    saveSheetDirectory42(){try{localStorage.setItem(SAVED_SHEETS_KEY,JSON.stringify(this.savedSheets42));this.sheetStorageFailed42=false;}catch{this.sheetStorageFailed42=true;}}
    resetSavedAccess42(){this.cloudVerifiedKey42=null;if(!this.savedSheets42)return;this.savedSheets42=this.savedSheets42.map(x=>({...x,accessStatus:'unknown'}));this.saveSheetDirectory42();this.renderSavedSheets42();}
    observeSheet42(target,event,error,details={}){
        if(!this.savedSheets42)return;const old=this.savedSheets42.find(x=>x.id===target.key);
        if(!old&&!['read','write','created'].includes(event)&&sheetAccessAfter42('unknown',event,error)==='unknown')return;
        const next=savedSheetEntry42({spreadsheetId:target.id,sheetName:target.sheet,title:details.title||old?.title||target.id,accessStatus:sheetAccessAfter42(old?.accessStatus,event,error),rowCount:details.rowCount??old?.rowCount??0,updatedAt:Date.now()});if(!next)return;
        this.savedSheets42=[next,...this.savedSheets42.filter(x=>x.id!==next.id)];this.saveSheetDirectory42();this.renderSavedSheets42();
    }
    async handleSheetError42(target,error){
        this.observeSheet42(target,error.uncertainWrite?'write-error':'error',error);
        this.cloudVerifiedKey42=null;
        if(error.httpStatus===401||error.httpStatus===404||(!error.uncertainWrite&&error.permissionDenied)){
            if(this.agentSourceKey()===target.key)this.invalidateAgentRegistry('Доступ к реестру изменился.');
            // Do not show a stale private snapshot on reload after explicit revocation/404.
            const cached=await agentStore('registry');if(cached?.key===target.key)await agentStore('registry',null);
        }
        this.renderCloudViewer42?.();
    }
    renderSavedSheets42(){
        if(!this.sheetManager42Ready||!$('pg42ScannerSelect'))return;
        const busy=Boolean(this.cloudBusy42||this.agentBusy||this.agentLoginBusy||this.agentPushInFlight||this.agentStorageFailed),key=this.agentSourceKey(),selected=this.savedSheets42.find(x=>x.id===key),connected=Boolean(this.googleAgent?.connected);
        $('pg42ScannerSheets').hidden=this.agentMode!=='agent';
        for(const prefix of ['Scanner','Settings']){
            const select=$('pg42'+prefix+'Select'),access=$('pg42'+prefix+'Access'),placeholder=this.agentConnection()==='script'?'Apps Script / CSV — другой источник':selected?'Выберите таблицу':'Текущая таблица ещё не сохранена';
            const optionsKey=JSON.stringify([placeholder,this.savedSheets42.map(x=>[x.id,x.title,x.sheetName,x.accessStatus,x.rowCount])]);
            if(select.dataset.optionsKey!==optionsKey){select.replaceChildren(option('',placeholder));for(const sheet of this.savedSheets42){const status=SHEET_ACCESS42[sheet.accessStatus],mark=status.split(' ')[0],label=`${mark} ${sheet.title} / ${sheet.sheetName} · ${status.slice(mark.length+1)} · ${sheet.rowCount} строк`;select.append(option(sheet.id,label));}select.dataset.optionsKey=optionsKey;}
            if(select.value!==(selected?.id||''))select.value=selected?.id||'';select.disabled=busy;access.dataset.access=selected?.accessStatus||'unknown';access.textContent=(selected?SHEET_ACCESS42[selected.accessStatus]:'⚪ Доступ не проверен')+(selected?.updatedAt?' · '+new Date(selected.updatedAt).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'')+(!connected&&selected?' · нужен вход для проверки':'')+(this.sheetStorageFailed42?' · список не сохранён на устройстве':'');
            $('pg42'+prefix+'Refresh').disabled=busy;$('pg42'+prefix+'Create').disabled=busy;const link=$('pg42'+prefix+'Open');let sheetId;try{if(this.agentConnection()==='google')sheetId=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value).id;}catch{}link.hidden=!sheetId;if(sheetId)link.href=sheetURL42(sheetId);else link.removeAttribute('href');
            const drafts=$('pg42'+prefix+'Drafts'),parked=(this.agentParked42||[]).reduce((n,[,rs])=>n+rs.length,0),detached=this.draftDetached42();drafts.hidden=!parked&&!detached;drafts.textContent=(parked?`Сохранено в отложенных ведомостях: ${parked} строк. При выборе прежней таблицы её черновик восстановится. `:'')+(detached?'Текущая ведомость привязана к другому источнику; отправка блокируется.':'');
        }
        const parkedHere=(this.agentParked42||[]).some(([k,rs])=>k===key&&rs.length);$('pg42RestoreDraft').hidden=!parkedHere&&!this.draftDetached42();$('pg42RestoreDraft').disabled=busy||Boolean(this.agentWriteGuard);$('pg42RebindDraft').hidden=!this.draftDetached42();$('pg42RebindDraft').disabled=busy||Boolean(this.agentWriteGuard);$('pg42ViewerRefresh').disabled=busy;
        for(const id of ['pg42EditSave','pg42EditCancel'])$(id).disabled=busy;
    }
    async selectSavedSheet42(entry,confirmed=false){
        const target=googleSheetTarget(sheetURL42(entry.spreadsheetId),entry.sheetName),current=this.agentSourceKey();
        if(this.agentWriteGuard&&this.agentWriteGuard!==target.key)throw Error('Сначала обновите прежний реестр после неопределённой записи.');
        const switching=target.key!==current||this.draftDetached42()||(this.agentParked42||[]).some(([k])=>k===target.key);
        if(switching){if(!confirmed&&this.agentRows.length&&!await this.confirm(`В текущей ведомости ${this.agentRows.length} неотправленных строк. Сохранить их за исходной таблицей и открыть «${entry.title} / ${target.sheet}»?`))return;await this.activateDraft42(target.key);this.stopCamera();this.clearUndo41();this.cloudPage42=0;$('pg42CloudSearch').value='';$('pg34URL').value=sheetURL42(target.id);$('pg37Sheet').value=target.sheet;$('pg37Connection').value='google';save('pg34_url',$('pg34URL').value);save('pg37_sheet',target.sheet);$('pg37Connection').dispatchEvent(new Event('change'));}
        $('pg42SettingsStatus').textContent='Выбрана таблица «'+entry.title+'».';await this.refreshAgentCloud();$('pg42SettingsStatus').textContent='Реестр «'+entry.title+'» обновлён.';
    }
    async createSavedSheet42(){
        if(this.agentAction==='check'&&this.agentMode==='agent')throw Error('Только проверка: переключитесь в режим записи для создания таблицы.');if(this.agentWriteGuard)throw Error('Сначала обновите прежний реестр после неопределённой записи.');await this.googleAgent.ensureAccess();
        const message='Будет создан новый файл Google Таблиц с вкладкой Лист1 и восьмью заголовками.'+(this.agentRows.length?' Текущие '+this.agentRows.length+' неотправленных строк сохранятся за исходной таблицей.':'');
        const response=this.app.studio?.dialogs?await this.app.studio.dialogs.ask({title:'Создать новую таблицу на Google Диске',message,fields:[{name:'title',label:'Название таблицы',value:'Реестр агента '+new Date().toLocaleDateString('ru-RU')}],submit:'Создать и открыть'}):{title:globalThis.prompt(message,'Реестр агента')};if(!response||response.title==null)return;
        let data;try{data=await this.googleAgent.create(response.title,{onCreated:({target,title})=>{this.observeSheet42(target,'created',null,{title,rowCount:0});$('pg42SettingsStatus').textContent='Файл создан: '+title+'. Записываем заголовки…';}});}catch(e){if(e.createdTarget)this.observeSheet42(e.createdTarget,e.permissionDenied?'write-error':'created',e);throw e;}
        this.observeSheet42(data.target,'write',null,{title:data.title,rowCount:data.rows.length});const entry=this.savedSheets42.find(x=>x.id===data.target.key);await this.selectSavedSheet42(entry,true);$('pg42SettingsStatus').textContent='Создана и подключена таблица «'+data.title+'».';
    }
    canEditCloud42(){const current=this.savedSheets42?.find(x=>x.id===this.agentSourceKey());return Boolean(this.agentMode==='agent'&&this.agentAction!=='check'&&this.agentConnection()==='google'&&this.agentReady&&this.cloudVerifiedKey42===this.agentSourceKey()&&this.googleAgent?.connected&&current?.accessStatus!=='readonly'&&current?.accessStatus!=='denied'&&!this.agentWriteGuard&&!this.draftDetached42()&&!this.agentStorageFailed&&this.agentCacheKind!=='локальный файл');}
    renderCloudViewer42(){
        const root=$('pg42CloudViewer');if(!this.sheetManager42Ready||!root)return;
        const ready=this.agentReady,rows=ready?this.agentRegistry:(this.cloudEmpty42??=[]),editable=this.canEditCloud42(),busy=Boolean(this.agentBusy||this.cloudBusy42||this.agentLoginBusy||this.agentPushInFlight),source=this.agentSourceKey();
        if(this.cloudSummaryRows42!==rows||this.cloudSummarySource42!==source||!this.cloudSummary42){this.cloudSummaryRows42=rows;this.cloudSummarySource42=source;this.cloudSummary42=summarizeCloudRows42(rows);this.cloudPage42=0;}
        const total=this.cloudSummary42,fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});$('pg42TotalPackages').textContent=ready?fmt(total.packages):'—';$('pg42TotalBonus').textContent=ready?fmt(total.bonus):'—';$('pg42UniquePackages').textContent=ready?fmt(total.unique):'—';
        $('pg42ViewerStatus').textContent=ready?`${agentCacheInfo(this.agentCacheAt,rows.length).text} · ${this.agentCacheKind||'снимок'}. `+(editable?'Редактирование через Google OAuth доступно; права записи подтвердятся при сохранении.':'Просмотр. Для редактирования нужен актуальный Google OAuth, доступ на запись и режим записи.')+(total.invalidBonus?' ⚠ Неверный бонус в '+total.invalidBonus+' строках; эти суммы не учтены.':'')+(total.quantityMismatch?' ⚠ Кол-во отличается от числа номеров в '+total.quantityMismatch+' строках.':''):'Снимок не загружен. Нажмите «Обновить из таблицы».';
        if(!root.open){this.cloudRendered42=null;return;}
        const q=$('pg42CloudSearch').value,renderKey=JSON.stringify([source,ready,editable,busy,this.cloudPage42,q]);if(this.cloudRendered42?.rows===rows&&this.cloudRendered42.key===renderKey)return;this.cloudRendered42={rows,key:renderKey};
        const totals=$('pg42AgentTotals');totals.replaceChildren();for(const a of total.agents){const item=el('div');item.className='pg42-agent-total';item.append(el('strong',a.name),el('span',`${fmt(a.packages)} шт. · ${fmt(a.bonus)} ₽`));totals.append(item);}
        const filtered=filterCloudRows42(rows,q,this.agentMap),size=25,pages=Math.max(1,Math.ceil(filtered.length/size));this.cloudPage42=Math.max(0,Math.min(this.cloudPage42||0,pages-1));const offset=this.cloudPage42*size,body=$('pg42CloudRows');body.replaceChildren();
        const cell=(label,value)=>{const td=el('td',value);td.dataset.label=label;return td;};
        for(const r of filtered.slice(offset,offset+size)){const tr=el('tr');tr.append(cell('Строка',r._sourceRow??'—'));for(const k of AGENT_COLUMNS)tr.append(cell(k,display(r[k])));const td=cell('Действия',''),b=el('button','✎ Изменить');b.type='button';b.disabled=!editable||busy||!Number.isSafeInteger(r._sourceRow);b.title=b.disabled?'Для редактирования обновите реестр через Google и проверьте доступ.':'Изменить строку '+r._sourceRow;b.onclick=()=>this.openCloudEdit42(r);td.append(b);tr.append(td);body.append(tr);}
        if(!filtered.length){const tr=el('tr'),td=el('td',ready?'Нет подходящих записей.':'Сначала загрузите реестр.');td.colSpan=10;tr.append(td);body.append(tr);}$('pg42CloudPage').textContent=filtered.length?`${offset+1}–${Math.min(offset+size,filtered.length)} из ${filtered.length} · стр. ${this.cloudPage42+1}/${pages}`:'Нет записей';$('pg42CloudPrev').disabled=this.cloudPage42===0;$('pg42CloudNext').disabled=this.cloudPage42>=pages-1;
    }
    openCloudEdit42(row){if(!this.canEditCloud42()||this.agentBusy||this.cloudBusy42)return;this.stopCamera();this.cloudEdit42={row:structuredClone(row),key:this.agentSourceKey(),revision:this.agentSourceRevision,session:this.googleAgent.sessionVersion};$('pg42EditIdentity').textContent=`Строка ${row._sourceRow} · Номер ${row['Номер']} · Агент ${row['Агент']} · ${row['Дата']}`;$('pg42EditDrug').value=row['Препарат']??'';$('pg42EditBonus').value=row['Бонус']??'';$('pg42EditDoctor').value=row['ФИО']??'';$('pg42EditComments').value=row['Комментарии']??'';$('pg42EditStatus').textContent='';$('pg42EditDialog').showModal();}
    async saveCloudRow42(ctx,changes){
        if(!this.canEditCloud42()||ctx.key!==this.agentSourceKey()||ctx.revision!==this.agentSourceRevision||(ctx.session!==undefined&&ctx.session!==this.googleAgent.sessionVersion))throw Error('Источник или доступ изменён. Закройте редактор и обновите реестр.');
        const target=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);let result;
        try{result=await this.googleAgent.updateAgentRow(target,ctx.row,changes,{beforeWrite:()=>{if(!this.canEditCloud42()||ctx.key!==this.agentSourceKey()||ctx.revision!==this.agentSourceRevision||(ctx.session!==undefined&&ctx.session!==this.googleAgent.sessionVersion))throw Error('Источник или доступ изменён.');return this.markAgentWrite(ctx.key);}});}catch(e){await this.handleSheetError42(target,e);throw e;}
        if(result.changed)this.observeSheet42(target,'write',null,{rowCount:result.rows?.length});if(result.rows){await this.installAgentRegistry(result.rows,ctx.key);this.cloudVerifiedKey42=ctx.key;if(result.changed){await agentStore('pg38_uncertain',null);this.agentWriteGuard=null;}this.renderAgent();}else{this.invalidateAgentRegistry('Изменение подтверждено, но снимок не обновлён.');}
        this.agentStatus(result.refreshError?'Изменение сохранено. Обновите реестр: '+result.refreshError:result.changed?'Облачная строка обновлена.':'Изменений нет.',Boolean(result.refreshError));
    }
    async acquireAgentWake(){if(!navigator.wakeLock?.request||this.agentWake||this.agentWakePending||document.hidden||this.agentMode!=='agent'||this.camera.phase!=='running')return;this.agentWakePending=true;try{const lock=await navigator.wakeLock.request('screen');if(document.hidden||this.camera.phase!=='running'||this.agentMode!=='agent'){await lock.release();return;}this.agentWake=lock;lock.addEventListener('release',()=>{if(this.agentWake===lock)this.agentWake=null;},{once:true});}catch{}finally{this.agentWakePending=false;}}
    releaseAgentWake(){const lock=this.agentWake;this.agentWake=null;if(lock)void lock.release().catch(()=>{});}
    async updateAgentPWA(){if(this.pwaUpdating)return;this.pwaUpdating=true;try{return await this.performAgentPWAUpdate();}finally{this.pwaUpdating=false;}}
    async performAgentPWAUpdate(){if(!navigator.serviceWorker)throw Error('PWA недоступна в этом браузере');if(this.agentPushInFlight||this.agentBusy)throw Error('Дождитесь завершения операции');await this.pending;await this.agentRestore;if(!await this.confirm((this.agentRows.length?'Неотправленная ведомость сохранена локально. ':'')+'Обновление перезагрузит всё приложение и завершит активную сессию ТСД. Сохраните изменения в других окнах. Продолжить?'))return;await this.pending;if(this.agentPushInFlight||this.agentBusy)throw Error('Дождитесь завершения операции');const reg=await navigator.serviceWorker.getRegistration();if(!reg)throw Error('Service Worker не зарегистрирован');this.stopCamera();await this.app?.studio?.flushEditor?.();await this.app?.studio?.flushScanner?.();await reg.update();const worker=reg.waiting||reg.installing;if(worker&&worker.state!=='activated'){await new Promise((resolve,reject)=>{let timer;const done=()=>{clearTimeout(timer);worker.removeEventListener('statechange',check);};const check=()=>{if(worker.state==='installed')worker.postMessage({type:'PG_SKIP_WAITING'});if(worker.state==='activated'){done();resolve();}else if(worker.state==='redundant'){done();reject(Error('Не удалось установить обновление PWA'));}};worker.addEventListener('statechange',check);timer=setTimeout(()=>{done();reject(Error('Обновление ещё устанавливается. Повторите позже.'));},30000);check();});}window.removeEventListener('beforeunload',this.agentBeforeUnload);location.reload();}
    exportAgent(format){const rows=this.agentRows;if(format==='xlsx'){if(!globalThis.XLSX)throw Error('SheetJS недоступен');const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([AGENT_COLUMNS,...rows.map(r=>AGENT_COLUMNS.map(k=>r[k]))]),'Лист1');XLSX.writeFile(wb,'Agent-2026.4.0.xlsx');}else{const u=URL.createObjectURL(new Blob([agentCSV(rows)],{type:'text/csv;charset=utf-8'}));const a=el('a');a.href=u;a.download='Agent-2026.4.0.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),2000);}}
    initPhoneTerminal(){
        const terminal=$('pg34Terminal'),pair=el('section'),info=el('section');
        pair.className='pair51';info.className='connection51';
        terminal.querySelector('header').after(pair,info);
        const placeholder=el('p','Создайте сессию на ПК. Здесь появится QR для телефона.');
        pair.append(el('strong','1. Соедините устройства'),$('pg34QR'),placeholder,$('pg34Frame'),$('pg34Next'));
        this.scanFeed=el('ol');this.scanFeed.setAttribute('aria-live','polite');
        info.append(el('strong','2. Сверьте код на устройствах'),$('pg34TerminalStatus'),$('pg34SAS'),$('pg34Approve'),el('strong','3. Последние сканы'),this.scanFeed);
        this.terminal=new PhoneTerminalBridge({onScan:(v,f)=>{const context=this.terminalTarget();const job=(this.terminalReceivePending||Promise.resolve()).then(()=>this.receiveTerminalScan(v,f,context));this.terminalReceivePending=job.catch(()=>{});return job;},onStatus:s=>this.terminalStatus(s),onVerify:s=>{$('pg34SAS').textContent='Контрольный код: '+s;$('pg34Approve').disabled=false;},onFrames:f=>{this.stopCamera();if(!$('pg34Terminal').open)$('pg34Terminal').showModal();this.showTerminalFrames(f);}});
        const d=$('pg34Terminal'),bind=(id,fn)=>$(id).onclick=()=>Promise.resolve().then(fn).catch(e=>this.terminalStatus(e.message));
        const pref=read('pg36_tsd_settings',{});$('pg36Transport').value=pref.transport||'auto';$('pg36RelayURL').value=pref.relay??this.agentRelayDefault();$('pg34Signal').value=pref.signal||'';
        bind('pg36UseAgent',()=>{const url=this.agentRelayDefault();if(!url)throw Error('Сначала настройте действительный URL Apps Script агента');$('pg36RelayURL').value=url;$('pg36Transport').value='https';});
        bind('pg36ChooseHTTPS',()=>{$('pg36Transport').value='https';if(!$('pg36RelayURL').value)$('pg36RelayURL').value=this.agentRelayDefault();$('pg36RelayURL').focus();this.terminalStatus('Укажите HTTPS /exec или Worker и создайте новую сессию.');});
        bind('pg36Receive',()=>{if(!this.terminal.role)throw Error('Сначала создайте сессию или подключите телефон');if(this.terminal.role==='pc'&&!this.terminalActive())this.app.openApp('winScanner');this.keepTerminal=true;d.close();});
        bind('pg36FallbackQR',()=>{this.terminal.close();return $('pg34Agent').getAttribute('aria-pressed')==='true'||this.agentMode==='agent'?$('pg34Teleport').click():$('pg34ScanTeleport').click();});
        bind('pg36CopySession',async()=>{if(!this.terminalSessionLink)throw Error('Сначала создайте сессию');try{await navigator.clipboard.writeText(this.terminalSessionLink);this.terminalStatus('Ссылка скопирована · передавайте только своему телефону');}catch{window.prompt('Скопируйте ссылку сессии',this.terminalSessionLink);}});
        d.addEventListener('close',()=>{if(this.keepTerminal){this.keepTerminal=false;return;}this.terminal.close();this.resetTerminalUI();});
        window.addEventListener('pagehide',()=>this.terminal.close());
        const receiverObserver=new MutationObserver(()=>{if(this.terminal.role&&!d.open&&['winScanner','winEditor'].every(id=>$(id)?.classList.contains('minimized'))){this.terminal.close();this.resetTerminalUI();}});for(const id of ['winScanner','winEditor'])receiverObserver.observe($(id),{attributes:true,attributeFilter:['class']});

        document.querySelectorAll('[data-pg34-terminal]').forEach(b=>b.onclick=()=>{this.stopCamera();if(!$('pg36RelayURL').value&&$('pg36Transport').value==='auto')$('pg36RelayURL').value=this.agentRelayDefault();if(!d.open)d.showModal();});bind('pg34TerminalClose',()=>d.close());bind('pg34Disconnect',()=>{this.terminal.close();this.resetTerminalUI();});bind('pg34Host',()=>this.startTerminal('pc'));bind('pg34Join',()=>this.startTerminal('phone'));bind('pg34Manual',()=>{this.resetTerminalUI();return this.terminal.manualOffer();});bind('pg34Approve',()=>{this.terminal.approve();$('pg34Approve').disabled=true;});bind('pg34Next',()=>{this.frameIndex=(this.frameIndex+1)%this.frames.length;this.renderTerminalFrame();});bind('pg34Accept',async()=>{const value=$('pg34Payload').value.trim();await this.receiveTerminalFrame(value);$('pg34Payload').value='';});
        $('pg34Payload').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('pg34Accept').click();}});
        $('pg34QRFile').addEventListener('change',async()=>{const f=$('pg34QRFile').files[0];$('pg34QRFile').value='';if(!f)return;try{const result=await this.camera.decodeImage(f);if(!result)throw Error('QR не распознан');await this.receiveTerminalFrame(result.rawValue);}catch(e){this.terminalStatus(e.message);}});
        const teleport=kind=>async()=>{await this.pending;await this.agentRestore;const data=kind==='agent'?structuredClone(this.agentRows):this.lines.filter(l=>!l.source.startsWith('ДЕМО')&&!l.transferred).map(l=>({value:l.scan.raw||l.scan.code||l.scan.ean||l.scan.gtin,format:l.scan.kind==='GS1-128'||l.scan.kind==='Code 128'?'code_128':l.scan.kind==='QR'||l.scan.kind==='GS1 QR'?'qr_code':l.scan.kind==='DataMatrix'||l.scan.kind==='GS1 DataMatrix'?'data_matrix':'',quantity:l.quantity}));if(!data.length)throw Error('Нет строк для передачи');const include=await this.confirm('Добавить к QR-списку настройки и привычки (могут содержать ФИО и комментарии)? Отмена — передать только список.');this.stopCamera();if(!d.open)d.showModal();this.showTerminalFrames(await terminalFrames({kind,rows:data,...(include?{preferences:exportPreferences(this.app.habits)}:{})}));};bind('pg34Teleport',teleport('agent'));bind('pg34ScanTeleport',teleport('scans'));
    }
    terminalStatus(s){$('pg34TerminalStatus').textContent=s;this.status(s);if(this.agentMode==='agent'){this.renderAgentPreview();const hint=$('pg39ActionHint');if(this.agentAction==='check')hint.textContent='Только проверка на этом устройстве: сканы не передаются на ПК. Ведомость не изменяется.';else hint.textContent=this.terminal?.role==='phone'?'ТСД: сканы передаются на ПК; действие определяется режимом приёмника.':'Новые номера попадут в ведомость после проверки по снимку реестра.';}}
    agentRelayDefault(){try{return agentBridgeURL($('pg34BridgeURL').value);}catch{return '';}}
    terminalActive(){return !document.hidden&&!!document.querySelector('#winScanner.active-window:not(.minimized),#winEditor.active-window:not(.minimized)');}
    resetTerminalUI(){this.scanFeed?.replaceChildren();$('pg34SAS').textContent='';$('pg34Approve').disabled=true;$('pg34QR').hidden=true;$('pg34Next').hidden=true;$('pg34Frame').textContent='';$('pg36CopySession').disabled=true;this.terminalSessionLink=null;}
    async startTerminal(role){
        this.resetTerminalUI();const code=$('pg34Code').value.trim(),transport=$('pg36Transport').value,relayInput=$('pg36RelayURL').value.trim();
        if(role==='phone'&&!/^\d{6}$/.test(code))throw Error('Введите 6-значный код');
        const relay=transport==='wss'?'':relayInput?terminalRelayURL(relayInput):'';if(transport==='https'&&!relay)throw Error('Укажите HTTPS URL моста /exec или Worker');
        const key=role==='phone'&&relay?$('pg36SessionKey').value.trim():'';if(role==='phone'&&relay&&!/^[a-f0-9]{32}$/.test(key))throw Error('Для HTTPS нужен ключ из QR (32 символа), одного кода недостаточно');
        const signal=$('pg34Signal').value.trim(),iceServers=relay?undefined:terminalIce($('pg36Ice').value);if(signal&&new URL(signal).protocol!=='wss:')throw Error('Сигналинг: требуется wss://');
        save('pg36_tsd_settings',{transport,relay:relayInput,signal});
        const c=await this.terminal.start(role,{code:role==='phone'?code:'',signal,relay,key,iceServers,canPoll:()=>!document.hidden&&($('pg34Terminal').open||this.terminalActive()),canReceive:()=>this.terminalActive()&&!document.querySelector('dialog[open]')});$('pg34Code').value=c;
        if(role==='pc'){this.terminalSessionLink=terminalLink(location.href,{code:c,relay,key:this.terminal.https?.key,signal:this.terminal.signalURL});this.showTerminalFrames([this.terminalSessionLink]);$('pg36CopySession').disabled=false;if(relay)$('pg36SessionKey').value=this.terminal.https.key;}
    }
    showTerminalFrames(frames){this.frames=frames;this.frameIndex=0;this.renderTerminalFrame();}
    renderTerminalFrame(){drawQR($('pg34QR'),this.frames[this.frameIndex]);$('pg34QR').hidden=false;$('pg34Next').hidden=this.frames.length<2;$('pg34Frame').textContent=`QR ${this.frameIndex+1}/${this.frames.length}`;}
    async receiveTerminalFrame(text){const result=await this.terminal.assembler.accept(text);if(!result.payload){this.terminalStatus(result.progress);return;}const p=result.payload;if(p?.kind==='preferences'){await this.app.studio.offerPreferences41(p.preferences);this.terminalStatus('Настройки QR обработаны');return;}if(await this.terminal.receivePayload(p))return;if(p.preferences!==undefined)portablePreferences(p.preferences);if(!Array.isArray(p.rows)||p.rows.length>10000||!['agent','scans'].includes(p.kind))throw Error('Неизвестный пакет');if(this.agentMode==='agent'&&this.agentAction==='check')throw Error('Только проверка: переключитесь в запись для импорта QR-списка');if(!await this.confirm(`Добавить ${p.rows.length} строк из QR? Текущие данные сохранятся.`))return;if(p.kind==='agent'){await this.agentExclusive(async()=>{if(this.agentAction==='check')throw Error('Только проверка: переключитесь в запись для импорта ведомости');if(this.agentWriteGuard)throw Error('Сначала сверка с таблицей после предыдущей отправки');const next=structuredClone(this.agentRows);for(const row of p.rows){if(!row||!AGENT_COLUMNS.every(k=>Object.hasOwn(row,k)&&['string','number'].includes(typeof row[k])&&String(row[k]).length<=20000)||!row['Агент']||!row['ФИО']||!row['Препарат']||!/^\d{4}-\d{2}-\d{2}$/.test(row['Дата'])||String(row['Бонус']).trim()===''||!Number.isFinite(Number(row['Бонус']))||Number(row['Бонус'])<0)throw Error('Неверная ведомость');const ns=agentNumbers(row['Номер']);if(!ns.length||ns.some(n=>this.agentMap.has(n)))continue;appendAgentRow(next,Object.fromEntries(AGENT_COLUMNS.map(k=>[k,row[k]])),false);}await this.persistDraft42(next);this.agentRows=next;this.rememberAgentRows(next);this.renderAgent();});this.setAgentMode('agent');}else{if(p.rows.some(r=>typeof r.value!=='string'||r.value.length>8192||!Number.isInteger(r.quantity)||r.quantity<1||r.quantity>1000)||p.rows.reduce((n,r)=>n+r.quantity,0)>10000)throw Error('Неверный скан-лист');this.setAgentMode('pharmacy');if(this.agentMode!=='pharmacy')throw Error('Не удалось переключить роль');for(const r of p.rows)for(let i=0;i<r.quantity;i++)await this.enqueue(r.value,typeof r.format==='string'?r.format:'',false,true);}this.terminalStatus('QR импортирован · дубли отклонены согласно правилам режима');if(p.preferences)await this.app.studio.offerPreferences41(p.preferences);}
    terminalTarget(){return {id:document.querySelector('.os-window.active-window:not(.minimized)')?.id,revision:this.app.studioBus?.getState().editor?.revision,records:this.app.records,role:this.agentMode,action:this.agentAction,source:this.agentSourceRevision,generation:this.generation,epoch:this.terminal?.epoch};}
    async receiveTerminalScan(value,format,target=this.terminalTarget()){
        const check=()=>{const now=this.terminalTarget();if(now.id!==target.id||now.epoch!==target.epoch||(target.id==='winEditor'&&(now.revision!==target.revision||now.records!==target.records))||(target.id==='winScanner'&&(now.role!==target.role||now.action!==target.action||now.source!==target.source||now.generation!==target.generation)))throw Error('Приёмник, документ или сессия изменились; повторите сканирование');};
        check();if(String(value).startsWith('PGT1:'))throw Error('Управляющий QR нельзя передавать как обычный скан');
        if(target.id==='winEditor'){
            if(this.app.driver?.id!=='nakl')throw Error('Редактор не в режиме NAKL');const scan=parseScan(EdgeCaseGuard.scan(value,{format}),format);await this.restorePromise;check();const hit=await this.catalog.lookup(scan,{current:this.app.records,online:false,demo:false});check();if(hit.ambiguous||!hit.product?.NAME)throw Error('Товар не найден; используйте Сканкод');const lines=[];addScan(lines,scan,hit.product,hit.source);const rows=invoiceRows(lines);if(!rows.length)throw Error('Нечего добавлять в накладную');
            if(!await this.confirm(`Добавить в накладную: ${hit.product.NAME}?`))throw Error('Оператор ПК отменил добавление');check();if(this.app.driver?.id!=='nakl')throw Error('Активный документ изменился');if(scan.sgtin&&this.app.records.some(r=>r.SGTIN===scan.sgtin||r.SCANCODE===scan.raw||r.KIZ===`01${scan.gtin}21${scan.serial}`))throw Error('Повтор SGTIN в накладной');await this.app.mainGrid.addRows(rows);this.app._showToast('ТСД: строка добавлена');
        }else if(target.id==='winScanner')await this.enqueue(value,format,false,true);else throw Error('Откройте Сканкод или редактор на ПК');
        if(this.scanFeed){
            this.scanFeed.prepend(el('li',new Date().toLocaleTimeString('ru-RU')+' · '+(format||'Код')+' · …'+String(value).slice(-6)));
            while(this.scanFeed.children.length>8)this.scanFeed.lastChild.remove();
        }
    }
    isScan(value){if(/^(?:\]d2|\]C[01]|\]E0|\(01\)|01\d{14}(?:21|17|10|91))/i.test(value))return true;if(!/^\d{8}$|^\d{13}$|^\d{14}$/.test(value))return false;try{parseScan(value);return true;}catch{return false;}}
    hideSuggestions(){this.searchAbort?.abort();this.searchGeneration=(this.searchGeneration||0)+1;$('m6Suggestions').hidden=true;$('m6Suggestions').replaceChildren();$('m6SearchStatus').textContent='';}
    async suggest(query,remote){this.hideSuggestions();const token=this.searchGeneration,controller=new AbortController();this.searchAbort=controller;await this.restorePromise;if(token!==this.searchGeneration||$('m5ScanInput').value.trim()!==query)return;const current=this.app.records||[];const local=this.catalog.search(query,{current});this.showSuggestions(local);$('m6SearchStatus').textContent=local.length?`Найдено: ${local.length} (до 24 локальных вариантов)`:'Локально не найдено';if(remote&&$('m5Online').checked&&!/^\d+$/.test(query)){ $('m6SearchStatus').textContent+=' · поиск в веб-базах…';const hits=await this.catalog.searchOnline(query,{signal:controller.signal});if(token!==this.searchGeneration||$('m5ScanInput').value.trim()!==query)return;const seen=new Set(local.flatMap(h=>productKeys(h.product)));const merged=local.concat(hits.filter(h=>{const keys=productKeys(h.product);if(keys.some(k=>seen.has(k)))return false;keys.forEach(k=>seen.add(k));return true;}));this.showSuggestions(merged);$('m6SearchStatus').textContent=`Локально: ${local.length}; веб: ${merged.length-local.length}. Отсутствие результата не означает отсутствие товара.`;}}
    showSuggestions(hits){const root=$('m6Suggestions');root.replaceChildren();root.hidden=!hits.length;for(const hit of hits){const p=hit.product,b=el('button');b.type='button';b.className='m6-result';b.append(el('strong',p.NAME),el('span',[p.INN,p.FIRM,p.EAN13||p.GTIN||'Без GTIN',hit.source].filter(Boolean).join(' · ')));b.addEventListener('click',()=>{this.hideSuggestions();$('m5ScanInput').value='';const codes=productKeys(p).filter(k=>k.startsWith('g:')).map(k=>k.slice(2));this.last={scan:{kind:'Поиск по названию',gtin:codes.length===1?codes[0]:'',ean:codes.length===1&&codes[0].startsWith('0')?codes[0].slice(1):''},product:p,source:hit.source};this.renderCard();this.status('Карточка открыта. Для добавления в документ отсканируйте фактический код упаковки.');});root.append(b);}}
    status(msg,error=false){$('m5ScanStatus').textContent=error?'⚠ Ошибка: '+msg:msg;$('m5ScanStatus').classList.toggle('m5-expiry-critical',error);}
    catalogStatus(extra=''){this.app.studio?.catalogChanged();$('m5CatalogStatus').textContent=`Справочник РФ: ${this.catalog.seed.length} поз. · Импортировано: ${this.catalog.rows.length} поз. · Учебная: ${this.catalog.demo.length} поз. ${extra}`;this.app?.studio?.syncScannerSettings?.();}
    loadDemo(){this.catalog.demo=demoCatalog();this.catalogStatus();this.status('50 учебных позиций готовы');}
    scannerActive(){
        const win=$('winScanner');
        return !!win?.classList.contains('active-window')&&!win.classList.contains('minimized')&&!document.hidden&&!document.querySelector('dialog[open]')&&(!$('columnMapperOverlay')||$('columnMapperOverlay').classList.contains('hidden')||$('columnMapperOverlay').hidden)&&!!$('commandPaletteModal')?.classList.contains('hidden');
    }
    initOpticalControls(){
        this.photoGeneration=0;this.deviceGeneration=0;this.opticalPending=0;
        this.renderCameraState({phase:'idle',torch:false,torchSupported:false});
        const select=$('m8CameraSelect'),torch=$('m8Torch'),file=$('m8PhotoFile');
        select.addEventListener('change',()=>{if(this.camera.phase!=='idle')this.startCamera().catch(e=>{ $('m5CameraStatus').textContent=e.message; });});
        torch.addEventListener('click',async()=>{try{await this.camera.toggleTorch();}catch(e){$('m5CameraStatus').textContent='Фонарик: '+e.message;}});
        $('m8PhotoStart').addEventListener('click',()=>file.click());
        file.addEventListener('change',()=>{const image=file.files?.[0];file.value='';if(image&&this.scannerActive())this.scanPhoto(image);});
        // Paste capture is scoped to the foreground scanner. Text paste (including
        // the legacy GS1 handler) and clipboard use in other apps are untouched.
        document.addEventListener('paste',event=>{
            if(!this.scannerActive())return;
            const target=event.target;
            if(target?.closest?.('input,textarea,select,[contenteditable=true]')&&!$('winScanner').contains(target))return;
            const image=clipboardImage(event.clipboardData);if(!image)return;
            event.preventDefault();event.stopPropagation();this.scanPhoto(image);
        },true);
        document.addEventListener('focusin',()=>{if((this.camera.phase!=='idle'||this.photoBusy)&&!this.scannerActive())this.stopCamera();},true);
        this.refreshCameras();
        navigator.mediaDevices?.addEventListener?.('devicechange',()=>this.refreshCameras());
    }
    renderCameraState(state){
        const {phase,torch,torchSupported,torchBusy}=state;
        if(phase==='running')void this.acquireAgentWake();else this.releaseAgentWake();const mobile=$('pg38Camera');if(mobile)mobile.textContent=phase==='idle'?'📷 Камера':'⏹ Стоп';
        $('m5CameraStart').disabled=phase!=='idle';$('m5CameraStop').disabled=phase==='idle';
        $('m8Viewfinder').hidden=phase==='idle'||(this.agentMode==='agent'&&this.agentInputMode==='manual');
        const button=$('m8Torch');button.disabled=phase!=='running'||!torchSupported||!!torchBusy;
        button.setAttribute('aria-pressed',String(!!torch));button.textContent=torch?'🔦 Выключить фонарик':'🔦 Фонарик';
        button.title=torchSupported?'Управление подсветкой камеры':'Камера не сообщает о поддержке torch';
    }
    async refreshCameras(){
        const token=++this.deviceGeneration;
        try{
            const devices=await this.camera.devices();if(token!==this.deviceGeneration)return;
            const select=$('m8CameraSelect'),selected=select.value;
            const actual=this.camera.stream?.getVideoTracks?.()[0]?.getSettings?.().deviceId;
            select.replaceChildren(option('','Авто (тыловая предпочтительно)'),...devices.filter(d=>d.deviceId).map((d,i)=>option(d.deviceId,d.label||`Камера ${i+1}`)));
            select.value=devices.some(d=>d.deviceId===actual)?actual:devices.some(d=>d.deviceId===selected)?selected:'';
        }catch{/* device enumeration can be restricted before permission */}
    }
    async startCamera(){
        if(!this.scannerActive()||(this.agentMode==='agent'&&this.agentInputMode==='manual'))return;
        this.cancelPhoto();
        try{if(await this.camera.start($('m8CameraSelect').value))await this.refreshCameras();}
        catch(e){$('m5CameraStatus').textContent='Камера: '+e.message;this.status(e.message,true);}
    }
    acceptOptical(value,format){
        if(!this.scannerActive()||this.busyAction||(this.agentMode==='agent'&&this.agentInputMode==='manual'))return false;
        if(this.opticalPending>=32){$('m5CameraStatus').textContent='Очередь сканирования заполнена (32). Дождитесь поиска товара.';return false;}
        if(this.agentMode==='agent'&&this.camera.phase==='running'&&!String(value).startsWith('PGT1:')&&!agentDebounce(this.agentOpticalSeen,value))return Promise.resolve();
        this.opticalPending++;
        // Pass the exact decoder string, including 0x1D, directly to the existing parser.
        const job=this.enqueue(value,format);
        return Promise.resolve(job).finally(()=>{this.opticalPending--;});
    }
    cancelPhoto(){
        this.photoGeneration=(this.photoGeneration||0)+1;
        if(this.photoBusy){this.photoBusy=false;$('m8PhotoStart').disabled=false;$('m8PhotoStatus').textContent='Распознавание фото отменено';}
    }
    async scanPhoto(file){
        if(!this.scannerActive()||this.busyAction)return;
        this.cancelPhoto();this.camera.stop();$('m5CameraStatus').textContent='Камера выключена · режим фото';
        const gen=this.photoGeneration;const current=()=>gen===this.photoGeneration&&this.scannerActive();
        this.photoBusy=true;$('m8PhotoStart').disabled=true;
        const status=$('m8PhotoStatus');status.textContent='Чтение изображения…';
        try{
            const result=await this.camera.decodeImage(file,{isCurrent:current,onProgress:msg=>{if(current())status.textContent=msg;}});
            if(!current())return;
            if(!result){status.textContent='Код не распознан. Обрежьте до одного кода, обеспечьте резкость и свет.';return;}
            const job=this.acceptOptical(result.rawValue,result.format);
            if(job===false){status.textContent='Код найден, но не принят: дождитесь обработки и повторите фото.';return;}
            status.textContent=`Код распознан · ${result.decoder} · ${result.format}. Результат передан в каскад поиска.`;
            await job;
        }catch(e){if(current())status.textContent='Фото: '+e.message;}
        finally{if(gen===this.photoGeneration){this.photoBusy=false;$('m8PhotoStart').disabled=false;}}
    }
    stopCamera(){this.cancelPhoto();this.camera?.stop();if($('m5CameraStatus'))$('m5CameraStatus').textContent='Камера выключена';}
    focus(){if(matchMedia('(pointer:fine)').matches)$('m5ScanInput')?.focus({preventScroll:true});}
    enqueue(value,format='',demo=false,remote=false,manual=false){if(!demo&&String(value).startsWith('PGT1:'))return this.receiveTerminalFrame(value).catch(e=>this.terminalStatus(e.message));if(!demo&&!remote&&this.terminal?.role==='phone'&&!(this.agentMode==='agent'&&this.agentAction==='check')){try{const queued=this.terminal.sendScan(value,format);if(!queued)this.terminalStatus('ТСД не подключён. Код не отправлен; повторите после подключения.');else if(!this.terminal.https)this.terminalStatus('ТСД: код отправлен по WebRTC');}catch(e){this.terminalStatus(e.message);}return Promise.resolve();}if(!demo&&this.agentMode==='agent'){const visit=this.agentVisit(),group=$('pg34Group').checked,action=this.agentAction,source=this.agentSourceKey?.(),revision=this.agentSourceRevision,gen=this.generation;const job=this.pending.then(()=>{if(this.agentMode!=='agent'||source!==this.agentSourceKey?.()||revision!==this.agentSourceRevision||gen!==this.generation)throw Error('Роль или источник изменены; повторите сканирование.');return this.scanAgent(value,visit,group,action,source??null,revision,gen);}).catch(e=>{if(e.code!=='AGENT_REGISTRY_REQUIRED'&&(e.code!=='AGENT_NUMBER_REQUIRED'||! /^https?:\/\//i.test(cleanAgentCode(value))))this.showAgentResult('unknown','⚠ Сканирование не принято',e.message);if(manual&&!$('m5ScanInput').value){$('m5ScanInput').value=value;this.renderAgentPreview();this.focusAgentNumber(false);}if(remote)throw e;});this.pending=job.catch(()=>{});return job;}if(this.busyAction){if(remote)return Promise.reject(Error('Приёмник занят'));return Promise.resolve();}const gen=this.generation;const job=this.pending.then(async()=>{if(gen!==this.generation||(!demo&&this.agentMode==='agent')){if(remote)throw Error('Документ или роль изменились');return;}try{const scan=parseScan(EdgeCaseGuard.scan(value,{format}),format);this.status('Поиск товара…');await this.restorePromise;const current=this.app.records.map(r=>({...r,PRICE2:r.PRICE2??r.PRICE,STOCK:this.app.driver?.id==='price'?r.QNT:r.STOCK}));const result=await this.catalog.lookup(scan,{current,online:!demo&&$('m5Online').checked,demo});if(gen!==this.generation||(!demo&&this.agentMode==='agent')){if(remote)throw Error('Документ или роль изменились');return;}this.last={scan,...result};this.renderCard();if(result.ambiguous){this.status(result.alternatives?.length?result.source+': '+result.alternatives.map(h=>h.NAME+' ('+h.source+')').join('; ')+' · строка не добавлена':'Неоднозначный или неподтверждённый код: уточните каталог. Строка не добавлена.',true);if(remote)throw Error('Неоднозначный код; строка не добавлена');return;}const added=addScan(this.lines,scan,result.product,result.source);this.renderLines();this.status(added?'Сканирование принято':'Повторный SGTIN — не добавлен',!added);this.app.crossPlatform?.playSound(added?'success':'error');this.app.webos5?.notify(added?'Сканирование принято · '+scan.kind:'Повторный код маркировки отклонён');}catch(e){this.status(e.message,true);if(remote)throw e;}});this.pending=job.catch(()=>{});return job;}
    renderCard(){const {scan,product:p,source}=this.last||{scan:{},product:{},source:'Нет сканирования'};$('m5Source').textContent=source;$('m5ProductName').textContent=this.last?(p.NAME||'Неизвестный товар'):'—';const fields={...p,GTIN:scan.gtin||p.GTIN,EAN13:scan.ean||p.EAN13,BARCODE:scan.code||p.BARCODE,SER:scan.batch||p.SER,GDATE:scan.expiry||p.GDATE,SCANTYPE:scan.kind,SGTIN:scan.sgtin,CRYPTO:scan.cryptoTail?`${scan.cryptoKey} / ${scan.cryptoTail}`:''};const dl=$('m5ProductFields');dl.replaceChildren();for(const [k,label] of Object.entries(cardFields)){if(!this.visibleFields.has(k)||k==='NAME')continue;dl.append(el('dt',label),el('dd',display(k==='JNVLP'?(fields[k]===true?'Да (данные источника)':fields[k]===false?'Нет (данные источника)':'Не подтверждено'):fields[k])));}const expiry=expiryStatus(fields.GDATE);$('m5Expiry').textContent=this.last?expiry.label:'';$('m5Expiry').classList.toggle('m5-expiry-critical',expiry.critical);$('m5Ceiling').textContent=this.last?retailEstimate(p,$('m5Region').value).label:'';this.app.studioBus?.scannerCard(this.last);}
    renderLines(){const body=$('m5ScanRows');body.replaceChildren();this.lines.forEach((l,i)=>{const tr=el('tr');const select=el('td'),check=el('input');check.type='checkbox';check.checked=!!l.printSelected;check.setAttribute('aria-label','Выбрать для печати: '+(l.product.NAME||String(i+1)));check.addEventListener('change',()=>{l.printSelected=check.checked;});select.append(check);tr.append(select);const code=l.scan.sgtin||l.scan.ean||l.scan.gtin||l.scan.code;const exp=l.scan.expiry||l.product.GDATE;for(const value of [l.product.NAME?`${l.product.NAME} · ${code}`:code,l.quantity,`${l.scan.batch||l.product.SER||'—'} / ${exp||'—'}`,l.source+(l.transferred?' · передано':'')])tr.append(el('td',value));const expiry=expiryStatus(exp);if(expiry.critical){
            tr.children[3].classList.add('m5-expiry-critical');
            tr.children[3].append(' · ⛔ '+expiry.label);
        }const td=el('td'),b=el('button','Удалить');b.type='button';b.addEventListener('click',()=>{if(this.busyAction)return;this.lines.splice(i,1);this.renderLines();});td.append(b);tr.append(td);body.append(tr);});renderFinance($('m7ScannerFinance'),scannerFinanceRows(this.lines));$('m5ScanTotal').textContent=`${this.lines.reduce((a,l)=>a+l.quantity,0)} шт. / ${this.lines.length} строк`;this.app.studio?.scannerChanged();}
    async chooseTable(names){if(!names.length)throw Error('Нет доступных таблиц');if(names.length===1)return names[0];const dialog=$('m5TableDialog'),select=$('m5TableSelect');select.replaceChildren(...names.map(n=>option(n,n)));return new Promise(resolve=>{let selected=null;const form=$('m5TableForm'),cancel=$('m5TableCancel');form.onsubmit=e=>{e.preventDefault();selected=select.value;dialog.close();};cancel.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{form.onsubmit=null;cancel.onclick=null;resolve(selected);},{once:true});dialog.showModal();});}
    async mappingDialog(rows,fileName,network,registry=false){const headers=[...new Set(rows.slice(0,100).flatMap(Object.keys))],key='pharmagate_scan_mapping_'+network;const scope=this.app.resilience?.scope(registry?'registry':'scanner',fileName,network),brain=this.app.resilience?.brain,learned=brain?.suggest(headers,scope,Object.keys(FIELDS));const map=learned|| (registry?registryMapping(headers):suggestMapping(headers,network,{}));const root=$('m5MappingRows');root.replaceChildren();const selects=[];for(const h of headers){const l=el('label'),span=el('span',h),s=el('select');s.append(option('','— Пропустить —'),...Object.entries(FIELDS).map(([v,label])=>option(v,label)));s.value=map[h]==='SKIP'?'':map[h];s.setAttribute('aria-label',h);l.append(span,s);root.append(l);selects.push([h,s]);}$('m5MappingFile').textContent=`${learned?"🧠 Авто-распознано по вашему шаблону · ":""}${fileName} · ${rows.length} строк · ${network}. Проверьте соответствие (остатки ≠ количество поставки).`;const d=$('m5MappingDialog'),form=$('m5MappingForm'),cancel=$('m5MappingCancel');return new Promise(resolve=>{let result=null;form.onsubmit=e=>{e.preventDefault();const m=Object.fromEntries(selects.map(([h,s])=>[h,s.value]));const targets=Object.values(m).filter(Boolean);if(!targets.includes('NAME')&&!(registry&&targets.includes('TRADE'))||!registry&&!targets.some(t=>['EAN13','GTIN','BARCODE'].includes(t))){this.status('Укажите наименование и код товара',true);$('m5MappingFile').textContent='Укажите наименование и минимум один код товара.';return;}if(new Set(targets).size!==targets.length){$('m5MappingFile').textContent='Одно поле назначено нескольким колонкам. Уточните сопоставление.';return;}result=m;if($('m5SaveMapping').checked)brain?.learnMapping(headers,m,scope);d.close();};cancel.onclick=()=>d.close();d.addEventListener('close',()=>{form.onsubmit=null;cancel.onclick=null;resolve(result);},{once:true});d.showModal();});}
    async importFile(file,registry=false,{archivedId=null}={}){if(this.importing){this.status('Дождитесь окончания текущего импорта',true);return;}this.importing=true;this.status('Чтение '+file.name+'…');try{EdgeCaseGuard.file(file);if(this.app.studio&&!archivedId){const saved=await this.app.studio.archiveOriginal(file,{parent:'prices',meta:{type:registry?'registry':'price',route:registry?'registry':'scanner'}});archivedId=saved.id;}await this.restorePromise;const network=registry?'ГРЛС / ЕСКЛП / ЦРПТ (файл пользователя)':$('m5Network').value,rows=await readCatalogFile(file,{encoding:$('m5Encoding').value,chooseTable:names=>this.chooseTable(names)});EdgeCaseGuard.table([...new Set(rows.slice(0,100).flatMap(Object.keys))],rows);const mapping=await this.mappingDialog(rows,file.name,network,registry);if(!mapping){this.status('Импорт отменён');return;}this.app.resilience?.report(EdgeCaseGuard.audit(rows.map(r=>Object.fromEntries(Object.entries(mapping).filter(([h,k])=>k).map(([h,k])=>[k,r[h]])))),"Импорт Сканкода "+file.name);const result=registry?await this.catalog.importRegistry(rows,mapping,network+' / '+file.name):await this.catalog.import(rows,mapping,network+' / '+file.name);if(archivedId&&this.app.studio)await this.app.studio.vfs.metadata(archivedId,{rows:result.accepted,type:registry?'registry':'price',route:registry?'registry':'scanner'});this.catalogStatus(`· принято ${result.accepted}, пропущено ${result.skipped}`);this.app._showToast(`Сканкод: импорт ${result.accepted} позиций`);this.status('Каталог сохранён в IndexedDB'+(registry?` · с GTIN: ${result.withCode}; без GTIN: ${result.accepted-result.withCode}`:''));}catch(e){this.status('Импорт: '+e.message,true);}finally{this.importing=false;}}
    async exclusive(fn){if(this.busyAction)return;this.busyAction=true;this.stopCamera();try{await this.pending;return await fn();}finally{this.busyAction=false;}}
    productionRows(){if(!this.lines.length)throw Error('Документ сканирования пуст');if(this.lines.some(l=>l.source.startsWith('ДЕМО')))throw Error('Удалите учебные строки перед передачей в рабочий документ');if(this.lines.some(l=>!l.product.NAME))throw Error('Удалите неизвестные позиции или импортируйте каталог и пересканируйте');return invoiceRows(this.lines);}
    async toEditor(){const rows=this.productionRows();if(this.lines.some(l=>l.transferred))throw Error('Часть строк уже передана. Удалите переданные строки или очистите документ, чтобы избежать дублей.');if(this.app.driver?.id!=='nakl')throw Error('Сначала переключите редактор в формат Накладная (NAKL)');if(!(this.app.studio?await this.app.studio.prepareScannerToEditor(rows):confirm(`Добавить ${rows.length} строк в текущую накладную?`)))return;const date=this.app.metaHeader?.DATEDOC||null;for(const r of rows){if(date)r.DATEDOC=date;if(this.app.metaHeader?.NDOC)r.NDOC=this.app.metaHeader.NDOC;if(this.app.metaHeader?.PODRCD)r.PODRCD=this.app.metaHeader.PODRCD;}await this.app.mainGrid.addRows(rows);this.lines.forEach(l=>l.transferred=true);this.renderLines();this.app.openApp('winEditor');this.app._showToast(`Сканкод: добавлено ${rows.length} строк. Проверьте ФЛК.`);}
    async toReconcile(){const rows=this.productionRows();if(!this.app.orderRecords?.length)throw Error('Загрузите файл заказа в окне Сверка');if(this.app.studio&&!await this.app.studio.prepareTransfer(rows,'Сверка','Накладная EDI не изменится. Источником фактической поставки будут сканы.'))return;this.app.scannerReconciliationRows=rows;$('m5ReconcileSource').hidden=false;this.app.openApp('winReconcile');this.app._runReconciliation(false);this.app._showToast('Сканкод: сверка с заказом (накладная не изменена)');}
    async toErp(){const rows=this.productionRows(),revision=this.app.studioBus?.getState().scanner.revision;if(this.app.studio&&!await this.app.studio.prepareTransfer(rows,'Mini-ERP','Сохранение документа scan_documents, без изменения складских остатков.'))return;await this.app._ensureErpReady();const result=await SQLiteWasmService.saveScannerDocument(this.batchId,rows);this.app.studioBus?.publish('erp.saved',{source:'scanner',sourceRevision:revision,persisted:result.persisted});this.app.openApp('winDb');this.app._showToast(`Сканкод: ${result.count} строк сохранены в scan_documents${result.persisted?'':' (только в текущей сессии!)'}`);}
    async export(format){if(!this.lines.length)throw Error('Нет строк для экспорта');const rows=invoiceRows(this.lines);this.app.resilience?.report(EdgeCaseGuard.audit(rows),'Экспорт Сканкода');if(format==='xlsx'){if(!globalThis.XLSX)throw Error('SheetJS не загружен');const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),'PharmaScan');await this.app.studio?.archiveWorkbook(wb,'PharmaScan.xlsx',{type:'scanner',rows:rows.length});XLSX.writeFile(wb,'PharmaScan.xlsx');}else if(format==='dbf'){const buf=makeScannerDBF(rows,$('m5Encoding').value==='cp1251'?'cp1251':'cp866');await this.app.studio?.archiveExport('PharmaScan.dbf',new Blob([buf],{type:'application/x-dbf'}),{type:'scanner',rows:rows.length});WebDBFEngine.downloadAsFile(buf,'PharmaScan.dbf');}else {const blob=new Blob([downloadCSV(rows)],{type:'text/csv;charset=utf-8'});await this.app.studio?.archiveExport('PharmaScan.csv',blob,{type:'scanner',rows:rows.length});const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='PharmaScan.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}this.app._showToast('Сканкод: экспорт '+format.toUpperCase());}
}
