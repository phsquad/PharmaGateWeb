/** PharmaGate 2026.3.3 — read-only client tour. No working document, window, storage or camera mutations. */
import { parseScan, lookupRows } from '../domain/scanner_engine.js';
import { RU_PHARMA_CATALOG, RU_BASE_SOURCE } from '../data/ru_pharma_catalog.js';
import { ScannerCamera } from '../engine/scanner_camera.js';
import { FLKEngine } from '../domain/flk_engine.js';
import { getNaklSchema } from '../domain/models.js';
import { ReconcilerService } from './reconciler_service.js';
import { renderProtocol, renderTorg2, summarizeFinance } from './print_forms_service.js';
import { classifyStudioFile } from '../domain/studio_file_classifier.js';
import { encodeShift, decodeShift, packVFS, unpackVFS } from './session_vault.js';

export const TOUR_SEEN_KEY = 'pharmagate_tour_seen_v1';
export const TOUR_INTERVAL = 10000;
export const TOUR_STEPS = Object.freeze([
    {title:'Рабочий стол и Dock 2.0', subtitle:'Mission Control · единая рабочая смена', target:'#m5WorkspaceBar', fallback:'#dockBar #btnStartMenu', description:'Три рабочих стола разделяют приёмку, сканирование и базы. Конвейер показывает следующий шаг; Dock возвращает к открытым инструментам.'},
    {title:'Сканкод / PharmaScan', subtitle:'ZXing · GS1 · базовый справочник РФ', target:'#pgDockPinned [data-app="winScanner"]', description:'Распознайте встроенное учебное изображение. Настоящий EAN Ренгалина связан с локальным справочником. DataMatrix содержит вымышленные серийный номер и криптохвост.'},
    {title:'Редактор EDI и аудит ФЛК', subtitle:'НЕО-ФАРМ · Катрен · Столички', target:'#pgDockPinned [data-app="winEditor"]', description:'Небольшая учебная накладная проверяется штатным движком ФЛК. Авто-ремонт применяется только к копии примера; реальные документы и настройки не меняются.'},
    {title:'Каскадная сверка и ТОРГ-2', subtitle:'Заказ → поставка → расхождения', target:'#pgDockPinned [data-app="winReconcile"]', description:'Сопоставление по артикулу, EAN и наименованию; распределение количества и контроль цены. Из учебных расхождений формируется проект акта и строки отказа.'},
    {title:'Проводник и Session Vault', subtitle:'VFS · классификатор · перенос смены', target:'#pgDockPinned [data-app="winFiles"]', description:'Виртуальные папки собирают оригиналы и документы. Классификатор предлагает маршрут, а .pgsession переносит смену. Здесь проверяется только учебный архив в памяти.'},
    {title:'Протокол ЖНВЛП и аналитика НДС', subtitle:'Печатный проект А4 · финансовая сводка', target:'#pgDockPinned [data-app="winEditor"]', description:'Посмотрите рассчитанные суммы по ставкам 0%, 10%, 20% (историческая) и 22% и проект протокола. Реестровые цены и надбавки в примере условные.'}
].map(Object.freeze));

// Independently generated PNG fixtures from Module 8 acceptance, all serial/crypto bytes synthetic.
export const TOUR_IMAGES = Object.freeze(Object.fromEntries(Object.entries({"data_matrix":{"raw":"\u001d010460700958202321M8aBc12345678\u001d91abcd\u001d92AbC123xYz9AbC123xYz9AbC123xYz9AbC123xYz9Aa12","png":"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"},"ean_13":{"raw":"4607009582023","png":"iVBORw0KGgoAAAANSUhEUgAAAmcAAACqCAIAAABnOX8FAAAC8klEQVR4nO3dwYrCMBRAUSP+/y/H7eCi3JCOtXDOTtTkWQuXrjLmnA8AIHhePQAA3IZqAkClmgBQqSYAVKoJAJVqAkClmgBQqSYAVKoJAJVqAkClmgBQqSYAVKoJAJVqAkD1unqA840x/r78OArtxHeXLG30YWnfnZmXvrt0xtzSUjv/0dK+x2McL/V/1/k3r8bORl+7VY4/vLTRzlI7Q574i3ZOgfzaPXlHnjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwAq1QSASjUBoFJNAKhUEwCqMee8egYAuAfPmgBQqSYAVKoJAJVqAkClmgBQqSYAVKoJAJVqAkClmgBQqSYAVKoJAJVqAkClmgBQqSYAVG9+YmFPeAyb0AAAAABJRU5ErkJggg=="}}).map(([k,v])=>[k,Object.freeze(v)])));

