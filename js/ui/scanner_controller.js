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
        this.camera=new ScannerCamera($('m5Video'),(value,format)=>this.acceptOptical(value,format),msg=>$('m5CameraStatus').textContent=msg,{onState:state=>this.renderCameraState(state)});
        this.initOpticalControls();
        const bind=(id,fn)=>$(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>this.status(e.message,true)));
        $('m5ScanForm').addEventListener('submit',e=>{e.preventDefault();const input=$('m5ScanInput'),value=input.value.trim();if(!value)return;if(this.isScan(value)||this.catalog.index.has('c:'+value)){this.hideSuggestions();input.value='';this.enqueue(value);}else this.suggest(value,true);});
        let searchTimer;const input=$('m5ScanInput');input.addEventListener('input',()=>{clearTimeout(searchTimer);this.hideSuggestions();const q=input.value.trim();if(q.length>=2&&!this.isScan(q))searchTimer=setTimeout(()=>this.suggest(q,false),160);});
        input.addEventListener('keydown',e=>{if(e.key==='Escape'){this.hideSuggestions();}if(e.key==='ArrowDown'&&!$('m6Suggestions').hidden){e.preventDefault();$('m6Suggestions').querySelector('button')?.focus();}});
        const config=read('pharmagate_scan_m6_online',{});$('m6Proxy').value=config.proxy||'';$('m6NationalTemplate').value=config.nationalTemplate??'https://национальный-каталог.рф/product/{gtin}';$('m6PublicFallback').checked=Boolean(config.publicFallback);try{this.catalog.configureOnline(config);}catch(e){this.status(e.message,true);}
        bind('m6SaveOnline',()=>{const c={proxy:$('m6Proxy').value.trim(),nationalTemplate:$('m6NationalTemplate').value.trim(),publicFallback:$('m6PublicFallback').checked};this.catalog.configureOnline(c);save('pharmagate_scan_m6_online',c);this.status('Настройки онлайн-поиска сохранены');});
        bind('m6ImportRegistry',()=>$('m6RegistryFile').click());$('m6RegistryFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)await this.importFile(f,true);});
        document.addEventListener('keydown',e=>{if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||document.querySelector('dialog[open]')||$('columnMapperOverlay')||!$('commandPaletteModal')?.classList.contains('hidden')||!$('winScanner').classList.contains('active-window')||$('winScanner').classList.contains('minimized')||e.target.closest('input,textarea,select,button,[contenteditable=true]'))return;if(e.key.length===1){const input=$('m5ScanInput');input.focus();input.value+=e.key;e.preventDefault();}},true);
        $('m5ScanInput').addEventListener('keydown',e=>{if(e.ctrlKey&&!e.altKey&&(e.key===']'||e.code==='BracketRight')){e.preventDefault();const input=e.currentTarget;input.setRangeText('\x1d',input.selectionStart,input.selectionEnd,'end');}});
        $('m5ScanInput').addEventListener('paste',e=>{const code=e.clipboardData?.getData('text/plain');if(code&&code.includes('\x1d')){e.preventDefault();$('m5ScanInput').value=code;}});
        bind('m5CameraStart',()=>this.startCamera());bind('m5CameraStop',()=>{this.camera.stop();$('m5CameraStatus').textContent='Камера выключена';});
        $('m5Region').append(...Object.values(JNVLP_REGIONAL_REGISTRY).filter(r=>r.regionCode&&r.regionCode!=='default').map(r=>option(r.regionCode,r.name)));$('m5Region').value=read('pharmagate_scan_region',this.app.metaHeader?.REGION_CODE||'');$('m5Region').addEventListener('change',()=>{save('pharmagate_scan_region',$('m5Region').value);this.renderCard();});
        $('m5Network').append(...NETWORKS.map(n=>option(n,n)));$('m5Network').value=read('pharmagate_scan_network','Другая сеть');if(!$('m5Network').value)$('m5Network').value='Другая сеть';$('m5Network').addEventListener('change',()=>save('pharmagate_scan_network',$('m5Network').value));
        for(const [key,label] of Object.entries(cardFields)){if(key==='NAME')continue;const l=el('label'),c=el('input');c.type='checkbox';c.checked=this.visibleFields.has(key);c.addEventListener('change',()=>{if(c.checked)this.visibleFields.add(key);else this.visibleFields.delete(key);save('pharmagate_scan_fields',[...this.visibleFields]);this.renderCard();});l.append(c,document.createTextNode(' '+label));$('m5FieldSettings').append(l);}
        bind('m5PickFile',()=>$('m5CatalogFile').click());$('m5CatalogFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)await this.importFile(f);});
        bind('m5ClearCatalog',async()=>{if(this.importing||!await this.confirm('Очистить импортированные каталоги Сканкода? Данные редактора и ERP не изменятся.'))return;await this.catalog.clear();this.catalogStatus();});
        bind('m5DemoLoad',()=>this.loadDemo());document.querySelectorAll('[data-m5-demo]').forEach(b=>b.addEventListener('click',()=>{if(!this.catalog.demo.length)this.loadDemo();this.enqueue(demoCodes()[Number(b.dataset.m5Demo)],'',true);}));
        bind('m5ClearScans',()=>this.exclusive(async()=>{if(this.lines.length&&!await this.confirm('Очистить документ сканирования? Снимок будет сохранён в Файлах студии.'))return;await this.app.studio?.flushScanner();this.stopCamera();this.generation++;this.lines=[];this.last=null;this.batchId=crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;this.renderCard();this.renderLines();this.status('Документ очищен');}));
        bind('m5ToEditor',()=>this.exclusive(()=>this.toEditor()));bind('m5ToReconcile',()=>this.exclusive(()=>this.toReconcile()));bind('m5ToErp',()=>this.exclusive(()=>this.toErp()));bind('m5ExportCsv',()=>this.export('csv'));bind('m5ExportXlsx',()=>this.export('xlsx'));bind('m5ExportDbf',()=>this.export('dbf'));
        bind('m5ReconcileReset',()=>{this.app.scannerReconciliationRows=null;$('m5ReconcileSource').hidden=true;if(this.app.orderRecords.length)this.app._runReconciliation(false);});
        this.restorePromise=this.catalog.restore().then(()=>this.catalogStatus()).catch(e=>this.status('Локальное хранилище: '+e.message,true));this.renderLines();
        document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stopCamera();});window.addEventListener('pagehide',()=>this.stopCamera());
    }
    isScan(value){if(/^(?:\]d2|\]C[01]|\]E0|\(01\)|01\d{14}(?:21|17|10|91))/i.test(value))return true;if(!/^\d{8}$|^\d{13}$|^\d{14}$/.test(value))return false;try{parseScan(value);return true;}catch{return false;}}
    hideSuggestions(){this.searchAbort?.abort();this.searchGeneration=(this.searchGeneration||0)+1;$('m6Suggestions').hidden=true;$('m6Suggestions').replaceChildren();$('m6SearchStatus').textContent='';}
    async suggest(query,remote){this.hideSuggestions();const token=this.searchGeneration,controller=new AbortController();this.searchAbort=controller;await this.restorePromise;if(token!==this.searchGeneration||$('m5ScanInput').value.trim()!==query)return;const current=this.app.records||[];const local=this.catalog.search(query,{current});this.showSuggestions(local);$('m6SearchStatus').textContent=local.length?`Найдено: ${local.length} (до 24 локальных вариантов)`:'Локально не найдено';if(remote&&$('m5Online').checked&&!/^\d+$/.test(query)){ $('m6SearchStatus').textContent+=' · поиск в веб-базах…';const hits=await this.catalog.searchOnline(query,{signal:controller.signal});if(token!==this.searchGeneration||$('m5ScanInput').value.trim()!==query)return;const seen=new Set(local.flatMap(h=>productKeys(h.product)));const merged=local.concat(hits.filter(h=>{const keys=productKeys(h.product);if(keys.some(k=>seen.has(k)))return false;keys.forEach(k=>seen.add(k));return true;}));this.showSuggestions(merged);$('m6SearchStatus').textContent=`Локально: ${local.length}; веб: ${merged.length-local.length}. Отсутствие результата не означает отсутствие товара.`;}}
    showSuggestions(hits){const root=$('m6Suggestions');root.replaceChildren();root.hidden=!hits.length;for(const hit of hits){const p=hit.product,b=el('button');b.type='button';b.className='m6-result';b.append(el('strong',p.NAME),el('span',[p.INN,p.FIRM,p.EAN13||p.GTIN||'Без GTIN',hit.source].filter(Boolean).join(' · ')));b.addEventListener('click',()=>{this.hideSuggestions();$('m5ScanInput').value='';const codes=productKeys(p).filter(k=>k.startsWith('g:')).map(k=>k.slice(2));this.last={scan:{kind:'Поиск по названию',gtin:codes.length===1?codes[0]:'',ean:codes.length===1&&codes[0].startsWith('0')?codes[0].slice(1):''},product:p,source:hit.source};this.renderCard();this.status('Карточка открыта. Для добавления в документ отсканируйте фактический код упаковки.');});root.append(b);}}
    status(msg,error=false){$('m5ScanStatus').textContent=msg;$('m5ScanStatus').classList.toggle('m5-expiry-critical',error);}
    catalogStatus(extra=''){this.app.studio?.catalogChanged();$('m5CatalogStatus').textContent=`Справочник РФ: ${this.catalog.seed.length} поз. · Импортировано: ${this.catalog.rows.length} поз. · Учебная: ${this.catalog.demo.length} поз. ${extra}`;}
    loadDemo(){this.catalog.demo=demoCatalog();this.catalogStatus();this.status('50 учебных позиций готовы');}
    scannerActive(){
        const win=$('winScanner');
        return !!win?.classList.contains('active-window')&&!win.classList.contains('minimized')&&!document.hidden&&!document.querySelector('dialog[open]')&&!$('columnMapperOverlay')&&!!$('commandPaletteModal')?.classList.contains('hidden');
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
        $('m5CameraStart').disabled=phase!=='idle';$('m5CameraStop').disabled=phase==='idle';
        $('m8Viewfinder').hidden=phase==='idle';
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
        if(!this.scannerActive())return;
        this.cancelPhoto();
        try{if(await this.camera.start($('m8CameraSelect').value))await this.refreshCameras();}
        catch(e){$('m5CameraStatus').textContent='Камера: '+e.message;this.status(e.message,true);}
    }
    acceptOptical(value,format){
        if(!this.scannerActive()||this.busyAction)return false;
        if(this.opticalPending>=32){$('m5CameraStatus').textContent='Очередь сканирования заполнена (32). Дождитесь поиска товара.';return false;}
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
    enqueue(value,format='',demo=false){if(this.busyAction)return Promise.resolve();const gen=this.generation;const job=this.pending.then(async()=>{if(gen!==this.generation)return;try{const scan=parseScan(EdgeCaseGuard.scan(value,{format}),format);this.status('Поиск товара…');await this.restorePromise;const current=this.app.records.map(r=>({...r,PRICE2:r.PRICE2??r.PRICE,STOCK:this.app.driver?.id==='price'?r.QNT:r.STOCK}));const result=await this.catalog.lookup(scan,{current,online:!demo&&$('m5Online').checked,demo});if(gen!==this.generation)return;this.last={scan,...result};this.renderCard();if(result.ambiguous){this.status(result.alternatives?.length?result.source+': '+result.alternatives.map(h=>h.NAME+' ('+h.source+')').join('; ')+' · строка не добавлена':'Неоднозначный или неподтверждённый код: уточните каталог. Строка не добавлена.',true);return;}const added=addScan(this.lines,scan,result.product,result.source);this.renderLines();this.status(added?'Сканирование принято':'Повторный SGTIN — не добавлен',!added);this.app.crossPlatform?.playSound(added?'success':'error');this.app.webos5?.notify(added?'Сканирование принято · '+scan.kind:'Повторный код маркировки отклонён');}catch(e){this.status(e.message,true);}});this.pending=job.catch(()=>{});return job;}
    renderCard(){const {scan,product:p,source}=this.last||{scan:{},product:{},source:'Нет сканирования'};$('m5Source').textContent=source;$('m5ProductName').textContent=this.last?(p.NAME||'Неизвестный товар'):'—';const fields={...p,GTIN:scan.gtin||p.GTIN,EAN13:scan.ean||p.EAN13,BARCODE:scan.code||p.BARCODE,SER:scan.batch||p.SER,GDATE:scan.expiry||p.GDATE,SCANTYPE:scan.kind,SGTIN:scan.sgtin,CRYPTO:scan.cryptoTail?`${scan.cryptoKey} / ${scan.cryptoTail}`:''};const dl=$('m5ProductFields');dl.replaceChildren();for(const [k,label] of Object.entries(cardFields)){if(!this.visibleFields.has(k)||k==='NAME')continue;dl.append(el('dt',label),el('dd',display(k==='JNVLP'?(fields[k]===true?'Да (данные источника)':fields[k]===false?'Нет (данные источника)':'Не подтверждено'):fields[k])));}const expiry=expiryStatus(fields.GDATE);$('m5Expiry').textContent=this.last?expiry.label:'';$('m5Expiry').classList.toggle('m5-expiry-critical',expiry.critical);$('m5Ceiling').textContent=this.last?retailEstimate(p,$('m5Region').value).label:'';this.app.studioBus?.scannerCard(this.last);}
    renderLines(){const body=$('m5ScanRows');body.replaceChildren();this.lines.forEach((l,i)=>{const tr=el('tr');const select=el('td'),check=el('input');check.type='checkbox';check.checked=!!l.printSelected;check.setAttribute('aria-label','Выбрать для печати: '+(l.product.NAME||String(i+1)));check.addEventListener('change',()=>{l.printSelected=check.checked;});select.append(check);tr.append(select);const code=l.scan.sgtin||l.scan.ean||l.scan.gtin||l.scan.code;const exp=l.scan.expiry||l.product.GDATE;for(const value of [l.product.NAME?`${l.product.NAME} · ${code}`:code,l.quantity,`${l.scan.batch||l.product.SER||'—'} / ${exp||'—'}`,l.source+(l.transferred?' · передано':'')])tr.append(el('td',value));if(expiryStatus(exp).critical)tr.children[3].classList.add('m5-expiry-critical');const td=el('td'),b=el('button','Удалить');b.type='button';b.addEventListener('click',()=>{if(this.busyAction)return;this.lines.splice(i,1);this.renderLines();});td.append(b);tr.append(td);body.append(tr);});renderFinance($('m7ScannerFinance'),scannerFinanceRows(this.lines));$('m5ScanTotal').textContent=`${this.lines.reduce((a,l)=>a+l.quantity,0)} шт. / ${this.lines.length} строк`;this.app.studio?.scannerChanged();}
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