export function tourScan(raw,format){
    const scan=parseScan(raw,format), product=lookupRows(RU_PHARMA_CATALOG,scan.key);
    if(!product||product.ambiguous)throw Error('Учебный код не найден в базовом справочнике');
    return {scan,product:{...product},source:RU_BASE_SOURCE};
}
export function tourInvoice({broken=false}={}){
    const common={NDOC:'731',DATEDOC:'2026-12-08',PODRCD:'001',BILLNUM:'731',BILLDT:'2026-12-08',DATEZ:'2026-12-07',NUMZ:731,NUMGTD:'б/гтд',CNTR:'Россия',FIRM:'Учебный производитель',GDATE:'2030-12-31',DATEMADE:'2026-01-01',MARK:0,demo:true};
    return [
        {...common,NAME:'Учебный товар А (условный ЖНВЛП)',CODEPST:'000101',EAN13:'4607009582023',SER:'TRAIN-A',QNT:4,PRICE1:90,PRICE2N:100,PRICE2:110,NDS:10,SUMSTR:440,SUMSNDS:40,REGPRC:100,JNVLP:true,RETAIL_PRICE:132},
        {...common,NAME:'Учебный товар Б',CODEPST:'000102',EAN13:'4607009582108',SER:'TRAIN-B',QNT:2,PRICE1:90,PRICE2N:100,PRICE2:122,NDS:22,SUMSTR:244,SUMSNDS:44},
        {...common,NAME:'Учебный товар В',CODEPST:'000103',EAN13:'5000158107663',SER:'TRAIN-C',QNT:1,PRICE1:80,PRICE2N:100,PRICE2:100,NDS:0,SUMSTR:100,SUMSNDS:0}
    ].map((r,i)=>broken&&i===0?{...r,SUMSTR:431,SUMSNDS:31}:r);
}
// Do not read the user's FLK rules or write any learned settings.
class TourFLK extends FLKEngine {static getActiveRules(){return {chkAutoMath:true,chkZeroVat:true,chkPadZeros:true,chkGtdRu:true,chkEan13:true,chkExpDate:true,chkCryptoDataMatrix:true};}}
export function tourAudit(profile='neofarm'){
    if(!['neofarm','katren','stolichki'].includes(profile))throw Error('Неизвестный учебный профиль');
    const schema=getNaklSchema(),before=tourInvoice({broken:true}), issues=TourFLK.validateDocument(schema,before,profile);
    const {repairedRecords,fixedCount}=TourFLK.autoRepairRecords(schema,before.map(r=>({...r})),profile);
    return {before,issues,after:repairedRecords.map(r=>({...r,demo:true})),remaining:TourFLK.validateDocument(schema,repairedRecords,profile),fixedCount};
}
export function tourReconcile(){
    const delivered=tourInvoice(), order=delivered.map((r,i)=>({...r,QNT:[5,1,1][i],PRICE:i===1?120:r.PRICE2}));
    return ReconcilerService.reconcile(order,delivered);
}
export function tourClassification(){const rawRecords=[{NAME:'Учебный товар',PRICE:'110',EAN13:'4607009582023',CODEPST:'000101'}];return classifyStudioFile('PRICE.DBF',{rawRecords,rawHeaders:Object.keys(rawRecords[0]),driverId:'price'});}
export function tourShift(){const p=tourScan(TOUR_IMAGES.ean_13.raw,'ean_13');return {magic:'PharmaGateSession',version:1,at:Date.UTC(2026,11,8),profile:'neofarm',editor:{format:'nakl',name:'ДЕМО_НЕ_ДЛЯ_УЧЁТА.dbf',encoding:'cp866',schema:getNaklSchema(),records:tourInvoice(),metaHeader:{},demo:true},scanner:{lines:[{scan:p.scan,product:{...p.product,demo:true},source:'ДЕМО / Тур',quantity:1}],batch:'TOUR-ONLY',last:null},order:[],reconciliationRows:null,notes:'Учебный архив. Не импортировать в рабочую смену.',windows:['winEditor','winScanner'],active:'winEditor',history:{undo:[],redo:[]},vfs:[]};}
export async function tourArchive(){
    const shift=tourShift(), body=new Blob(['NAME;PRICE\nDEMO;110'],{type:'text/csv'});
    // packVFS only sees this synthetic adapter; it never receives the live VFSManager.
    shift.vfs=await packVFS({exportTree:async()=>[{id:'tour-price',parent:'prices',kind:'file',name:'DEMO_PRICE.csv',size:body.size,meta:{type:'price'},body}]});
    const blob=await encodeShift(shift),restored=await decodeShift(blob),files=unpackVFS(restored.vfs);
    if(await files[0].body.text()!==await body.text())throw Error('Нарушена целостность учебного файла');
    return {bytes:blob.size,rows:restored.editor.records.length,scans:restored.scanner.lines.length,files:files.length};
}
const meta={number:'ДЕМО-731',date:'08.12.2026',supplier:'Учебный поставщик',buyer:'Учебная аптека',basis:'УСЛОВНЫЕ ДАННЫЕ · НЕ ДЛЯ УЧЁТА'};
export function tourPrint(kind='protocol'){
    const content=kind==='protocol'?renderProtocol(tourInvoice(),meta,{retailVat:10}):kind==='torg2'?renderTorg2(tourReconcile(),meta):null;
    if(content===null)throw Error('Неизвестная учебная форма');
    // The normal print service rejects demo rows. Preview only, no print/export action.
    return `<article class="pg-tour-paper"><p class="pg-tour-watermark">ДЕМО · НЕ ДЛЯ УЧЁТА · НЕ ДЛЯ ПЕЧАТИ</p>${content}</article>`;
}
export function tourInvitationEligible({seen=false,checkpoints=[],working=false,recovery=false,storageReady=true}={}){
    return storageReady&&!seen&&!working&&!recovery&&Array.isArray(checkpoints)&&checkpoints.length===0;
}
export function moveTourStep(index,delta){return Math.max(0,Math.min(TOUR_STEPS.length-1,index+delta));}
const timeout=(promise,ms=3000)=>new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Хранилище не ответило')),ms);Promise.resolve(promise).then(v=>{clearTimeout(t);resolve(v);},e=>{clearTimeout(t);reject(e);});});
const money=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n);
const make=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=String(text);if(cls)node.className=cls;return node;};
function table(headers,rows){const wrap=make('div',null,'pg-tour-table-wrap'),t=make('table'),h=make('thead'),b=make('tbody'),tr=make('tr');headers.forEach(v=>tr.append(make('th',v)));h.append(tr);for(const row of rows){const r=make('tr');row.forEach(v=>r.append(make('td',v)));b.append(r);}t.append(h,b);wrap.append(t);return wrap;}
function button(text,fn){const b=make('button',text,'pg-tour-button');b.type='button';b.addEventListener('click',fn);return b;}
function result(text=''){const p=make('p',text,'pg-tour-result');p.setAttribute('role','status');return p;}

export class DemoTourService {
    constructor(app,{storage,interval=TOUR_INTERVAL,actionDelay=3200,legacySnapshots=async()=>[]}={}){
        this.app=app;this.storage=storage;this.interval=interval;this.actionDelay=actionDelay;this.legacySnapshots=legacySnapshots;this.index=0;this.active=false;this.playing=false;this.epoch=0;this.sessionSeen=false;
        // Install before existing global shortcuts/drop listeners. The native modal blocks clicks;
        // the capture guards additionally block keyboard commands, clipboard and file drops in the workbench.
        this.onKey=e=>{if(!this.active)return;e.stopImmediatePropagation();if(e.key==='Escape'){e.preventDefault();this.finish();}else if(e.key==='ArrowRight'&&!e.target?.closest?.('select,input,textarea')){e.preventDefault();this.next();}else if(e.key==='ArrowLeft'&&!e.target?.closest?.('select,input,textarea')){e.preventDefault();this.back();}else if((e.ctrlKey||e.metaKey||e.altKey||/^F\d+$/.test(e.key))&&e.key!=='Tab'){e.preventDefault();}};
        this.onExternal=e=>{if(this.active){e.preventDefault();e.stopImmediatePropagation();}};
        window.addEventListener('keydown',this.onKey,true);
        this.externalEvents=['dragenter','dragover','dragleave','drop','paste','cut','copy'];
        for(const type of this.externalEvents)window.addEventListener(type,this.onExternal,true);
        this.onVisibility=()=>{if(document.hidden)this.pause();};document.addEventListener('visibilitychange',this.onVisibility);
        this.onPageHide=()=>this.finish();window.addEventListener('pagehide',this.onPageHide);
    }
    get(id){return document.getElementById(id);}
    getStorage(){return this.storage??globalThis.localStorage;}
    seen(){try{return this.sessionSeen||Boolean(this.getStorage().getItem(TOUR_SEEN_KEY));}catch{return true;}}
    remember(value){this.sessionSeen=true;try{this.getStorage().setItem(TOUR_SEEN_KEY,value);}catch{/* current page still remembers */}this.hideBanner();}
    working(){const a=this.app;return Boolean(a.studio?.editorTouched||a.studio?.editorDemo===false||(a._isDirtySinceSnapshot&&a.studio?.editorDemo!==true)||a.scanner?.lines?.length||a.orderRecords?.length||this.get('gadgetStickyNotesText')?.value?.trim());}
    async init(){
        if(this.initialized)return;this.initialized=true;
        this.dialog=this.get('pgDemoTourDialog');this.banner=this.get('pgTourInvite');if(!this.dialog||!this.banner)return;
        for(const id of ['pgTourStartMenu','pgTourGuide','pgTourMission','pgTourAccept'])this.get(id)?.addEventListener('click',e=>{e.stopPropagation();this.start();});
        this.get('pgTourDismiss').addEventListener('click',()=>this.remember('declined'));
        this.get('pgTourBack').addEventListener('click',()=>this.back());this.get('pgTourNext').addEventListener('click',()=>this.next());this.get('pgTourPlay').addEventListener('click',()=>this.playing?this.pause():this.play());this.get('pgTourFinish').addEventListener('click',()=>this.finish());
        this.dialog.addEventListener('cancel',e=>{e.preventDefault();this.finish();});this.dialog.addEventListener('close',()=>{if(this.active&&!this.dialog.open)this.cleanup();});
        for(const type of ['click','pointerdown','pointerup','input','change','contextmenu'])this.dialog.addEventListener(type,e=>{e.stopPropagation();if(type==='contextmenu')e.preventDefault();});
        this.onLayout=()=>{this.positionBanner();if(this.active)this.layout();};window.addEventListener('resize',this.onLayout);window.visualViewport?.addEventListener('resize',this.onLayout);window.visualViewport?.addEventListener('scroll',this.onLayout);
        if(typeof ResizeObserver==='function'){this.observer=new ResizeObserver(this.onLayout);for(const id of ['pgDesktopViewport','taskbar','osTopBar'])if(this.get(id))this.observer.observe(this.get(id));}
        this.unsubscribe=this.app.studioBus?.subscribe?.(()=>{if(this.working())this.hideBanner();},{immediate:false});
        await this.offer();
    }
    async offer(){
        if(this.seen()||this.working()||this.active)return false;
        const vault=this.app.resilience?.vault;if(!vault?.ready||vault.recovery)return false;
        try{
            const [checkpoints,legacy]=await timeout(Promise.all([vault.store.list(),this.legacySnapshots()]));
            if(!Array.isArray(legacy)||legacy.length||!tourInvitationEligible({seen:this.seen(),checkpoints,working:this.working(),recovery:!!vault.recovery,storageReady:vault.ready})||this.active)return false;
            if(document.querySelector('dialog[open]'))return false;
            this.banner.hidden=false;this.positionBanner();return true;
        }catch{return false;} // Unknown storage state is never treated as a first visit.
    }
    positionBanner(){const b=this.banner;if(!b||b.hidden)return;const r=this.get('pgDesktopViewport')?.getBoundingClientRect();const w=window.innerWidth,h=window.innerHeight;if(r&&r.width>0&&r.height>0){b.style.setProperty('--tour-invite-bottom',`${Math.max(12,h-r.bottom+12)}px`);b.style.setProperty('--tour-invite-right',`${Math.max(12,w-r.right+12)}px`);b.style.setProperty('--tour-invite-width',`${Math.max(0,Math.min(420,r.width-24))}px`);} }
    hideBanner(){if(this.banner)this.banner.hidden=true;}
    start(){
        if(!this.dialog||this.active||document.querySelector('dialog[open]'))return false;
        if(['running','starting'].includes(this.app.scanner?.camera?.phase)||this.app.scanner?.importing||this.app.scanner?.busyAction||this.app.resilience?.vault?.restoring||this.app.studio?.routing){this.app._showToast?.('Перед демо-туром завершите активное сканирование, импорт или восстановление.');return false;}
        this.previousFocus=document.activeElement;this.index=0;this.playing=false;this.active=true;this.epoch++;
        try{this.dialog.showModal();}catch{this.active=false;this.previousFocus=null;return false;}
        this.app.hideTooltip?.();this.remember('accepted');this.render();this.get('pgTourNext').focus({preventScroll:true});return true;
    }
    isCurrent(token){return this.active&&this.epoch===token;}
    back(){if(this.active&&this.index>0){this.index=moveTourStep(this.index,-1);this.render();this.arm();}}
    next(){if(!this.active)return;if(this.index===TOUR_STEPS.length-1){this.finish();return;}this.index=moveTourStep(this.index,1);this.render();this.arm();}
    play(){if(!this.active||document.hidden)return;this.playing=true;this.updatePlay();this.arm();this.scheduleAction();}
    pause(){clearTimeout(this.timer);clearTimeout(this.actionTimer);this.timer=null;this.actionTimer=null;this.playing=false;if(this.dialog)this.updatePlay();}
    updatePlay(){const b=this.get('pgTourPlay');if(b){b.textContent=this.playing?'Ⅱ Пауза':'▶ Авто-обзор';b.setAttribute('aria-pressed',String(this.playing));}}
    arm(){clearTimeout(this.timer);this.timer=null;if(this.active&&this.playing){const token=this.epoch;this.timer=setTimeout(()=>{if(this.isCurrent(token)&&this.playing)this.next();},this.interval);}}
    scheduleAction(){clearTimeout(this.actionTimer);this.actionTimer=null;if(!this.active||!this.playing||!this.autoAction)return;const token=this.epoch,fn=this.autoAction;this.actionTimer=setTimeout(()=>{if(this.isCurrent(token)&&this.playing&&this.autoAction===fn){this.autoAction=null;try{fn();}catch(e){console.warn('[Demo Tour]',e);}}},Math.min(this.actionDelay,Math.max(0,this.interval-1)));}
    finish(){if(!this.active)return;this.cleanup();if(this.dialog.open)this.dialog.close();const previous=this.previousFocus;this.previousFocus=null;if(previous?.isConnected&&previous.getClientRects().length)previous.focus({preventScroll:true});else this.get('pgTourMission')?.focus({preventScroll:true});}
    cleanup(){this.active=false;this.epoch++;this.pause();this.autoAction=null;this.get('pgTourContent')?.replaceChildren();this.get('pgTourSpotlight').hidden=true;}
    destroy(){this.finish();this.hideBanner();this.observer?.disconnect();this.unsubscribe?.();window.removeEventListener('keydown',this.onKey,true);for(const type of this.externalEvents)window.removeEventListener(type,this.onExternal,true);document.removeEventListener('visibilitychange',this.onVisibility);window.removeEventListener('pagehide',this.onPageHide);window.removeEventListener('resize',this.onLayout);window.visualViewport?.removeEventListener('resize',this.onLayout);window.visualViewport?.removeEventListener('scroll',this.onLayout);}
    layout(){
        if(!this.active)return;const step=TOUR_STEPS[this.index],spot=this.get('pgTourSpotlight'),card=this.get('pgTourCard');
        let rect=null;const selectors=[step.target,step.fallback].filter(Boolean);
        for(const selector of selectors){const n=document.querySelector(selector);if(!n||!n.getClientRects().length||getComputedStyle(n).visibility==='hidden')continue;const r=n.getBoundingClientRect();const host=n.closest('#dockBar,#osTopBar');const hr=host?.getBoundingClientRect();if(hr&&(r.left<hr.left-1||r.top<hr.top-1||r.right>hr.right+1||r.bottom>hr.bottom+1))continue;if(r.width>=8&&r.height>=8&&r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1){rect=r;break;}}
        // Keep private document content dimmed. Only fixed system navigation can be exposed.
        const w=innerWidth,h=innerHeight;let l=0,t=0,r=0,b=0;
        if(rect){l=Math.max(0,rect.left-5);t=Math.max(0,rect.top-5);r=Math.min(w,rect.right+5);b=Math.min(h,rect.bottom+5);}
        const masks=[this.get('pgTourMaskTop'),this.get('pgTourMaskRight'),this.get('pgTourMaskBottom'),this.get('pgTourMaskLeft')];
        const box=(n,x,y,width,height)=>{Object.assign(n.style,{left:`${x}px`,top:`${y}px`,width:`${Math.max(0,width)}px`,height:`${Math.max(0,height)}px`});};
        if(rect){box(masks[0],0,0,w,t);box(masks[1],r,t,w-r,b-t);box(masks[2],0,b,w,h-b);box(masks[3],0,t,l,b-t);box(spot,l,t,r-l,b-t);spot.hidden=false;}else{box(masks[0],0,0,w,h);for(const m of masks.slice(1))box(m,0,0,0,0);spot.hidden=true;}
        // Card stays between TopBar and Dock; for a vertical Dock it remains in the physical desktop viewport.
        const area=this.get('pgDesktopViewport')?.getBoundingClientRect();const usable=area&&area.width>80&&area.height>120?area:{left:0,top:0,right:w,bottom:h,width:w,height:h};
        card.style.setProperty('--tour-card-x',`${usable.left+usable.width/2}px`);card.style.setProperty('--tour-card-y',`${usable.top+usable.height/2}px`);card.style.setProperty('--tour-card-w',`${Math.max(0,Math.min(800,usable.width-24))}px`);card.style.setProperty('--tour-card-h',`${Math.max(0,usable.height-24)}px`);
    }
    render(){
        clearTimeout(this.actionTimer);this.actionTimer=null;this.autoAction=null;this.epoch++;const token=this.epoch,step=TOUR_STEPS[this.index],content=this.get('pgTourContent');
        this.get('pgTourStep').textContent=`Шаг ${this.index+1} из ${TOUR_STEPS.length}`;this.get('pgTourProgress').value=this.index+1;this.get('pgTourTitle').textContent=step.title;this.get('pgTourSubtitle').textContent=step.subtitle;this.get('pgTourDescription').textContent=step.description;
        this.get('pgTourBack').disabled=this.index===0;this.get('pgTourNext').textContent=this.index===TOUR_STEPS.length-1?'Готово ✓':'Далее →';this.updatePlay();content.replaceChildren();content.closest('.pg-tour-body').scrollTop=0;
        try{[this.desktop,this.scan,this.editor,this.reconcile,this.files,this.print][this.index].call(this,content,token);}catch(e){content.replaceChildren(result('Учебный пример недоступен: '+e.message));}
        this.layout();this.scheduleAction();
    }
    desktop(root){
        const row=make('div',null,'pg-tour-workspaces');['1 · Приёмка','2 · Сканкод и сверка','3 · Базы и схемы'].forEach(s=>row.append(make('span',s)));root.append(row);
        const stages=make('ol',null,'pg-tour-pipeline');['Сканкод','Накладная EDI','Аудит ФЛК','Сверка','ERP и печать'].forEach((s,i)=>{const li=make('li');li.append(make('b',i+1),make('span',s));stages.append(li);});root.append(stages,result('Следующее действие: начать приёмку. Вы можете перемещаться по туру, не меняя рабочего пространства.'));
    }
    scan(root,token){
        const body=make('div',null,'pg-tour-scan-grid'),image=make('img',null,'pg-tour-code-image'),status=result('Выберите учебный формат. Камера не включается.'),detail=make('div',null,'pg-tour-product'),actions=make('div',null,'pg-tour-actions');image.alt='Учебный штрихкод';body.append(image,detail);root.append(actions,body,status);
        let attempt=0;
        const run=async format=>{const generation=++attempt;const f=TOUR_IMAGES[format];image.src='data:image/png;base64,'+f.png;image.alt=format==='ean_13'?'EAN-13 Ренгалина':'Синтетический GS1 DataMatrix';detail.replaceChildren();status.textContent='Распознавание встроенного PNG…';const current=()=>this.isCurrent(token)&&generation===attempt;
            const preview=(raw,fmt,label)=>{const {scan,product,source}=tourScan(raw,fmt);detail.replaceChildren(make('b',product.NAME),make('span',source),make('span',`${scan.kind} · GTIN ${scan.gtin}`),make('span',product.FIRM||'Производитель не указан'));status.textContent=label+' · В рабочий скан-лист ничего не добавлено.';};
            try{const bytes=Uint8Array.from(atob(f.png),c=>c.charCodeAt(0)),blob=new Blob([bytes],{type:'image/png'});const camera=new ScannerCamera(document.createElement('video'),()=>{},()=>{},{media:null});const decoded=await camera.decodeImage(blob,{isCurrent:current,onProgress:s=>{if(current())status.textContent=s;}});if(!current())return;const expected=tourScan(f.raw,format).scan,actual=decoded?tourScan(decoded.rawValue,decoded.format).scan:null;if(actual&&actual.kind===expected.kind&&actual.key===expected.key&&actual.sgtin===expected.sgtin&&actual.cryptoKey===expected.cryptoKey&&actual.cryptoTail===expected.cryptoTail)preview(decoded.rawValue,decoded.format,'PNG распознан: '+decoded.decoder);else preview(f.raw,format,'Показ по известной учебной строке (изображение не распознано)');}catch(e){if(current())preview(f.raw,format,'Симуляция ввода: локальный декодер недоступен');}};
        actions.append(button('EAN-13 · фото',()=>run('ean_13')),button('GS1 DataMatrix · фото',()=>run('data_matrix')));void run('ean_13');this.autoAction=()=>void run('data_matrix');
    }
    editor(root){const actions=make('div',null,'pg-tour-actions'),select=make('select');select.setAttribute('aria-label','Учебная аптечная сеть');for(const [v,n] of [['neofarm','НЕО-ФАРМ'],['katren','Катрен'],['stolichki','Столички']]){const o=make('option',n);o.value=v;select.append(o);}const view=make('div'),status=result();let repaired=false;
        const update=()=>{const audit=tourAudit(select.value),rows=repaired?audit.after:audit.before,issues=repaired?audit.remaining:audit.issues;view.replaceChildren(table(['Товар','Кол-во','Цена','НДС','Сумма'],rows.map(r=>[r.NAME,r.QNT,money(r.PRICE2),`${r.NDS}%`,money(r.SUMSTR)])));status.textContent=`Замечаний ФЛК: ${issues.length}. ${repaired?`Авто-ремонт: ${audit.fixedCount} правок.`:'Учебная ошибка: неверная сумма первой строки.'}`;if(issues.length)view.append(make('p',issues.slice(0,2).map(i=>i.userText).join(' · '),'pg-tour-muted'));};
        select.addEventListener('change',()=>{repaired=false;update();});actions.append(select,button('Авто-ремонт примера',()=>{repaired=true;update();}),button('Вернуть пример',()=>{repaired=false;update();}));root.append(actions,view,status);update();this.autoAction=()=>{repaired=true;update();};}
    reconcile(root){const report=tourReconcile();root.append(table(['Событие','Товар','Заказ','Поставка'],report.discrepancies.map(d=>[d.badge,d.name,d.ordered,d.delivered])),result(`Исполнение заказа: ${report.fulfillmentRatePercent}% · Строки otkaz.dbf: ${report.otkazRecords.length}. Файлы не создаются.`));const preview=make('div',null,'pg-tour-preview');const show=()=>{preview.innerHTML=tourPrint('torg2');};root.append(button('Предпросмотр проекта ТОРГ-2',show),preview);this.autoAction=show;}
    files(root,token){const info=tourClassification(),folders=make('div',null,'pg-tour-folder-grid');for(const name of ['📥 Входящие накладные','🏷 Прайс-листы сетей','📉 Дефектура и отказы','🗄 Базы Access / SQLite','🖨 Акты и печать','🗑 Корзина'])folders.append(make('span',name));root.append(folders,result(`Учебный PRICE.DBF → ${info.reason} → папка прайсов`));const status=result('Сжатие и восстановление проверяются без файловой системы.');const b=button('Проверить .pgsession в памяти',async()=>{b.disabled=true;status.textContent='Сжатие Gzip…';try{const p=await tourArchive();if(this.isCurrent(token))status.textContent=`Gzip: ${p.bytes} байт · восстановлено ${p.rows} строк EDI и ${p.scans} скан, ${p.files} файл VFS · ничего не записано.`;}catch(e){if(this.isCurrent(token))status.textContent='Архив не сформирован: '+e.message;}finally{if(this.isCurrent(token))b.disabled=false;}});root.append(b,status);this.autoAction=()=>{if(!b.disabled)b.click();};}
    print(root){const f=summarizeFinance(tourInvoice());root.append(table(['Ставка','Без НДС','НДС','С НДС'],f.groups.map(g=>[`${g.rate}%`,money(g.net),money(g.vat),money(g.gross)])),result(`Итого с НДС: ${money(f.total.gross)} · ${f.packages} упаковок. Все суммы условные.`));const preview=make('div',null,'pg-tour-preview');preview.innerHTML=tourPrint('protocol');root.append(preview);}
}
