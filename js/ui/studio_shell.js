import { DbfDoctorEngine } from '../engine/dbf_doctor_engine.js';
import { APP_CONFIG } from '../engine/app_config.js';
import {terminalFrames} from '../services/phone_terminal_bridge.js';
import {readRole,writeRole,legacyRole,readInclusive,writeInclusive,HABIT_TOOLS,MAIN_STEPS,UI_SHELLS,UI_MODULES,safeGet,safeSet,readShell,readUIPrefs,effectiveDpi,resourcePolicy,readComments,cleanComments,exportPreferences,importPreferences,portablePreferences} from '../services/smart_habits_engine.js';
import { EdgeCaseGuard } from '../engine/edge_case_guard.js';
/** Cloud Desktop OS Edition — integration controller over the existing operational modules. */
import { workflow } from '../engine/studio_bus.js';
import { VFSManager, queryNodes, isUnder, classifyFolder } from '../services/vfs_manager.js';
import { StudioDialogs, SmartFileClassifierDialog, CrossModuleSyncDialog } from './studio_dialogs.js';
import { classifyStudioFile } from '../domain/studio_file_classifier.js';
import { UniversalImporter } from '../services/universal_importer.js';
import { readCatalogFile } from '../services/scanner_catalog.js';
import { SQLiteWasmService } from '../services/sqlite_wasm_service.js';
import { FormatRegistry } from '../domain/formats/format_registry.js';
import { FieldRule, DocumentSchema } from '../domain/models.js';
import { ProfileManager } from '../domain/network_profiles.js';
import { invoiceRows } from '../domain/scanner_engine.js';
import { amount } from '../services/print_forms_service.js';
import { normalizeGlassOpacity } from '../services/webos_module5.js';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
const button=(text,fn,cls='')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;};
const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
const rub=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n||0);
const fmtDate=n=>n?new Date(n).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'—';
const size=n=>n==null?'—':n<1024?`${n} Б`:n<1048576?`${(n/1024).toFixed(1)} КБ`:`${(n/1048576).toFixed(1)} МБ`;
const preferenceFields={dpi:'pg41Dpi',font:'pg41Font',cursor:'pg41Cursor',autoTheme:'pg41AutoTheme',resource:'pg41Resource'};
const groupDefs=[['Операции',['winScanner','winEditor','winWizard','winReconcile']],['Данные и файлы',['winFiles','winDb','winSchema','winPrice']],['Контроль и ОС',['winInspector','winSettings','winKb','winGuide']]];
const stageNames=['Сканирование','Накладная','Проверка ошибок','Сверка с заказом','Учёт и печать'];
const proWindows=new Set(['winSchema','winInspector','winDbfDoctor','winDoctor','m5AppStack']);
const stageWindows=['winScanner','winEditor','winInspector','winReconcile','winDb'];
const colors={'':'Без метки',blue:'Синяя',green:'Зелёная',amber:'Янтарная',rose:'Розовая',violet:'Фиолетовая'};
const typeNames={nakl:'Накладная',price:'Прайс',otkaz:'Отказ',scanner:'Сканкод',order:'Заказ',registry:'Реестр',database:'База данных',print:'Печатная форма',file:'Оригинал'};
const statuses={valid:'100% валиден (локальная ФЛК)',issues:'Есть ошибки / замечания',pending:'Не проверен',demo:'Учебный документ','not-applicable':'ФЛК не применяется'};
const folderIcons={root:'⌂',incoming:'↓',prices:'₽',refusals:'↘',databases:'▤',prints:'▧',trash:'⌫'};
function ownRows(rows){return rows.map(r=>({...r}));}
function snapshotName(name){return String(name||'Документ').replace(/[\\/\x00-\x1f]/g,'_').slice(0,200)+'.pgdoc.json';}
const isEditorCopy=node=>node?.meta?.route==='editor-snapshot';
const isScannerCopy=node=>node?.meta?.route==='scanner-snapshot';
const fileLabel=node=>isEditorCopy(node)||isScannerCopy(node)
    ? node.name.replace(/\.pgdoc( \(\d+\))?\.json$/i,'$1') : node.name;
function fileKind(node){
    if(node.kind==='folder')return 'Папка';
    if(isEditorCopy(node))return 'Рабочая копия';
    if(isScannerCopy(node))return 'Список приёмки';
    if(node.meta?.type==='print')return 'Печатная форма';
    if(node.meta?.assetRole==='export')return 'Выгрузка';
    if(node.meta?.assetRole==='original'||node.meta?.type==='file'||node.meta?.route&&node.meta.route!=='preview')return 'Исходный файл';
    return typeNames[node.meta?.type]||'Файл';
}
function validateSnapshot(p){
    if(p?.version!==1||!['editor','scanner'].includes(p.kind)||!Array.isArray(p.kind==='editor'?p.records:p.lines))throw Error('Неизвестный формат снимка студии');
    if(p.kind==='editor'&&(!['nakl','price','otkaz'].includes(p.format)||!p.schema||!Array.isArray(p.schema.fields)||!p.schema.fields.length||!p.records.every(r=>r&&typeof r==='object'&&!Array.isArray(r))))throw Error('Некорректная схема или строки снимка');
    if(p.kind==='scanner'&&!p.lines.every(l=>l&&l.scan&&l.product&&typeof l.source==='string'&&Number.isFinite(l.quantity)&&l.quantity>0))throw Error('Некорректные строки Сканкода');
    return p;
}
export class ResourceGovernor {
    constructor(app,profile,shell){this.app=app;this.profile=profile;this.shell=shell;}
    init(){if(this.ready)return;this.ready=true;this.refresh=()=>this.sync();document.addEventListener('visibilitychange',this.refresh);window.addEventListener('resize',this.refresh);this.sync();}
    sync(){const body=document.body,widgets=$('desktopGadgetsLayer');const inclusive=body.dataset.pgUiInclusive==='true';const visible=!inclusive&&!!widgets&&widgets.getClientRects().length>0&&getComputedStyle(widgets).display!=='none'&&body.dataset.pgComplexity==='expert'&&!body.classList.contains('pg41-focus');const profile=this.profile(),conserve=profile==='auto'&&(navigator.connection?.saveData||navigator.deviceMemory&&navigator.deviceMemory<=4);const p=resourcePolicy(this.shell(),conserve||inclusive?'eco':profile,!document.hidden,visible);body.classList.toggle('pg41-no-effects',!p.effects);body.dataset.pg41Pulse=p.pulse?'on':'off';this.app.crossPlatform?._syncHardwarePulse?.();if(document.hidden||this.shell()==='tty-terminal'||!$('winScanner')?.classList.contains('active-window')){if(this.app.scanner?.camera?.phase!=='idle')this.app.scanner?.stopCamera();}return p;}
}
export class StudioShell {
    constructor(app,{vfs=new VFSManager()}={}){
        this.app=app;this.bus=app.studioBus;this.vfs=vfs;this.dialogs=new StudioDialogs();this.classifier=new SmartFileClassifierDialog(this.dialogs);this.syncDialog=new CrossModuleSyncDialog(this.dialogs);
        this.parent='root';this.selected=null;this.nodes=[];this.editorId=uid();this.scannerArchivePrefix=uid();this.editorDemo=true;this.editorTouched=false;this.editorSavedRevision=-1;this.scannerSavedRevision=-1;this.saveQueue=Promise.resolve();this.routing=false;this.lastFilesRefresh=0;this.closed=false;
    }
    init(){
        if(this.initialized)return;this.initialized=true;
        document.body.classList.add('pg-studio-shell');this.setupLauncher();this.setupFiles();this.setupControls();this.setupLinks();this.setupAdaptiveShell();this.setupShell41();this.setupWorkspace();
        this.vfs.subscribe(()=>this.refreshFiles());this.refreshFiles();
        this.bus.subscribe((state,event,old)=>{
            this.render(state);this.renderHabits();
            if(this.suspendSnapshots)return;
            if(event.type==='editor.changed'&&this.editorTouched){this.scheduleEditor();if(old&&state.editor.rows)this.noticeDocumentChange(state);}
            if(event.type==='editor.audit'&&this.editorTouched)this.scheduleEditor();
            if(event.type==='scanner.changed'&&state.scanner.rows)this.scheduleScanner();
            if(event.type==='editor.changed'||event.type==='scanner.changed')this.scheduleReconciliation();
        });
        this.app.kernel.subscribe(()=>this.syncWorkspace());
        this.app.scanner?.restorePromise?.then(()=>this.catalogChanged()).catch(e=>this.fail(e));
        window.addEventListener('pagehide',()=>{this.flushEditor().catch(()=>{});this.flushScanner().catch(()=>{});});
        document.addEventListener('visibilitychange',()=>{if(document.hidden){this.flushEditor().catch(()=>{});this.flushScanner().catch(()=>{});}});
        this.editorChanged({initial:true});this.auditChanged(this.app.issues,false);this.scannerChanged();this.catalogChanged();
    }
    fail(error){const message=EdgeCaseGuard.environment(error);this.app._showToast('Студия: '+message);return false;}
    storageError(error){if(this.editorSavedRevision!==this.bus.getState().editor.revision&&!this.editorDemo)$('pgDocumentSaveState').textContent='Не удалось сохранить рабочую копию';this.bus.publish('storage.error',{message:error?.message||String(error)});this.fail(error);}
    run(fn){return Promise.resolve().then(fn).catch(e=>this.fail(e));}
    setupAdaptiveShell(){
        if(this.adaptiveInitialized)return;this.adaptiveInitialized=true;
        this.habits=this.app.habits;this.habits.onChange=()=>{this.renderHabits();this.renderPins41?.();};
        const main=['winScanner','winEditor','winReconcile','winFiles','winDb','winSettings'];
        const names=['📷 Сканкод','📄 Накладная','⚖ Сверка','📁 Файлы','🗄 Базы и Формы','⚙ Настройки'];
        for(const [i,id] of main.entries()){
            const b=button(names[i],()=>{this.app.openApp(id);if($('startMenu').style.display==='flex')this.app.toggleStartMenu();},'pg40-control');b.dataset.pg40Open=id;$('pg40CleanNav').append(b);
        }
        $('pg40MobileNav').addEventListener('click',e=>{const b=e.target.closest('[data-pg40-open]');if(b)this.app.openApp(b.dataset.pg40Open);});
        $('pg40MobileMenu').onclick=e=>{e.stopPropagation();this.app.toggleStartMenu();};$('pg40Home').onclick=()=>{if(this.app.kernel.getState().zen_focus)this.app.kernel.setDriver('zen_focus',false);$('pgShowDesktop').click();};
        for(const control of document.querySelectorAll('[data-role-select]'))control.addEventListener('change',e=>this.setRole(e.target.value));
        for(const toggle of document.querySelectorAll('[data-inclusive-toggle]'))toggle.addEventListener('click',()=>this.setInclusive(!this.inclusive));
        $('pgControlTheme').closest('label').dataset.uiAlias='';
        for(const id of ['settingEncoding','m6Proxy','m6NationalTemplate','m6PublicFallback','pg37Connection','pg34Token']){
            const field=$(id);if(field?.closest('label'))field.closest('label').dataset.uiMin='pro';
        }
        $('m5FieldSettings')?.closest('details')?.setAttribute('data-ui-min','pro');
        for(const node of document.querySelectorAll('.m6-online,[data-pg34-terminal],[data-m5-terminal]'))node.dataset.uiMin='pro';
        for(const id of ['tabDesktop','tabFlk','tabShortcuts'])document.querySelector(`#settingsNavTabs [data-tab="${id}"]`)?.setAttribute('data-ui-min','pro');
        for(const item of document.querySelectorAll('#winSchema,#winInspector,#m5StackDialog,[data-app="winSchema"],[data-app="winInspector"],[data-app="m5AppStack"]'))item.dataset.uiMin='pro';
        for(const dialog of document.querySelectorAll('dialog'))if(!dialog.hasAttribute('aria-label')&&!dialog.hasAttribute('aria-labelledby')){
            const title=dialog.querySelector('h2,h3,header strong');
            if(title)dialog.setAttribute('aria-label',title.textContent.trim());
        }
        $('pg40Widgets').onclick=()=>{const v=this.role!=='pro'?!document.body.classList.toggle('pg50-widgets-off'):document.body.classList.toggle('pg40-widgets-open');$('pg40Widgets').setAttribute('aria-expanded',String(v));this.governor41?.sync();};
        $('pg40Split').onclick=()=>{const wins=[...document.querySelectorAll('.os-window:not(.minimized)')];if(wins.length<2){this.app.openApp(wins[0]?.id==='winEditor'?'winScanner':'winEditor');}this.app.windowEngine?.splitActive();};
        $('pg40HabitsEnabled').checked=this.habits.state.enabled;$('pg40HabitsEnabled').onchange=e=>this.habits.setEnabled(e.target.checked);
        $('pg40HabitsReset').onclick=async()=>{if(await this.dialogs.confirm('Очистить локальные шаблоны визитов и частоту действий? Документы и реестр не изменятся.'))this.habits.reset();};
        $('pg40Update').onclick=()=>this.run(()=>this.app.scanner.updateAgentPWA());
        $('pg40SettingsAgent').onclick=()=>this.openScannerSettings('agent');$('pg40SettingsPharmacy').onclick=()=>this.openScannerSettings('pharmacy');
        this.groupSettings();this.prepareEditorTools();this.prepareScannerSettings();
        document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;if(Object.hasOwn(HABIT_TOOLS,b.id))this.habits.recordTool(b.id);if(Object.hasOwn(MAIN_STEPS,b.id))this.habits.recordStep(b.id);},true);
        this.setRole(readRole());this.setInclusive(readInclusive());
    }
    groupSettings(){
        const root=$('settingsNavTabs');
        const links=[...root.querySelectorAll('[data-tab]')];
        const groups = [
            ['Вид и окна',['tabPersonalization','tabDesktop']],
            ['Рабочие привычки',['tabOptimization','tabShortcuts','tabSounds']],
            ['Подключение',['tabCloud40']],
            ['Документы и данные',['tabFlk','tabStorage']],
            ['Программа',['tabSystem','tabTime']]
        ];
        const descriptions={tabPersonalization:'Оболочка, DPI и стиль',tabOptimization:'Нагрузка и привычки',tabShortcuts:'Горячие клавиши',tabCloud40:'Облако, Google Таблицы и ТСД',tabFlk:'Аптека, ФЛК и система'};
        const names={tabPersonalization:'Оформление',tabDesktop:'Рабочий стол',tabSounds:'Звуки',tabOptimization:'Производительность',tabShortcuts:'Клавиши',tabCloud40:'Облако и ТСД',tabFlk:'Проверка документов',tabSystem:'Система и ОС',tabStorage:'Данные и сессии',tabTime:'Дата и время'};
        for(const [id,name] of Object.entries(names)){
            const link=links.find(b=>b.dataset.tab===id);
            if(link){link.title=descriptions[id]||name;link.textContent=name;link.setAttribute('aria-current',id==='tabPersonalization'?'page':'false');root.append(link);}
        }
        for(const [label,keys] of groups){
            const section=el('section');section.className='pg90-settings-group';section.setAttribute('aria-label',label);
            section.append(el('strong',label),...keys.map(key=>links.find(link=>link.dataset.tab===key)).filter(Boolean));
            root.append(section);
        }
        const habits=$('pg40HabitsEnabled').closest('label'),reset=$('pg40HabitsReset'),note=habits.nextElementSibling;const target=$('pg41HabitPins');target.before(habits);if(note?.tagName==='P')target.before(note);target.before(reset);const level=$('pg40ComplexitySettings').closest('label');$('tabSystem').prepend(level);
    }
    setupAppearance(){
        const cp=this.app.crossPlatform, themes=Object.entries(cp.themeNames);
        const first=$('tabPersonalization'), desktop=$('tabDesktop');
        $('winSettings').querySelector('[data-release]').textContent='Версия: '+APP_CONFIG.version;
        first.querySelector('.pg40-settings-card')?.setAttribute('data-ui-alias','');
        first.querySelector('[data-m5-customization]')?.setAttribute('data-ui-alias','');
        first.querySelector('.pg-settings-live')?.setAttribute('data-ui-alias','');
        $('pg41AutoTheme').closest('label').querySelector('small').textContent='Дневная тема действует с 07:00 до 19:00.';
        const themeBox=$('themePickerContainer').parentElement;
        themeBox.classList.add('appearance51');
        themeBox.querySelector('h3').textContent='Цвет и плотность';
        themeBox.querySelector('p').textContent='Одна палитра для всех приложений.';
        const panel=el('div',null,'choices51');
        themeBox.append(panel);
        const field=(key,title,values,initial,change)=>{
            const label=el('label',title),select=el('select');
            select.dataset.choice=key;
            for(const [id,name] of values)select.add(new Option(name,id));
            const chosen=initial||safeGet('pg_ui_'+key);
            if(values.some(([id])=>id===chosen))select.value=chosen;
            select.onchange=()=>{
                safeSet('pg_ui_'+key,select.value);
                change?.(select.value);
                this.syncWorkspace();
            };
            label.append(select);panel.append(label);return select;
        };
        this.day51=field('day','Днём · с 07:00',themes.slice(0,3),null,()=>this.applyAutoTheme41());
        this.night51=field('night','Ночью · с 19:00',themes.slice(3),null,()=>this.applyAutoTheme41());
        this.accent51=field('accent','Акцент',[['blue','Синий'],['emerald','Изумрудный'],['amber','Янтарный'],['violet','Фиолетовый'],['coral','Коралловый']],cp.accentColor,v=>cp.setAccentColor(v,false));
        this.radius51=field('radius','Углы',[['10','Сбалансированные · 10 px'],['4','Строгие · 4 px'],['16','Мягкие · 16 px']]);
        this.density51=field('density','Плотность',[['normal','Обычная'],['compact','Компактная'],['large','Крупная']],
            ({standard:'normal',compact:'compact',spacious:'large'})[cp.uiDensity],
            value=>cp.setUiDensity(({normal:'standard',compact:'compact',large:'spacious'})[value],false));
        const card=first.querySelector('.pg41-card');
        card.querySelector('h2').textContent='Оформление и оболочка';
        card.querySelector('p').textContent='При смене оболочки открытые документы сохраняются.';
        const preview=$('pg41StylePreview');
        const layout=el('div',null,'appearance-layout');
        first.prepend(layout);
        const controls=el('div',null,'appearance-main');
        layout.append(controls,preview);
        controls.append(themeBox,card);
        panel.prepend($('pg41AutoTheme').closest('label'));
        const glass=desktop.querySelector('[data-m5-glass]').closest('label');
        glass.firstChild.textContent='Непрозрачность окон';
        glass.classList.add('glass51');
        const glassNote=glass.nextElementSibling;
        if(glassNote?.classList.contains('pg50-note'))glassNote.remove();
        const accent=desktop.querySelector('[data-m5-accent]').closest('label');
        accent.hidden=true;
        if(accent.nextElementSibling?.classList.contains('pg50-note'))accent.nextElementSibling.hidden=true;
        panel.append(glass);
        if(glass.nextElementSibling?.classList.contains('pg50-note'))glass.nextElementSibling.hidden=true;
        const wp=$('wallpaperPickerContainer').closest('#tabPersonalization > div:not(.appearance-layout)');
        if(wp){wp.classList.add('wallpapers51');controls.append(wp);}
        const extra=el('details',null,'dpi51');
        extra.append(el('summary','Дополнительные параметры масштаба'));
        const zoom=$('scaleSlider').closest('#tabPersonalization > div:not(.appearance-layout)');
        if(zoom){extra.append(zoom);controls.append(extra);}
        const surface=el('div',null,'preview51');
        preview.prepend(el('h3','Живой предпросмотр'),surface);
        this.previewSurface=surface;
        surface.append(el('strong','PharmaGate'),this.previewWindow,el('small','2 позиции  ·  Проверено'));
        this.previewWindow.textContent='Открыть накладную';
        this.applyAutoTheme41();
    }
    syncAppearance(){
        if(!this.radius51)return;
        const cp=this.app.crossPlatform,root=document.documentElement;
        root.dataset.radius=this.radius51.value;
        root.dataset.density=this.density51.value;
        this.accent51.value=cp.accentColor;
        const automatic=this.prefs41.autoTheme==='on';
        this.day51.disabled=this.night51.disabled=!automatic;
        const classic=this.shell41==='retro-os'||['matrix','nebula'].includes(cp.activeTheme);
        const skin=classic?'linux':cp.configuredOs&&cp.configuredOs!=='auto'?cp.configuredOs:
            this.shell41==='modern-os'?'macos':this.shell41==='app'?'windows':cp.getEffectiveOs();
        root.dataset.skin=skin;
        $('settingOsPersona').value=cp.configuredOs||'auto';
        const modern=this.shell41==='modern-os';
        const wp=document.querySelector('.wallpapers51');
        const glass=$('winSettings').querySelector('.glass51');
        glass.hidden=!modern;
        if(wp)wp.hidden=!modern;
        this.previewSurface.dataset.skin=skin;
        this.previewSurface.querySelector('strong').textContent=({macos:'macOS',windows:'Windows',linux:'Linux'})[skin]+' · '+cp.themeNames[cp.activeTheme];
        this.previewSurface.className='preview51 '+([...document.body.classList].find(c=>c.startsWith('wp-'))||'');
        this.previewSurface.style.setProperty('--wallpaper-preview',modern?getComputedStyle(document.body.classList.contains('wp-deep-space')?$('desktopArea'):document.body).backgroundImage:'none');
        this.previewSurface.querySelector('small').textContent=this.accent51.selectedOptions[0].text+' · '+this.density51.selectedOptions[0].text+' · '+this.radius51.value+' px';
    }
    setupModules(){
        const summaries=[];
        for(const id of ['winEditor','winReconcile']){
            const win=$(id), nav=win.querySelector('.pg50-nav');
            const total=el('output',null,'totals51');
            win.querySelector('.win-resizer')?.before(total);
            summaries.push(total);
            const filter=id==='winEditor'?$('gridSearchInput'):el('input');
            filter.classList.add('filter51');
            filter.type='search';
            filter.placeholder=id==='winEditor'?'Поиск в накладной':'Поиск расхождений';
            filter.setAttribute('aria-label',filter.placeholder);
            if(id==='winReconcile')filter.oninput=()=>{
                const q=filter.value.trim().toLocaleLowerCase('ru');
                if(!q)this.app.reconcilerGrid?.clearFilter();
                else this.app.reconcilerGrid?.setFilter(row=>Object.values(row).some(v=>String(v).toLocaleLowerCase('ru').includes(q)));
            };
            nav.querySelector('details').before(filter);
            const inspect=el('aside',null,'inspect51');
            inspect.append(el('strong',id==='winEditor'?'О накладной':'О поставке'),el('p'));
            total.before(inspect);
            nav.querySelector('details').before(button('Сводка',()=>win.classList.toggle('show51'),'inspect-toggle51'));
        }
        this.bus.subscribe(s=>{
            for(const [i,out] of summaries.entries()){
                const src=i&&s.reconcile.source==='scanner'?s.scanner:s.editor;
                const f=src.finance;
                out.textContent='Строки: '+src.rows+'   ·   Количество: '+(f.packages??'—')+'   ·   Сумма с НДС: '+rub(f.total.gross);
                out.previousElementSibling.querySelector('p').textContent=out.textContent+' · '+(i?'Расхождений: '+s.reconcile.discrepancies:'Замечаний: '+s.editor.issues);
            }
        });
        const samples=[
            ['winSchema','Конструктор схем','Задайте поля DBF и длину каждого значения.'],
            ['winSchema','DBF Doctor','Убедитесь, что значения помещаются в поля файла.'],
            ['winDb','База товаров SQLite','Откройте базу или выберите таблицу для просмотра.'],
            ['winInspector','Инспектор правок','Сравните исходные и предложенные значения.']
        ];
        for(const [index,[id,title,hint]] of samples.entries()){
            if(index===1)continue; // Both schema examples used the same DBF Doctor dataset.
            const win=$(id);
            let host=win.querySelector('.samples51');
            if(!host){host=el('section',null,'samples51');host.dataset.uiMin='pro';
                if(id==='winDb')win.querySelector('[data-access-legacy]').prepend(host);
                else win.querySelector('.pg50-nav').after(host);}
            const card=el('div'),load=button('Открыть пример',()=>this.run(()=>this.openSample51(index,title)));
            card.append(el('strong',title),el('span',hint),load);
            host.append(card);
        }
    }
    async openSample51(index,title){
        const dialog=el('dialog',null,'sample-dialog51'),table=el('table');
        dialog.setAttribute('aria-label',title);
        const row=(values,tag='td')=>{
            const tr=el('tr');
            for(const value of values)tr.append(el(tag,value));
            table.append(tr);
        };
        let note='';
        if(index<2){
            const fields=[{name:'NAME',length:4,type:'C'},{name:'QNT',type:'N',length:8,decimal:0}];
            const data=[{NAME:'Аптека',QNT:12}];
            const report=DbfDoctorEngine.analyzeSchemaVsData({fields},data);
            row(['Поле','Тип','Лимит','Занято','Рекомендация'],'th');
            for(const f of report)row([f.fieldName,f.type,f.currentLength,f.maxActualLength,f.recommendedLength]);
            note='В строке «Аптека» шесть байтов в CP866. Для NAME выделено четыре. DBF Doctor предлагает ширину с запасом.';
        }else if(index===2){
            await this.app._ensureErpReady();
            const temp=new SQLiteWasmService.SQL.Database();
            try{
                const [result]=temp.exec("SELECT 'Аптека № 1' AS Точка, 2 AS Количество, 200 AS Цена, 2*200 AS Сумма UNION ALL SELECT 'Аптека № 2', 4, 150, 4*150");
                row(result.columns,'th');
                result.values.forEach(values=>row(values));
            }finally{temp.close();}
            note='Запрос выполнен в отдельной временной базе. Сумма равна количеству, умноженному на цену.';
        }else{
            row(['Поле','Сейчас','Предложение'],'th');
            row(['Название','  Товар   № 1 ','Товар № 1']);
            row(['Количество','2,00','2']);
            note='Проверьте, что при удалении лишних пробелов и округлении не потерялось значение.';
        }
        dialog.append(el('h2',title+' · Учебный пример'),el('p',note),table,el('small','Рабочие данные не меняются.'),button('Вернуться',()=>dialog.close()));
        dialog.onclose=()=>dialog.remove();
        document.body.append(dialog);dialog.showModal();
    }
    setupWorkspace(){
        const tasks=[
            ['Сканировать товар','Проверьте маркировку камерой или введите код вручную.','M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M4 12h16M9 8v8m6-8v8'],
            ['Открыть накладную','Загрузите документ, проверьте цены, НДС и сроки годности.','M5 3h10l4 4v14H5zM14 3v6h5M9 13h6m-6 4h4'],
            ['Сверить поставку','Сравните заказ с приёмкой и подготовьте акт расхождений.','M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4'],
            ['Найти файл','Вернитесь к документу или скачайте сохранённую выгрузку.','M3 6h7l2 2h9v12H3zM3 11h18']
        ];
        tasks.forEach(([title,copy,path],i)=>{
            const target=this.modules41[i].id;
            const tile=button('',()=>this.app.openApp(target),'pg41-task');
            tile.innerHTML='<svg class="pg90-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
            tile.append(el('strong',title),el('span',copy));
            $('pg41TaskCards').append(tile);
        });
        const hints={
            winScanner:'Считайте код или введите его вручную. Для тренировки откройте демо-тур на главной.',
            winEditor:'Откройте накладную и выберите «Ошибки». Например, если срок уже истёк, сверьте дату с упаковкой перед исправлением.',
            winReconcile:'Загрузите заказ и сравните его с накладной. При поставке 2 из 4 штук закрыто 0% позиций и 50% количества.',
            winFiles:'Перетащите файл в папку. Например, откройте CSV и проверьте сопоставление колонок.',
            winSettings:'Выберите оболочку и посмотрите на макет. Попробуйте увеличить шрифт, затем вернуть системный.',
            winSchema:'Сопоставьте поля файла с колонками накладной. Например, NAME соответствует названию товара.',
            winDb:'Откройте таблицу, измените записи в карточках или объедините две таблицы по общему полю.',
            winKb:'Поищите «НДС», чтобы найти справку о ставках налога.',
            winWizard:'Создайте строку документа. Для примера укажите количество 2 и цену 100 ₽.',
            winInspector:'Проверьте предложения перед применением. Например, сравните старую и новую цену.',
            winGuide:'Откройте учебный пример и проверьте расчёт НДС без изменения рабочей накладной.'
        };
        for(const win of document.querySelectorAll('.os-window')){
            const nav=el('div',null,'pg50-nav'),help=el('details'),summary=el('summary','Помощь');
            help.append(summary,el('p',hints[win.id]));
            nav.append(el('h2',win.getAttribute('aria-label'),'pg81-window-title'),help);
            nav.append(button('Закрыть раздел',()=>this.app.closeApp(win.id),'pg-hub-close-section'));
            win.querySelector('.win-header')?.after(nav);
            if(['winEditor','winReconcile'].includes(win.id)){
                const steps=el('ol',null,'pg50-steps');
                for(const name of win.id==='winEditor'?['Открыть документ','Проверить и исправить','Сохранить документ']:['Загрузить заказ','Сравнить позиции','Проверить результат'])steps.append(el('li',name));
                nav.after(steps);
            }
        }
        const empty=(grid,label)=>{
            const panel=el('section',null,'pg50-empty');
            panel.append(el('strong',label));
            $(grid).before(panel);
            return panel;
        };
        this.orderEmpty=empty('reconcilerGridContainer','Загрузите заказ, чтобы сравнить его с накладной.');
        this.editorEmpty=empty('tabulatorGridContainer','Откройте документ, чтобы увидеть его строки.');
        const preview=$('pg41StylePreview');
        $('pg41Welcome').before($('pgTourInvite'));
        this.previewLabel=el('strong');
        $('pgVfsEmpty').replaceChildren(el('span','▱'),el('strong','Здесь пока нет файлов'));
        const oldPreview=$('pgSettingsPreview').closest('.pg-settings-live');
        oldPreview.hidden=true;
        this.previewWindow=button('Накладная   ·   2 шт.   ·   400 ₽',()=>this.app.openApp('winEditor'));
        this.previewWindow.title='Перейти в редактор';
        const feedback=el('div',null,'pg50-feedback');
        feedback.setAttribute('role','status');
        $('winEditor').querySelector('.pg50-steps').after(feedback);
        const explain=e=>{
            const cell=e.target.closest('.flk-critical,.flk-warning,.flk-info');
            feedback.textContent=cell?.title||'';
        };
        for(const event of ['focusin','click'])$('winEditor').addEventListener(event,explain);
        preview.replaceChildren(this.previewLabel,this.previewWindow,$('pgSettingsPreview'));
        const notes={
            pg40ComplexitySettings:'Обычный ведёт по шагам. Сотрудник получает рабочие инструменты. Профи открывает инженерные настройки.',
            pg41Resource:'Эко отключает эффекты и мониторинг. Турбо разрешает их в Modern OS.',
            settingEncoding:'Кодировка определяет отображение русских букв в DBF.',
            chkAutoMath:'Пересчитывает суммы при правке строки.',chkZeroVat:'Управляет обработкой строк с нулевой ставкой НДС.',
            chkPadZeros:'Дополняет короткие коды нулями.',chkGtdRu:'Проверяет таможенные данные российских товаров.',
            chkEan13:'Проверяет штрихкоды EAN-13.',chkExpDate:'Выделяет товары с истёкшим сроком.',
            chkCryptoDataMatrix:'Управляет проверкой маркировки DataMatrix.',
            settingTimeFormat:'Меняет вид часов.',settingTimezone:'Выбирает местное время для часов.',
            settingSoundFx:'Включает звуковую обратную связь.',settingVolumeRange:'Меняет громкость сигналов.',
            chkShowDesktopIcons:'Показывает ярлыки на рабочем столе.',settingOsPersona:'Меняет привычные сочетания клавиш и вид управления окнами.',
            pg40HabitsEnabled:'Показывает подсказки для часто используемых действий.',
            pg41CommentEditor:'Задаёт фразы для быстрого заполнения визита.',
            chkAutoDpi:'Подбирает масштаб под ширину экрана.',
            scaleSlider:'Меняет масштаб и выбирает ручной режим.',
            pgVaultFile:'Позволяет выбрать локальную резервную копию для восстановления.',
            pg42SettingsSelect:'Выбирает рабочий реестр для визитов агента.'
        };
        for(const [id,note] of Object.entries(notes)){
            const field=$(id);if(!field)continue;
            field.title=note;
            const label=field.closest('label')||field;
            if(!label.querySelector('small'))label.after(el('small',note,'pg50-note'));
        }
        const controls={
            'm5-size':'Меняет размер ярлыков рабочего стола.',
            'm5-accent':'Задаёт цвет выделения элементов.',
            'm5-glass':'Меняет плотность фона окна в Modern OS.',
            'm5-motion':'Включает плавные переходы при работе с окнами.',
            visual_fx:'Управляет анимацией и размытием окон.',
            desktop_shell:'Показывает рабочий стол и виджеты.',
            dock_bar:'Показывает панель запущенных приложений.',
            audio_synth:'Включает сигналы для действий с документами.',
            flk_live:'Определяет, когда проверять изменения в таблице.',
            auto_save:'Сохраняет локальную копию документа в браузере.',
            zen_focus:'Оставляет на экране только таблицу.'
        };
        for(const [key,text] of Object.entries(controls)){
            const selector=key.startsWith('m5-')?'[data-'+key+']':'[data-kernel-driver="'+key+'"]';
            for(const input of $('winSettings').querySelectorAll(selector)){
                input.title=text;
                (input.closest('label')||input).after(el('small',text,'pg50-note'));
            }
        }
        this.setupAppearance();this.setupModules();
        window.addEventListener('resize',()=>this.syncWorkspace());
        this.syncWorkspace();this.updateSteps(this.bus.getState());
    }
    syncWorkspace(){
        if(!this.previewWindow)return;
        this.syncAppearance();
        const {font,cursor,dpi,resource}=this.prefs41;
        const value=id=>$(id).selectedOptions[0]?.textContent;
        const theme=this.app.crossPlatform.activeTheme;
        const scale=effectiveDpi(dpi,window.innerWidth);
        this.app.webos5?.syncControls();this.syncControls();
        this.previewLabel.textContent=[value('pg41ShellSelect'),value('pg41Font'),value('pg41Cursor'),Math.round(scale*100)+'%',value('pg40ComplexitySettings'),value('pg41Resource')].join(' · ');
        this.previewWindow.style.setProperty('--mini-scale',scale);
        this.previewWindow.dataset.cursor=cursor;
        this.previewWindow.style.fontFamily=font==='terminal'?'monospace':font==='business'?'Arial, sans-serif':'inherit';
        this.previewWindow.style.setProperty('--mini-size',font==='large'?'19px':'16px');
        $('pg41StylePreview').dataset.shell=this.shell41;
        $('pg41Status').title=this.previewLabel.textContent;
        $('pg41Search').textContent=window.innerWidth<900?'Поиск':'Поиск · Ctrl K';
        $('pg41Search').dataset.profile=resource;
        const modern=this.shell41==='modern-os';
        const clean=this.role!=='pro';
        $('pg40Widgets').setAttribute('aria-expanded',String(modern&&(clean?!document.body.classList.contains('pg50-widgets-off'):document.body.classList.contains('pg40-widgets-open'))));
        $('pg41AutoTheme').disabled=this.shell41==='tty-terminal';
        $('wallpaperPickerContainer').hidden=!modern;
        $('chkShowDesktopIcons').disabled=!['modern-os','retro-os'].includes(this.shell41);
        this.applyStyleContext41();
        for(const input of $('winSettings').querySelectorAll('[data-m5-motion]')){
            input.disabled=!modern||document.body.classList.contains('pg41-no-effects')||!this.app.kernel.getState().visual_fx;
            input.setAttribute('aria-disabled',String(input.disabled));
            input.title=input.disabled?'Анимация доступна в Modern OS при включённых эффектах вне режима Эко.':'Плавные переходы между окнами.';
        }
        this.app.shortcuts.syncUiBadges();
    }
    updateSteps(state){
        for(const [id,empty,loaded,ready] of [
            ['winEditor',this.editorEmpty,state.editor.rows,state.editor.audit==='valid'],
            ['winReconcile',this.orderEmpty,state.reconcile.orderRows,state.reconcile.sourceRevision===state[state.reconcile.source]?.revision]
        ]){
            if(!empty)continue;
            empty.hidden=!!loaded;
            const current=!loaded?0:ready?2:1;
            $(id).querySelectorAll('.pg50-steps li').forEach((item,i)=>item.setAttribute('aria-current',i===current?'step':'false'));
        }
    }
    prepareEditorTools(){
        const bar=$('pg40PrimaryTools'),container=bar.parentElement;container.before(bar);this.originalToolbar=container;container.classList.add('pg40-legacy-toolbar');
        const nodes=[...container.children].flatMap(n=>[...n.children]).filter(n=>n.id&&n.tagName!=='INPUT');
        nodes.push($('pgNewInvoice'));
        this.toolOrigins=[];for(const n of nodes){const marker=document.createComment('pg40 origin '+n.id);n.before(marker);this.toolOrigins.push({n,marker});}
        $('pg40Reconcile').onclick=()=>this.app.openApp('winReconcile');
    }
    applyEditorTools(role){
        if(!this.toolOrigins)return;
        const compact=role!=='pro',root=$('pg40PrimaryTools'),extra=$('pg40ToolBody');
        const primary=new Set(['btnOpenFile','btnAutoRepair','btnSaveDbf']);
        for(const {n,marker} of this.toolOrigins){
            if(!compact)marker.after(n);
            else if(primary.has(n.id))root.insertBefore(n,$(n.id==='btnSaveDbf'?'pg40Tools':'pg40Reconcile'));
            else extra.append(n);
        }
        $('pg40Tools').hidden=!compact;
        this.originalToolbar.classList.toggle('pg40-toolbar-empty',compact);
    }
    prepareScannerSettings(){
        const scanner=this.app.scanner,body=$('winScanner').querySelector('.m5-scanner-body'),settings=$('pg38Settings'),ledger=$('pg34Ledger');
        const settingsBody=settings.querySelector('.pg38-settings-body');settingsBody.append($('pg34Refresh'));
        const guide=[...ledger.children].find(n=>n.tagName==='DETAILS'&&n!==settings);if(guide)settingsBody.append(guide);
        settings.querySelector('summary').textContent='Подключение и база Google';settings.classList.add('pg40-disclosure');
        body.insertBefore(settings,$('pg39Modes'));$('pg34Visit').querySelector('.pg34-fields').before($('pg40VisitHabits'));
        const pharm=$('pg40PharmacyBody'),catalog=body.querySelector('.m5-catalog-panel');pharm.append(catalog);body.insertBefore($('pg40PharmacySettings'),$('pg39Modes'));
        const online=body.querySelector('.m6-online');if(online&&!catalog.contains(online))pharm.append(online);
        const fields=$('m5FieldSettings');if(fields){const panel=fields.closest('details');if(panel&&!catalog.contains(panel))pharm.append(panel);}
        $('pg40Connection').onclick=()=>this.toggleScannerSettings();
        $('pg40CheckRole').onclick=()=>{if(scanner.agentMode!=='agent')scanner.setAgentMode('agent');if(scanner.agentMode==='agent')scanner.setAgentAction('check');};
        // Existing role buttons preserve their original event handlers; Agent explicitly returns to write mode.
        for(const d of [settings,$('pg40PharmacySettings')])d.addEventListener('toggle',()=>{if(!d.hidden)$('pg40Connection').setAttribute('aria-expanded',String(d.open));});
        scanner.renderAgentModes();this.syncScannerSettings();
    }
    syncScannerSettings(){
        const sc=this.app.scanner;if(!this.adaptiveInitialized||!sc||!$('pg40DbStatus'))return;const agent=sc.agentMode==='agent';
        $('pg40PharmacySettings').hidden=agent;$('pg38Settings').hidden=!agent;$('pg40CheckRole').setAttribute('aria-pressed',String(agent&&sc.agentAction==='check'));
        $('pg34Agent').setAttribute('aria-pressed',String(agent&&sc.agentAction!=='check'));
        this.updateStatus41?.();const count=agent?(sc.agentRegistry?.length||0):((sc.catalog?.seed?.length||0)+(sc.catalog?.rows?.length||0));
        $('pg40DbStatus').textContent=agent?(sc.agentReady?`🟢 База подключена · ${$('pg38Cache').textContent}`:'⚪ Реестр не загружен'):(count?`🟢 Локальная база · ${count} позиций`:'⚪ База аптеки не загружена');
        if(agent&&!sc.agentReady&&!this.agentSettingsShown){$('pg38Settings').open=true;this.agentSettingsShown=true;}
        if(!agent&&!count&&!this.pharmacySettingsShown){$('pg40PharmacySettings').open=true;this.pharmacySettingsShown=true;}
        $('pg40Connection').setAttribute('aria-expanded',String((agent?$('pg38Settings'):$('pg40PharmacySettings')).open));
        this.renderHabits();
    }
    toggleScannerSettings(force=false){const d=this.app.scanner.agentMode==='agent'?$('pg38Settings'):$('pg40PharmacySettings');d.open=force||!d.open;$('pg40Connection').setAttribute('aria-expanded',String(d.open));if(d.open){this.app.scanner.stopCamera();d.scrollIntoView({block:'nearest'});}}
    openScannerSettings(mode){const sc=this.app.scanner;if(sc.agentBusy||sc.agentScanInFlight||sc.agentPushInFlight){this.app._showToast('Дождитесь завершения операции Сканкода.');return;}sc.setAgentMode(mode);this.app.openApp('winScanner');this.toggleScannerSettings(true);}
    canOpen(window){return this.role==='pro'||!proWindows.has(window);}
    canUse(node){const min=node?.closest('[data-ui-min]')?.dataset.uiMin;return !min||this.role==='pro'||min==='staff'&&this.role==='staff';}
    canOpenSettings(tab){return this.canUse(document.querySelector(`#settingsNavTabs [data-tab="${tab}"]`));}
    setComplexity(value){this.setRole(value==='expert'?'pro':value==='clean'?'basic':value);}
    setRole(value){
        this.role=writeRole(value);
        const body=document.body,active=document.activeElement;
        body.dataset.pgRole=this.role;
        body.dataset.pgComplexity=legacyRole(this.role);
        for(const select of document.querySelectorAll('[data-role-select]'))select.value=this.role;
        this.applyEditorTools(this.role);
        const cloudTab=document.querySelector('#settingsNavTabs [data-tab="tabCloud40"]');
        if(cloudTab)cloudTab.textContent=this.role==='pro'?'Облако и ТСД':'Google Таблицы';
        if(this.role==='basic'&&this.app.guideService?.activeTab==='sandbox')this.app.guideService.switchTab('tutorial');
        if(this.role!=='pro'){
            body.classList.remove('pg40-widgets-open');
            for(const w of document.querySelectorAll('.os-window:not(.minimized)'))if(!this.canOpen(w.id))this.app.minimizeApp(w.id);
            if($('m5StackDialog')?.open)$('m5StackDialog').close();
            const current=document.querySelector('#settingsNavTabs [aria-current="page"]');
            if(current&&!this.canUse(current))document.querySelector('#settingsNavTabs [data-tab="tabPersonalization"]')?.click();
        }
        this.app.accessLite?.applyRole();
        if(active?.closest('[data-ui-min]')&&!this.canUse(active)){
            const control=[...document.querySelectorAll('[data-role-select]')].find(node=>node.getClientRects().length);
            control?.focus();
        }
        this.app.desktopUX?.schedule();
        this.renderHabits();this.governor41?.sync();this.renderShellTabs41();this.syncWorkspace();this.app._renderShortcutsSettings?.();
    }
    setInclusive(value){
        this.inclusive=Boolean(value);
        document.body.dataset.pgUiInclusive=String(this.inclusive);
        writeInclusive(this.inclusive);
        for(const toggle of document.querySelectorAll('[data-inclusive-toggle]'))toggle.setAttribute('aria-pressed',String(this.inclusive));
        if(this.shell41Ready)this.applyDpi41();
        this.governor41?.sync();
        const desktop=this.app.desktopUX;
        if(desktop){desktop.last='';desktop.schedule();}
        this.syncWorkspace();
    }
    renderHabits(){
        if(!this.habits||!$('pg40VisitHabits'))return;const visits=this.habits.visits(),tools=this.habits.tools(),next=this.habits.nextStep(),sc=this.app.scanner;
        const signature=JSON.stringify([visits,tools,next,sc.agentMode,sc.agentAction,this.app.driver?.id,tools.map(t=>{const b=$(t.id);return [t.id,b?.disabled,b?.classList.contains('hidden')];})]);if(signature===this.habitSignature)return;this.habitSignature=signature;
        const fill=v=>{if(sc.agentBusy||sc.agentScanInFlight||sc.agentPushInFlight)return;if(sc.agentMode!=='agent')sc.setAgentMode('agent');sc.setAgentAction('write');if(sc.agentAction!=='write'||sc.agentMode!=='agent')return;for(const [id,key] of [['pg34Drug','drug'],['pg34Bonus','bonus'],['pg34Doctor','doctor']])$(id).value=v[key];sc.saveAgentVisit();};
        const makeVisit=v=>button(`${v.pinned?'📌 ':''}${v.drug} · ${v.bonus} ₽ · ${v.doctor}`,()=>fill(v),'pg40-chip');
        const vr=$('pg40VisitHabits');vr.replaceChildren();if(this.role!=='basic'&&visits.length&&sc.agentMode==='agent'&&sc.agentAction!=='check')vr.append(el('strong','⚡ Частые визиты'),...visits.map(makeVisit));vr.hidden=!vr.children.length;
        const quick=$('pg40QuickTools');quick.replaceChildren();const canUse=id=>{const b=$(id);return b&&!b.disabled&&!b.classList.contains('hidden')&&!b.hasAttribute('data-ui-alias')&&this.canUse(b)&&(!b.classList.contains('nakl-only')||this.app.driver?.id==='nakl')&&(!b.classList.contains('price-only')||this.app.driver?.id==='price');};
        const runTool=id=>{if(!canUse(id))return;this.app.openApp('winEditor');$(id).click();};
        const visibleTools=tools.filter(t=>canUse(t.id));if(visibleTools.length)quick.append(el('strong','⚡ Частые инструменты'),...visibleTools.map(t=>button(t.label,()=>runTool(t.id),'pg40-chip')));quick.hidden=!quick.children.length;
        const home=$('pg40HomeHabits');home.replaceChildren();if(this.role!=='basic'&&visits.length)home.append(el('strong','⚡ Частые визиты'),...visits.map(v=>button(`${v.drug} · ${v.bonus} ₽ · ${v.doctor}`,()=>{this.app.openApp('winScanner');fill(v);},'pg40-chip')));if(visibleTools.length)home.append(el('strong','⚡ Частые инструменты'),...visibleTools.map(t=>button(t.label,()=>runTool(t.id),'pg40-chip')));if(next&&canUse(next.id))home.append(button('Привычный следующий шаг: '+next.label,()=>runTool(next.id),'pg40-chip'));home.hidden=!home.children.length;
    }
    setupShell41(){
        if(this.shell41Ready)return;this.shell41Ready=true;this.prefs41=readUIPrefs();this.shell41='hub';this.lastGraphic41='hub';this.focus41=false;this.tabIds41=new Set();this.ttySection41=0;
        const labels=['Сканкод','Накладная','Сверка','Файлы','Настройки'];this.modules41=UI_MODULES.map((id,i)=>({id,label:labels[i],glyph:['▣','▤','⇄','▱','⚙'][i]}));
        for(const m of this.modules41){$('pg41TTYNav').append(button(`${this.modules41.indexOf(m)+1}. ${m.label}`,()=>this.ttySelect41(this.modules41.indexOf(m))));}
        const cards=[['hub','SaaS-Хаб','Лёгкая оболочка · карточки задач и одна рабочая область'],['app','Приложение с вкладками','Лёгкая · открытые модули, непрозрачный офисный вид'],['modern-os','Modern OS','Стекло, Dock, Aero Snap, 3 рабочих стола · выше нагрузка'],['retro-os','Retro OS','Win95/98 · без размытия, без анимации'],['tty-terminal','TTY · эксперимент','Текстовые команды · минимум графики; требуется тройное подтверждение']];
        for(const [id,label,desc] of cards){const b=button('',()=>this.requestShell41(id),'pg41-shell-card');b.dataset.shellChoice=id;b.append(el('strong',label),el('span',desc),el('span',id,'pg41-shell-mini'));$('pg41ShellCards').append(b);}
        $('pg41ShellSelect').onchange=e=>this.requestShell41(e.target.value);$('pg41ShellHome').onclick=()=>{this.goHome41();this.focusWorkspace();};document.querySelector('.pg-skip-workspace').addEventListener('click',event=>{event.preventDefault();this.focusWorkspace();});$('pg41Search').onclick=()=>this.app.crossPlatform.openCommandPalette();$('pg41Focus').onclick=()=>{this.focus41=!this.focus41;if(this.focus41&&!document.querySelector('.os-window.active-window:not(.minimized)'))this.app.openApp(UI_MODULES.includes(safeGet('pg41_last_module'))?safeGet('pg41_last_module'):'winScanner');document.body.classList.toggle('pg41-focus',this.focus41);$('pg41Focus').setAttribute('aria-pressed',String(this.focus41));this.app.desktopUX.last='';this.app.desktopUX.schedule();this.governor41.sync();};
        const dpi=$('pg41Dpi');
        dpi.replaceChildren(new Option('Авто по экрану','auto'));
        for(let pct=75;pct<=175;pct+=5)dpi.add(new Option(pct+'%',String(pct)));
        for(const [k,id] of Object.entries(preferenceFields))$(id).onchange=e=>{this.setPreference(k,e.target.value);};
        const dialog=$('pg41TTYConfirm'),check=$('pg41TTYCheck'),word=$('pg41TTYWord'),activate=$('pg41TTYActivate');const verify=()=>{activate.disabled=!check.checked||word.value!=='TERMINAL'||$('pg41TTYStep2').hidden;};
        $('pg41TTYStep').onclick=()=>{$('pg41TTYStep2').hidden=false;check.focus();verify();};check.onchange=word.oninput=verify;$('pg41TTYCancel').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{$('pg41ShellSelect').value=this.shell41;});activate.onclick=()=>{verify();if(activate.disabled)return;dialog.close();this.applyShell41('tty-terminal',true);};$('pg41TTYExit').onclick=()=>this.applyShell41(this.lastGraphic41||'hub');
        $('pg41TTYForm').onsubmit=e=>{e.preventDefault();const value=$('pg41TTYInput').value.trim();$('pg41TTYInput').value='';if(this.ttyBusy41)return;this.ttyBusy41=true;Promise.resolve(this.ttyCommand41(value)).catch(err=>{$('pg41TTYOutput').textContent='Ошибка: '+err.message;}).finally(()=>{this.ttyBusy41=false;});};
        $('pg41Resume').onclick=()=>this.run(()=>this.resume41());$('pg41CommentSave').onclick=()=>{safeSet('pg_quick_comments_v1',JSON.stringify(cleanComments($('pg41CommentEditor').value.split(/\r?\n/))));this.renderComments41();this.app._showToast('Быстрые комментарии сохранены');};
        $('pg41Share').onclick=()=>this.run(()=>this.sharePreferences41());$('pg41ImportSettings').onclick=()=>{this.app.scanner.stopCamera();if(!$('pg34Terminal').open)$('pg34Terminal').showModal();};
        const roleActions=[['Открыть накладную',()=>{this.applyShell41('hub');this.setRole('staff');this.app.scanner.setAgentMode('pharmacy');this.app.openApp('winEditor');$('fileInput').click();}],['Начать визит',()=>{this.applyShell41('hub');this.setRole('staff');this.app.scanner.setAgentMode('agent');this.app.openApp('winScanner');$('pg34Name').focus();}],['Перейти к рабочим задачам',()=>this.goHome41()]];
        const done=fn=>{safeSet('pg41_onboarded','1');$('pg41Welcome').hidden=true;fn();};for(const [name,fn] of roleActions)$('pg41Roles').append(button(name,()=>done(fn),'pg41-task'));$('pg41Demo').onclick=()=>done(()=>{this.goHome41();this.app.demoTour?.start();});
        this.governor41=new ResourceGovernor(this.app,()=>this.prefs41.resource,()=>this.shell41);this.governor41.init();
        const hadShell=safeGet('pg_ui_shell');let saved=readShell();if(saved==='tty-terminal')saved='hub';this.applyShell41(saved);this.applyPrefs41();this.renderComments41();this.renderPins41();
        $('pg41Welcome').hidden=!(this.app.firstVisit41&&!new URLSearchParams(location.search).has('mode')&&!new URLSearchParams(location.search).has('tsd'));
        // Refresh on real state changes, not an FPS or polling loop.
        this.bus.subscribe(()=>this.updateStatus41());window.addEventListener('online',()=>this.updateStatus41());window.addEventListener('offline',()=>this.updateStatus41());document.addEventListener('visibilitychange',()=>{if(!document.hidden){this.applyAutoTheme41();this.renderHabits();}});window.addEventListener('resize',()=>{this.applyDpi41();});
        this.updateStatus41();this.renderShellTabs41();if(!$('pg41Welcome').hidden||!hadShell&&!new URLSearchParams(location.search).has('mode')&&!new URLSearchParams(location.search).has('tsd'))this.goHome41();
    }
    requestShell41(id){if(!UI_SHELLS.includes(id))return;if(id!=='tty-terminal'){this.applyShell41(id);return;}if(this.shell41==='tty-terminal')return;const d=$('pg41TTYConfirm');$('pg41TTYStep2').hidden=true;$('pg41TTYCheck').checked=false;$('pg41TTYWord').value='';$('pg41TTYActivate').disabled=true;$('pg41ShellSelect').value=this.shell41;this.app.scanner.stopCamera();if(!d.open)d.showModal();}
    applyShell41(id,confirmed=false){if(!UI_SHELLS.includes(id)||id==='tty-terminal'&&!confirmed)return false;const prev=this.shell41;if(id==='hub')$('startMenu').style.display='none';if(prev==='modern-os'&&id!==prev)this.app.webos5?.capture();if(id==='tty-terminal'&&(this.app.scanner.agentBusy||this.app.scanner.agentPushInFlight||this.app.scanner.agentScanInFlight)){this.app._showToast('Дождитесь окончания операции Сканкода');return false;}if(id!==prev)this.app.scanner.stopCamera();if(id==='tty-terminal'){this.lastGraphic41=prev==='tty-terminal'?'hub':prev;this.app.scanner.terminal?.close();}else this.lastGraphic41=id;
        this.app.windowEngine?.cancel();this.app._cancelShortcutCapture41?.();this.shell41=id;safeSet('pg_ui_shell',id);document.body.dataset.uiShell=id;document.documentElement.dataset.uiShell=id;$('pg41ShellSelect').value=id;for(const b of $('pg41ShellCards').children)b.setAttribute('aria-pressed',String(b.dataset.shellChoice===id));$('pg41Terminal').hidden=id!=='tty-terminal';
        if(id==='tty-terminal'){this.ttySelect41(0);$('pg41TTYInput').focus();}else if(prev==='tty-terminal')$('pg41ShellSelect').focus();
        this.applyAutoTheme41();this.app.webos5?.syncControls();
        const active=document.querySelector('.os-window.active-window:not(.minimized)')?.id||document.querySelector('.os-window:not(.minimized)')?.id||'';for(const w of document.querySelectorAll('.os-window:not(.minimized)'))this.tabIds41.add(w.id);this.app.desktopUX.updateMobileFocus(active);this.app.desktopUX.last='';this.app.desktopUX.schedule();this.governor41?.sync();this.syncWorkspace();this.app._renderShortcutsSettings?.();this.app.shortcuts.syncUiBadges();this.renderShellTabs41();this.updateStatus41();return true;
    }
    setPreference(key,value){
        if(!Object.hasOwn(preferenceFields,key))return;
        this.prefs41[key]=value;
        safeSet('pg_ui_'+key,value);
        this.applyPrefs41();
    }
    applyDpi41(){
        const cp=this.app.crossPlatform,choice=this.prefs41.dpi;
        const n=this.inclusive?1:effectiveDpi(choice,window.innerWidth);
        if(cp.autoDpiEnabled!==(choice==='auto'))cp.setAutoDpi(choice==='auto',false);
        if(Math.abs(cp.zoomFactor-n)>.001)cp.applyZoom(n,false,true);
        this.app.desktopUX.schedule();
    }
    applyAutoTheme41(){
        clearTimeout(this.themeTimer);
        if(this.prefs41?.autoTheme!=='on'||!this.day51)return;
        const now=new Date(),h=now.getHours(),next=new Date(now);
        const theme=h>=7&&h<19?this.day51.value:this.night51.value;
        if(this.app.crossPlatform.activeTheme!==theme)this.app.crossPlatform.setTheme(theme,false);
        next.setHours(h<7?7:h<19?19:31,0,0,0);
        this.themeTimer=setTimeout(()=>this.applyAutoTheme41(),next-now+100);
    }
    applyPrefs41(){for(const [k,id] of Object.entries(preferenceFields))$(id).value=this.prefs41[k];document.body.dataset.pg41Font=this.prefs41.font;document.body.dataset.pg41Cursor=this.prefs41.cursor;document.body.dataset.pg41Resource=this.prefs41.resource;this.applyDpi41();this.applyAutoTheme41();this.governor41?.sync();this.syncWorkspace();this.updateStatus41();}
    applyStyleContext41(){if(!this.shell41Ready||!$('pg41StyleHint'))return;const modern=this.shell41==='modern-os';$('pg41StyleHint').textContent=modern?'Обои и прозрачность доступны в Modern OS (88–100%).':'Обои и прозрачность не используются. Выберите Modern OS, чтобы их настроить.';for(const n of document.querySelectorAll('#wallpaperPickerContainer button,#wallpaperPickerContainer [data-wallpaper], [data-m5-glass],#pgControlOpacity,[data-m5-motion]')){n.disabled=!modern||(n.matches('[data-m5-motion]')&&!this.app.kernel.getState().visual_fx);if(n.matches('[data-m5-glass],#pgControlOpacity'))n.max='100';n.setAttribute('aria-disabled',String(n.disabled));}const wallpaper=$('wallpaperPickerContainer');if(wallpaper)wallpaper.inert=!modern;}
    focusWorkspace(){
        const active=document.querySelector('.os-window.active-window:not(.minimized)');
        const target=[active,$('pg41Welcome'),$('pg41Tasks'),$('desktopIconsLayer'),$('desktopArea')].find(element=>element?.getClientRects().length);
        if(!target)return;
        if(target===active){
            target.tabIndex=-1;
            target.focus({preventScroll:true});
            return;
        }
        const task=[...target.querySelectorAll('button,[role="button"][tabindex="0"]')].find(element=>element.getClientRects().length&&!element.matches(':disabled'));
        if(task)task.focus();
        else{
            target.tabIndex=-1;
            target.focus({preventScroll:true});
        }
    }
    goHome41(){if(this.shell41==='tty-terminal')return;if(this.app.kernel.getState().zen_focus)this.app.kernel.setDriver('zen_focus',false);if(this.focus41){this.focus41=false;document.body.classList.remove('pg41-focus');$('pg41Focus').setAttribute('aria-pressed','false');}this.homeTransition41=true;try{for(const w of document.querySelectorAll('.os-window:not(.minimized)'))this.app.minimizeApp(w.id);}finally{this.homeTransition41=false;}this.app.desktopUX.updateMobileFocus('');this.app.desktopUX.last='';this.app.desktopUX.schedule();this.renderShellTabs41();}
    onWindow41(id,closed=false){if(!this.shell41Ready)return;if(closed)this.tabIds41.delete(id);else if(id){this.tabIds41.add(id);if(!this.homeTransition41&&UI_MODULES.includes(id)&&$(id)?.classList.contains('active-window'))safeSet('pg41_last_module',id);}this.renderShellTabs41();this.governor41?.sync();this.updateStatus41();}
    renderShellTabs41(){if(!this.shell41Ready)return;const nav=$('pg41Tabs'),single=this.shell41==='app';nav.hidden=!single;const active=document.querySelector('.os-window.active-window:not(.minimized)')?.id;const signature=JSON.stringify([this.shell41,active,[...this.tabIds41],this.role]);if(this.tabsSignature41===signature)return;this.tabsSignature41=signature;nav.replaceChildren();if(!single)return;const ids=this.shell41==='app'?[...new Set([...UI_MODULES,'winDb',...this.tabIds41])]:UI_MODULES;for(const id of ids){const win=$(id);if(!win||!this.canOpen(id))continue;const label=this.modules41.find(m=>m.id===id)?.label||({winSchema:'Конструктор',winDb:'База товаров',winInspector:'Правки',winWizard:'Мастер',winGuide:'Справка',winKb:'База знаний'})[id]||win.querySelector('.win-title')?.textContent?.trim()||id;const b=button(label,()=>this.app.openApp(id),'pg40-control');b.setAttribute('aria-current',active===id?'page':'false');nav.append(b);if(this.shell41==='app'&&this.tabIds41.has(id)){const close=button('×',()=>{this.app.closeApp(id);const next=nav.querySelector('[aria-current=page]')||nav.querySelector('button');if(next?.getClientRects().length)next.focus();else this.focusWorkspace();},'pg41-close-tab');close.setAttribute('aria-label','Закрыть '+label);nav.append(close);}}}
    updateStatus41(){if(!this.shell41Ready)return;const sc=this.app.scanner,active=document.querySelector('.os-window.active-window:not(.minimized)')?.id;const s=`${navigator.onLine?'● Онлайн':'○ Офлайн'} · ${sc.agentMode==='agent'?(sc.agentReady?'Реестр готов':'Реестр не загружен'):'Аптека'} · ${sc.agentRows?.length||0} строк в ведомости`;if($('pg41Status').textContent!==s)$('pg41Status').textContent=s;const last=safeGet('pg41_last_module');const recovery=this.app.resilience?.vault.recovery;$('pg41Resume').hidden=!recovery&&!UI_MODULES.includes(last)&&!(this.habits.state.enabled&&this.habits.state.lastVisit);$('pg41Resume').textContent=recovery?'Восстановить предыдущую смену':last==='winScanner'&&this.habits.state.enabled&&this.habits.state.lastVisit?'▶ Продолжить последний визит':'▶ Продолжить: '+(this.modules41.find(m=>m.id===last)?.label||'смена');}
    async resume41(){if(this.app.resilience?.vault.recovery){await this.app.resilience.recover();this.updateStatus41();return;}const id=safeGet('pg41_last_module'),v=this.habits.state.enabled?this.habits.state.lastVisit?.value:null;if(v&&(id==='winScanner'||!UI_MODULES.includes(id))){const sc=this.app.scanner;if(sc.agentBusy||sc.agentScanInFlight||sc.agentPushInFlight)throw Error('Дождитесь окончания операции');if(!await this.dialogs.confirm('Заполнить форму последним визитом? Ведомость не изменится.'))return;sc.setAgentMode('agent');sc.setAgentAction('write');if(sc.agentMode!=='agent'||sc.agentAction!=='write')throw Error('Не удалось сменить роль');for(const [field,k] of [['pg34Drug','drug'],['pg34Bonus','bonus'],['pg34Doctor','doctor']])$(field).value=v[k];sc.saveAgentVisit();this.app.openApp('winScanner');return;}if(UI_MODULES.includes(id))this.app.openApp(id);}
    renderPins41(){const root=$('pg41HabitPins');if(!root)return;root.replaceChildren();const visits=this.habits.allVisits();root.append(el('h3','Закреплённые и частые визиты'));if(!visits.length)root.append(el('p','Пока нет шаблонов. Они появятся после добавления номеров в ведомость.'));for(const v of visits)root.append(button(`${v.pinned?'📌':'＋'} ${v.drug} · ${v.bonus} ₽ · ${v.doctor}`,()=>this.habits.pinVisit(v.key,!v.pinned),'pg40-chip'));}
    renderComments41(){const root=$('pg41Comments');if(!root)return;root.replaceChildren();const comments=readComments();$('pg41CommentEditor').value=comments.join('\n');for(const c of comments)root.append(button(c,()=>{$('pg34Comments').value=c;$('pg34Comments').dispatchEvent(new Event('input',{bubbles:true}));},'pg40-chip'));}
    async sharePreferences41(){if(!await this.dialogs.confirm('QR содержит локальные привычки, включая имена врачей и шаблоны комментариев. Ключи OAuth, Apps Script и адреса таблиц не передаются. Передать доверенному сотруднику?','Передача настроек'))return;const sc=this.app.scanner;if(sc.terminal?.role&&sc.terminal.role!=='idle')throw Error('Сначала завершите текущую сессию ТСД');sc.stopCamera();const frames=await terminalFrames({kind:'preferences',preferences:exportPreferences(this.habits)});if(!$('pg34Terminal').open)$('pg34Terminal').showModal();sc.showTerminalFrames(frames);}
    async offerPreferences41(value){if(!value)return false;const p=portablePreferences(value);if(!await this.dialogs.confirm('Объединить привычки и быстрые комментарии, применить оболочку и DPI? Отмена — только документы смены. Секреты не импортируются.','Настройки и привычки'))return false;this.applyImportedPreferences41(p);return true;}
    applyImportedPreferences41(value){const p=importPreferences(value,this.habits);this.prefs41=p.prefs;this.setRole(p.role??(p.complexity==='expert'?'pro':'basic'));if(typeof p.inclusive==='boolean')this.setInclusive(p.inclusive);this.applyShell41(p.shell);this.applyPrefs41();this.renderComments41();this.renderPins41();}
    ttySelect41(i){this.ttySection41=Math.max(0,Math.min(4,i));const a=this.app,sc=a.scanner,m=this.modules41[this.ttySection41];const info=[`Роль: ${sc.agentMode} / ${sc.agentAction}\nРеестр: ${sc.agentReady?'готов':'не загружен'}\nВедомость: ${sc.agentRows?.length||0} строк. Команды: scan КОД, check НОМЕР.`,`Документ: ${a.activeFileName}\nСтрок: ${a.records.length}\nСохранение и редактирование — в графической оболочке.`,`Заказ: ${a.orderRecords.length} строк\nКоманда reconcile — пересчитать сверку.`, `Файлы: ${this.nodes.filter(n=>n.kind==='file').length}\n${this.nodes.filter(n=>n.kind==='file').slice(0,20).map(n=>n.name).join('\n')}`,`Оболочка TTY · профиль ${this.prefs41.resource}\nДля настройки нажмите Esc.`];$('pg41TTYOutput').textContent=`[${i+1}] ${m.label}\n${info[this.ttySection41]}`;for(const [j,b] of [...$('pg41TTYNav').children].entries())b.setAttribute('aria-current',i===j?'page':'false');}
    async ttyCommand41(value){if(!value||this.shell41!=='tty-terminal')return;if(/^[1-5]$/.test(value)){this.ttySelect41(Number(value)-1);return;}if(value==='exit'){this.applyShell41(this.lastGraphic41);return;}if(value==='status'){this.ttySelect41(this.ttySection41);return;}if(value==='help'){$('pg41TTYOutput').textContent='1..5 · status · role pharmacy|agent|check · visit Агент|Врач|Препарат|Бонус|Комментарий · scan КОД · check НОМЕР · list · reconcile · exit';return;}if(value==='reconcile'){if(this.app.orderRecords.length)await this.app._runReconciliation(false);this.ttySelect41(2);return;}const sc=this.app.scanner;const role=value.match(/^role\s+(pharmacy|agent|check)$/i);if(role){const mode=role[1].toLowerCase();sc.setAgentMode(mode==='pharmacy'?'pharmacy':'agent');if(mode!=='pharmacy'&&sc.agentMode==='agent')sc.setAgentAction(mode==='check'?'check':'write');this.ttySelect41(0);return;}if(/^visit\s+/i.test(value)){if(sc.agentBusy||sc.agentScanInFlight||sc.agentPushInFlight)throw Error('Дождитесь окончания операции');const parts=value.replace(/^visit\s+/i,'').split('|').map(v=>v.trim());if(parts.length<4||parts.length>5||parts.slice(0,4).some(v=>!v)||parts.some(v=>v.length>200))throw Error('Формат: visit Агент|Врач|Препарат|Бонус|Комментарий');sc.setAgentMode('agent');sc.setAgentAction('write');if(sc.agentMode!=='agent'||sc.agentAction!=='write')throw Error('Не удалось сменить роль');for(const [i,id] of ['pg34Name','pg34Doctor','pg34Drug','pg34Bonus','pg34Comments'].entries())$(id).value=parts[i]||'';sc.saveAgentVisit();$('pg41TTYOutput').textContent='Форма визита заполнена. scan НОМЕР — добавить после проверки реестра.';return;}if(value==='list'){$('pg41TTYOutput').textContent=sc.agentMode==='agent'?sc.agentRows.slice(0,100).map(r=>r['Номер']+' · '+r['Препарат']+' · '+r['ФИО']).join('\n')||'Ведомость пуста':sc.lines.slice(0,100).map(r=>r.product.NAME+' · '+r.quantity).join('\n')||'Список пуст';return;}if(/^check\s+/i.test(value)){sc.setAgentMode('agent');sc.setAgentAction('check');if(sc.agentMode!=='agent'||sc.agentAction!=='check')throw Error('Не удалось переключить роль');}const code=value.replace(/^(scan|check)\s+/i,'');if(!code)return;if(code.startsWith('PGT1:'))throw Error('Импорт QR-пакета доступен в графическом режиме');await sc.enqueue(code,'',false,true,true);$('pg41TTYOutput').textContent=(sc.agentMode==='agent'?$('pg34Result').textContent:$('m5CameraStatus').textContent+'\n'+(sc.last?.product?.NAME||''))+'\n'+(sc.agentRows?.length||0)+' строк ведомости';}
    setupLauncher(){
        const namesForDesktop={winScanner:'Сканер',winEditor:'Накладная',winReconcile:'Сверка',winFiles:'Файлы',winDb:'Базы и Формы',winSettings:'Настройки'};
        const layer=$('desktopIconsLayer'),icons=new Map([...layer.querySelectorAll('.desktop-icon[data-app]')].map(n=>[n.dataset.app,n]));
        const eyebrow=el('div','PHARMAGATE  /  STUDIO','pg-launch-eyebrow');layer.prepend(eyebrow);
        for(const [title,ids] of groupDefs){const section=el('section',null,'pg-launch-group');section.append(el('h3',title));for(const id of ids){const icon=icons.get(id);if(!icon)continue;icon.tabIndex=0;icon.setAttribute('role','button');icon.setAttribute('aria-label',namesForDesktop[id]||icon.textContent.trim().replace(/^[^А-Яа-яA-Za-z]+/u,'')||id);icon.title=icon.dataset.tooltipTitle||icon.innerText.trim();if(icon.firstElementChild)icon.firstElementChild.classList.add('pg41-rail-glyph');section.append(icon);}layer.append(section);}
        // Existing legacy IDs and actions remain in Settings/Start; only hide duplicate desktop tiles.
        for(const [id,n] of icons)if(!groupDefs.some(([,ids])=>ids.includes(id)))n.classList.add('pg-launch-legacy');
        layer.addEventListener('keydown',e=>{const n=e.target.closest('.desktop-icon');if(n&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopImmediatePropagation();this.app.openApp(n.dataset.app);}} ,true);
        const pipeline=$('pgPipeline');stageNames.forEach((name,i)=>{const b=button('',()=>this.app.openApp(stageWindows[i]),'pg-stage');const label=el('span',name,'pg-stage-label');label.dataset.pgShort=['Ввод','EDI','ФЛК','Сверка','ERP'][i];b.setAttribute('aria-label',name);b.append(el('span',String(i+1),'pg-stage-number'),label,el('small','Ожидает'));pipeline.append(b);});
        $('pgNextAction').addEventListener('click',()=>{
            const {next}=workflow(this.bus.getState());
            if(!this.canOpen(next.window)){
                this.app.openApp('winEditor');
                this.app.release?.reviewIssues();
                return;
            }
            this.app.openApp(next.window);
            if(next.action==='audit')this.app._revalidateDocument(true);
            else if(next.action==='erp')document.querySelector('[data-editor-erp-save]')?.focus();
            else if(next.action==='reconcile'&&this.app.orderRecords.length)this.run(()=>this.app._runReconciliation(false));
        });
        $('pgHubUpload').addEventListener('click',()=> $('pgVfsInput').click());$('pgHubFiles').addEventListener('click',()=>this.app.openApp('winFiles'));
        $('pgVfsInput').addEventListener('change',e=>{const files=[...e.target.files];e.target.value='';this.run(async()=>{for(const file of files)await this.routeFile(file);});});
        $('pgShowDesktop').addEventListener('click',()=>{for(const w of document.querySelectorAll('.os-window:not(.minimized)'))this.app.minimizeApp(w.id);});
        document.querySelectorAll('#desktopGadgetsLayer .desktop-gadget').forEach(g=>{g.querySelector('.desktop-gadget-header')?.classList.add('pg-widget-header');});
    }
    setupLinks(){
        $('pgWizardFromScan').addEventListener('click',()=>this.run(()=>this.toWizard()));
        $('pgEditorScanner').addEventListener('click',()=>this.app.openApp('winScanner'));
        $('pgReconcileScanner').addEventListener('click',()=>this.run(()=>this.app.scanner.exclusive(()=>this.app.scanner.toReconcile())));
        $('pgErpImportScan').addEventListener('click',()=>this.run(()=>this.app.scanner.exclusive(()=>this.app.scanner.toErp())));
        for(const button of [$('pgErpSaveEditor'),document.querySelector('[data-editor-erp-save]')])
            button.addEventListener('click',()=>this.run(()=>this.saveEditorErp()));
        document.querySelector('[data-editor-erp-view]').addEventListener('click',()=>this.run(()=>this.viewEditorErp()));
        $('pgNewInvoice').addEventListener('click',()=>this.run(()=>this.newInvoice()));
        window.addEventListener('keydown',e=>{if(!this.app.shortcuts.isCapturing&&!e.target.closest?.('input,textarea,select,[contenteditable]')&&document.body.dataset.uiShell!=='tty-terminal'&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.code==='KeyE'&&!document.querySelector('dialog[open]')&&!document.querySelector('#columnMapperOverlay:not(.hidden)')){e.preventDefault();e.stopImmediatePropagation();this.app.openApp('winFiles');}},true);
    }
    setupControls(){
        const theme=$('pgControlTheme');for(const [v,label] of Object.entries(this.app.crossPlatform.themeNames)){const o=el('option',label);o.value=v;theme.append(o);}
        const profile=$('pgControlProfile'),source=$('profileSelect');if(source)for(const o of source.options)profile.append(o.cloneNode(true));
        $('pgControlSound').addEventListener('change',e=>this.app.kernel.setDriver('audio_synth',e.target.checked));$('pgControlVisual').addEventListener('change',e=>this.app.kernel.setDriver('visual_fx',e.target.checked));$('pgControlFlk').addEventListener('change',e=>this.app.kernel.setDriver('flk_live',e.target.value));theme.addEventListener('change',e=>{this.app.crossPlatform.setTheme(e.target.value);this.syncControls();});profile.addEventListener('change',e=>{if(source){source.value=e.target.value;source.dispatchEvent(new Event('change',{bubbles:true}));}});
        $('pgControlOpacity').addEventListener('input',e=>{this.app.webos5.opacity=normalizeGlassOpacity(Number(e.target.value)/100);this.app.webos5.syncControls();this.syncControls();});
        $('pgSettingsSearch').addEventListener('input',e=>this.searchSettings(e.target.value));
        $('pgSettingsOpen').addEventListener('click',()=>{$('desktopQuickWidget').classList.add('hidden');this.app.openApp('winSettings');});
        // Existing controls remain canonical; mirror their current state, including legacy controls.
        document.addEventListener('change',()=>queueMicrotask(()=>this.syncControls()));this.syncControls();
    }
    syncControls(){const state=this.app.kernel.getState(),hub=this.app.crossPlatform;if(!hub)return;$('pgControlSound').checked=state.audio_synth;$('pgControlVisual').checked=state.visual_fx;$('pgControlFlk').value=state.flk_live;$('pgControlTheme').value=hub.activeTheme;$('pgControlProfile').value=this.app.activeProfileKey;const opacity=Math.round(normalizeGlassOpacity(this.app.webos5?.opacity)*100);$('pgControlOpacity').value=String(opacity);$('pgControlOpacityValue').textContent=opacity+'%';$('pgSettingsPreview').textContent=`${hub.themeNames[hub.activeTheme]}${this.shell41==='modern-os'?' · непрозрачность '+opacity+'%':''} · ФЛК ${state.flk_live==='manual'?'вручную':state.flk_live==='realtime'?'сразу':'с задержкой'}`;}
    searchSettings(value){const q=String(value).trim().toLowerCase(),root=$('pgSettingsResults');root.replaceChildren();root.hidden=!q;if(!q)return;for(const p of document.querySelectorAll('#winSettings .settings-panel')){const nav=document.querySelector(`#settingsNavTabs [data-tab="${p.id}"]`);if(!nav||!this.canUse(nav))continue;const matches=[...p.querySelectorAll('label,h2,h3,h4,button')].filter(n=>this.canUse(n)&&!n.closest('[data-ui-alias]')).map(x=>x.textContent.trim()).filter(x=>x.length>0&&x.length<180&&x.toLowerCase().includes(q));if(nav.title.toLowerCase().includes(q)||nav.textContent.toLowerCase().includes(q)||matches.length){const b=button(nav.textContent.trim()+(matches.length?' · '+matches[0]:''),()=>{this.app.openSettingsTab(p.id);$('pgSettingsSearch').value='';this.searchSettings('');});root.append(b);}}if(!root.children.length)root.append(el('p','Не найдено. Попробуйте другое слово.'));}
    editorChanged({initial=false}={}){const a=this.app,signature=JSON.stringify([a.records,a.schema,a.metaHeader,a.driver.id,a.activeFileName,a.activeProfileKey,this.editorDemo]);if(signature===this.editorSignature)return;this.editorSignature=signature;if(!initial)this.editorTouched=true;this.bus.editorChanged({records:a.records,format:a.driver.id,name:a.activeFileName,profile:a.activeProfileKey,demo:this.editorDemo});}
    auditPending(){const s=this.bus.getState().editor;if(s.format==='nakl'&&s.audit!=='pending')this.bus.publish('editor.audit',{revision:s.revision,audit:'pending',issues:0});}
    auditChanged(issues,pending){if(pending)return;const s=this.bus.getState();if(s.editor.format==='nakl'&&(s.editor.audit!==(issues.length?'issues':'valid')||s.editor.issues!==issues.length))this.bus.audit(issues,s.editor.revision);}
    scannerChanged(){const sc=this.app.scanner;if(!sc)return;const signature=JSON.stringify([sc.batchId,sc.lines.map(({printSelected,...l})=>l)]);if(signature===this.scannerSignature){this.bus.scannerCard(sc.last);return;}this.scannerSignature=signature;this.bus.scannerChanged(sc.lines,sc.batchId,sc.last);}
    catalogChanged(){this.bus.publish('catalog.changed',{count:this.app.scanner?.catalog.rows.length||0});}
    reconciliationSources(){
        const a=this.app;
        const order=a.orderRecords.length
            ? (this.orderFile?.records===a.orderRecords?this.orderFile.name:(a.orderRecords[0]?.NUMZ?'Заказ №'+a.orderRecords[0].NUMZ:'Загруженный заказ'))
            : 'Заказ не загружен';
        const delivery=a.scannerReconciliationRows?'Список сканирования':a.activeFileName||'Накладная не загружена';
        return {order,delivery};
    }
    renderReconciliationStatus(state,current){
        const {order,delivery}=this.reconciliationSources(),r=state.reconcile;
        document.querySelector('[data-reconcile-order]').textContent=order;
        document.querySelector('[data-reconcile-delivery]').textContent=delivery;
        const ready=current&&r.source===(this.app.scannerReconciliationRows?'scanner':'editor');
        $('pgReconcileState').textContent=!this.app.orderRecords.length?'Загрузите заказ, чтобы сравнить поставку.':!ready?'Данные изменились. Пересчитайте сверку.':r.discrepancies?`Расхождений: ${r.discrepancies}`:'Расхождений нет';
        const metrics=ready?r.metrics:null;
        const qty=value=>value.toLocaleString('ru-RU',{maximumFractionDigits:4});
        $('recFulfillmentRate').textContent=metrics?.orderedPositions?`${metrics.fulfilledPositions} из ${metrics.orderedPositions} (${r.fulfillment} %)`:'—';
        document.querySelector('[data-unit-rate]').textContent=metrics?.orderedUnits?`${qty(metrics.fulfilledUnits)} из ${qty(metrics.orderedUnits)} (${qty(metrics.unitRatePercent)} %)`:'—';
        $('recTotalRefusedSum').textContent=metrics?metrics.totalRefusedSum.toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
        $('reconcilerGridContainer').classList.toggle('pg-reconcile-outdated',!ready);
        $('m7ReconcileTorg2').disabled=!ready||!r.discrepancies;
        if(!ready){$('btnSaveOtkazDbf').disabled=true;$('btnSaveReconcileActExcel').disabled=true;}
    }
    invalidateReconcile(message){
        const s=this.bus.getState().reconcile;
        this.bus.publish('reconcile.changed',{source:s.source,sourceRevision:-1,orderRows:this.app.orderRecords.length,discrepancies:0,fulfillment:null,metrics:null});
        $('pgReconcileState').textContent=message;
    }
    reconciled(report){this.bus.reconciled(report,this.app.scannerReconciliationRows?'scanner':'editor',this.app.orderRecords.length);}
    noticeDocumentChange(state){clearTimeout(this.noticeTimer);this.noticeTimer=setTimeout(()=>this.app.webos5?.notify(`Накладная обновлена · ${state.editor.rows} строк · ${state.editor.name}`),900);}
    scheduleReconciliation(){clearTimeout(this.recTimer);if(!this.app.orderRecords?.length)return;this.recTimer=setTimeout(async()=>{try{if(this.app.scannerReconciliationRows){this.app.scannerReconciliationRows=this.app.scanner.productionRows();}if($('winReconcile').classList.contains('minimized'))return;await this.app._runReconciliation(false);}catch(e){this.app.currentReconciliation=null;this.invalidateReconcile('Сверка требует обновления: '+e.message);}},220);}
    render(s){this.updateSteps(s);const w=workflow(s),ed=s.editor,sc=s.scanner,rec=s.reconcile;$('pgMissionNetwork').textContent=ProfileManager.getProfile(ed.profile||this.app.activeProfileKey)?.title||ed.profile;$('pgMissionDoc').textContent=ed.demo?'Учебный документ · '+ed.name:ed.name||'Нет документа';$('pgMissionProgress').textContent=`${w.completed} / 5`;for(const [i,b] of [...$('pgPipeline').children].entries()){b.dataset.done=String(w.steps[i]);b.lastElementChild.textContent=w.steps[i]?'Готово':'Ожидает';} $('pgNextAction').textContent=w.next.label+' →';$('pgMissionRows').textContent=String(ed.rows);$('pgMissionScans').textContent=String(sc.finance.packages);$('pgMissionTotal').textContent=rub(ed.finance.total.gross);$('pgMissionAudit').textContent=statuses[ed.demo?'demo':ed.audit]||ed.audit;if(!ed.demo&&ed.audit==='issues')$('pgMissionAudit').textContent+=' · '+ed.issues;$('pgMissionAudit').dataset.tone=ed.audit==='valid'&&!ed.demo?'good':ed.audit==='issues'?'bad':'muted';
        $('pgMissionVat').dataset.demo=String(Boolean(ed.demo));$('pgMissionVat').replaceChildren(...ed.finance.groups.map(g=>{const n=el('div',null,'pg-vat-row');n.append(el('span',g.rate===null?'НДС не указан':g.rate+'%'),el('strong',rub(g.gross)),el('small',g.missing?`${g.missing} без суммы`:`НДС ${rub(g.vat)}`));return n;}));
        $('pgStorageState').textContent=s.storage==='ready'?'Файлы хранятся на этом устройстве':s.storage==='initializing'?'Открытие хранилища…':'Ошибка хранилища: '+s.storage;
        const scanSummary=`Сканкод: ${sc.rows} строк · ${sc.untransferred} не передано · каталог ${sc.catalog} импорт. поз.`;for(const id of ['pgEditorSync','pgWizardSync','pgErpSync','pgReconcileSync'])$(id).textContent=scanSummary+(sc.last?.name?' · '+sc.last.name:'');
        this.renderReconciliationStatus(s,w.reconcileCurrent);this.renderEditorErp(s,w.erpCurrent);$('pgPrintState').textContent=`Печать: ${ed.protocol} поз. для протокола · ${w.forms.labels?'ценники ✓':'ценники —'} · ${w.forms.protocol?'протокол ✓':'протокол —'} · ${w.forms.act?'ТОРГ-2 ✓':'ТОРГ-2 —'}`;
        this.renderRecent(s.files);this.syncControls();
    }
    async refreshFiles(){const token=++this.lastFilesRefresh;try{const nodes=await this.vfs.list();if(token!==this.lastFilesRefresh)return;this.nodes=nodes;this.bus.publish('files.changed',{files:nodes.filter(n=>n.kind==='file'&&!isUnder(nodes,n.id,'trash')).map(({id,name,modified,meta,size,parent})=>({id,name,modified,meta,size,parent}))});this.renderFiles();}catch(e){this.storageError(e);}}
    renderRecent(files){
        const root=$('pgRecentFiles');
        const recent=files.filter(file=>file.meta?.status!=='demo').sort((a,b)=>b.modified-a.modified);
        const latest=recent.find(isEditorCopy);
        const ordered=latest?[latest,...recent.filter(file=>file.id!==latest.id)]:recent;
        const shown=ordered.slice(0,5);
        const signature=JSON.stringify(shown.map(file=>[file.id,file.name,file.modified,fileKind(file)]));
        if(root.dataset.signature===signature)return;
        root.dataset.signature=signature;
        root.replaceChildren();
        if(!shown.length){
            root.append(el('p','Здесь появятся исходные файлы и рабочие копии.','pg-muted'),button('Добавить документ',()=>$('pgVfsInput').click(),'pg40-control'));
            return;
        }
        for(const file of shown){
            const name=fileLabel(file);
            const label=file===latest?'Продолжить редактирование':fileKind(file);
            const b=button('',()=>this.run(()=>this.openNode(file.id)),'pg-recent-item');
            if(file===latest)b.classList.add('pg-recent-resume');
            b.append(el('span',label,'pg-recent-kind'),el('span',name),el('small',fmtDate(file.modified)));
            b.setAttribute('aria-label',label+': '+name);
            root.append(b);
        }
    }
    scheduleEditor(){if(this.editorTouched&&!this.editorDemo)$('pgDocumentSaveState').textContent='Сохраняем рабочую копию…';clearTimeout(this.editorTimer);this.editorTimer=setTimeout(()=>this.flushEditor().catch(e=>this.storageError(e)),350);}
    scheduleScanner(){clearTimeout(this.scannerTimer);this.scannerTimer=setTimeout(()=>this.flushScanner().catch(e=>this.storageError(e)),250);}
    enqueueSave(fn){const job=this.saveQueue.then(fn);this.saveQueue=job.catch(()=>{});return job;}
    async flushEditor({force=false}={}){if(this.suspendSnapshots)return;clearTimeout(this.editorTimer);const a=this.app,s=this.bus.getState().editor,id=this.editorId;if(!this.editorTouched||!force&&this.editorSavedRevision===s.revision&&this.editorSavedAudit===s.audit)return;const payload={version:1,kind:'editor',format:a.driver.id,records:a.records,schema:a.schema,metaHeader:a.metaHeader,profile:a.activeProfileKey,encoding:a.activeEncoding,name:a.activeFileName,demo:this.editorDemo};const blob=new Blob([JSON.stringify(payload)],{type:'application/json'});const name=snapshotName(a.activeFileName);const meta={type:s.format,route:'editor-snapshot',rows:s.rows,total:s.finance.total.gross,network:s.profile,status:s.demo?'demo':s.audit,draft:true};await this.enqueueSave(()=>this.vfs.putFile(blob,{id,name,parent:classifyFolder(name,s.format),meta}));if(id===this.editorId){this.editorSavedRevision=s.revision;this.editorSavedAudit=s.audit;if(this.bus.getState().editor.revision===s.revision&&!this.editorDemo)$('pgDocumentSaveState').textContent='Рабочая копия сохранена на устройстве в '+new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});}}
    async flushScanner(){if(this.suspendSnapshots)return;clearTimeout(this.scannerTimer);const sc=this.app.scanner,s=this.bus.getState().scanner;if(!sc||(!sc.lines.length&&this.lastArchivedBatch!==sc.batchId)||this.scannerSavedRevision===s.revision)return;const id='scan-'+sc.batchId+'-'+this.scannerArchivePrefix;const blob=new Blob([JSON.stringify({version:1,kind:'scanner',batch:sc.batchId,lines:sc.lines,last:sc.last})],{type:'application/json'});await this.enqueueSave(()=>this.vfs.putFile(blob,{id,name:`Сканкод ${sc.batchId.slice(0,8)}.pgdoc.json`,parent:'incoming',meta:{type:'scanner',route:'scanner-snapshot',rows:s.rows,total:s.finance.total.gross,network:this.app.activeProfileKey,status:s.finance.demo?'demo':'pending',draft:true}}));this.scannerSavedRevision=s.revision;this.lastArchivedBatch=s.batch;}
    async archiveOriginal(file,{parent=classifyFolder(file.name),meta={}}={}){const saved=await this.vfs.putFile(file,{name:file.name,parent,meta:{type:'file',assetRole:'original',network:this.app.activeProfileKey,status:'pending',...meta}});return saved;}
    async archiveExport(name,blob,meta={}){try{return await this.vfs.putFile(blob,{name,parent:classifyFolder(name,meta.type),meta:{assetRole:'export',network:this.app.activeProfileKey,status:'pending',...meta}});}catch(e){this.storageError(e);throw e;}}
    async archiveWorkbook(wb,name,meta={}){const data=window.XLSX.write(wb,{bookType:'xlsx',type:'array'});return this.archiveExport(name,new Blob([data],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),meta);}
    async archivePrint(name,html,id,source,sourceRevision,kind,reconcileRevision){try{await this.enqueueSave(()=>this.vfs.putFile(new Blob([html],{type:'text/html;charset=utf-8'}),{id,name,parent:'prints',meta:{type:'print',route:'preview',network:this.app.activeProfileKey,status:'pending',sourceRevision}}));this.bus.publish('print.prepared',{source,sourceRevision,kind,reconcileRevision,prepared:true});}catch(e){this.storageError(e);}}
    async beforeEditorReplace({demo=false,id=uid()}={}){await this.flushEditor({force:true});this.app.scannerReconciliationRows=null;document.getElementById('m5ReconcileSource').hidden=true;this.editorId=id;this.editorDemo=demo;this.editorTouched=true;this.editorSavedRevision=-1;this.editorSavedAudit=null;this.editorSignature=null;}
    async newInvoice(){if(!await this.dialogs.confirm('Текущий рабочий документ будет сохранён в Файлах студии. Открыть новую пустую накладную?','Новая накладная'))return;await this.beforeEditorReplace();this.app.history.clear();this.app.records=[];this.app.metaHeader={};this.app.activeFileName='Новая накладная.dbf';this.app.scannerReconciliationRows=null;this.app.setFormatDriver('nakl');this.app.openApp('winEditor');await this.flushEditor({force:true});}
    async prepareTransfer(rows,target,message){return this.syncDialog.preview(rows,target,{message});}
    async prepareScannerToEditor(rows){
        const {editor}=this.bus.getState(),sample=this.editorDemo;
        const target=sample?'Новая накладная «Приёмка Сканкод»':editor.name||'Текущая накладная';
        const units=rows.reduce((sum,row)=>sum+Number(row.QNT||0),0);
        const details=sample?'Будет открыта новая рабочая накладная. Реквизиты можно заполнить в редакторе.':'Позиции будут добавлены к текущим строкам.';
        const message=`${target}\nЕдиниц к добавлению: ${units.toLocaleString('ru-RU')}. ${details} Коды маркировки сохранятся в рабочей копии.`;
        if(!await this.syncDialog.preview(rows,'Накладная',{title:'Добавить позиции в накладную?',message,submit:'Добавить позиции'}))return false;
        if(this.bus.getState().editor.revision!==editor.revision)throw Error('Накладная изменилась. Проверьте документ и повторите добавление.');
        if(sample){
            await this.beforeEditorReplace();
            this.app.history.clear();
            this.app.records=[];
            this.app.metaHeader={};
            this.app.activeFileName='Приёмка Сканкод.dbf';
            this.app.setFormatDriver('nakl');
        }
        return true;
    }
    async toWizard(){const sc=this.app.scanner,last=sc.last;if(!last?.product?.NAME||last.ambiguous||String(last.source).startsWith('ДЕМО'))throw Error('Сначала отсканируйте известный рабочий товар');if(!await this.prepareTransfer([{...last.product,GTIN:last.scan.gtin,EAN13:last.scan.ean,QNT:1}],'Мастер 2.0','Поля мастера будут заполнены из карточки. Накладная пока не изменится.'))return;this.app.openApp('winWizard');const p=last.product,s=last.scan;const input=$('wizardScannerInput');input.value=s.raw||s.ean||'';const parsed=this.app._renderWizardScan();if(parsed.kind==='invalid'){input.value='';this.app._renderWizardScan();}for(const [id,v] of Object.entries({wzName:p.NAME,wzEan13:s.ean||p.EAN13,wzCodepst:p.CODEPST,wzSer:s.batch||p.SER,wzGdate:s.expiry||p.GDATE,wzQnt:1,wzMarkup:0,wzPrice1:p.PRICE1,wzRegprc:p.REGPRC,wzNds:p.NDS})){$(id).value=v==null?'':String(v);}this.app._updateWizardPrice();}
    lookupEan(ean){const sc=this.app.scanner;if(sc){const key='g:0'+ean,local=sc.catalog.index.get(key)||[];const primary=local.filter(p=>!p.registryImport),hits=primary.length?primary:local;if(hits.length===1)return Object.fromEntries(Object.entries(hits[0]).map(([k,v])=>[k.toLowerCase(),v]));if(hits.length>1)return null;const erp=SQLiteWasmService.lookupByEan13(ean);if(erp)return erp;const base=sc.catalog.seedIndex.get(key);if(base)return Object.fromEntries(Object.entries(base).map(([k,v])=>[k.toLowerCase(),v]));}return SQLiteWasmService.lookupByEan13(ean);}
    renderEditorErp(state,current){
        const {editor}=state;
        const eligible=editor.rows>0&&editor.format==='nakl'&&!editor.demo;
        const saved=state.erp.bySource?.editor;
        const status=document.querySelector('[data-editor-erp-status]');
        const controls=document.querySelector('[data-editor-erp-controls]');
        controls.hidden=!eligible;
        document.querySelector('[data-editor-erp-save]').disabled=Boolean(this.erpSaveBusy)||current;
        $('pgErpSaveEditor').disabled=!eligible||Boolean(this.erpSaveBusy)||current;
        status.textContent=this.erpSaveBusy==='preview'?'Проверьте, какую накладную записываете.':
            this.erpSaveBusy==='saving'?'Сохраняем накладную в учёте…':
            this.erpSaveError?.revision===editor.revision?this.erpSaveError.message:
            current?'Текущая накладная сохранена в учёте.':
            saved?.documentId===this.editorId?'Накладная изменилась после записи в учёт.':
            editor.audit==='issues'?'Перед записью исправьте замечания проверки.':'Запись в учёт выполняется по вашей команде.';
        $('pgErpState').textContent=eligible?status.textContent:'Откройте рабочую накладную, чтобы записать её в учёт.';
    }
    async saveEditorErp(){
        if(this.erpSaveBusy)return;
        const a=this.app;
        let editor=this.bus.getState().editor;
        if(editor.demo||editor.format!=='nakl'||!a.records.length)throw Error('Откройте рабочую накладную');
        if(editor.audit==='pending'){
            a._revalidateDocument(true);
            editor=this.bus.getState().editor;
        }
        if(editor.audit!=='valid'){
            a.openApp('winEditor');
            if(editor.audit==='issues')a.release?.reviewIssues();
            throw Error(editor.audit==='issues'?'Исправьте замечания накладной перед записью в учёт.':'Дождитесь окончания проверки накладной и повторите запись.');
        }
        if(workflow(this.bus.getState()).erpCurrent)return;
        const documentId=this.editorId;
        const rows=ownRows(a.records).map(row=>({...row,QNT:amount(row.QNT)}));
        const active=()=>this.editorId===documentId&&this.bus.getState().editor.revision===editor.revision&&this.bus.getState().editor.audit==='valid';
        this.erpSaveError=null;
        this.erpSaveBusy='preview';
        this.renderEditorErp(this.bus.getState(),false);
        try{
            const accepted=await this.syncDialog.preview(rows,'Учёт',{title:'Сохранить накладную в учёте?',message:`${editor.name||'Накладная без имени'}\nНакладная появится в локальном учёте. Остатки сохранят текущие значения.`,submit:'Сохранить в учёте'});
            if(!accepted)return;
            this.erpSaveBusy='saving';
            this.renderEditorErp(this.bus.getState(),false);
            if(!active())throw Error('Накладная изменилась. Проверьте её и повторите запись.');
            await a._ensureErpReady();
            if(!active())throw Error('Накладная изменилась. Проверьте её и повторите запись.');
            const result=await SQLiteWasmService.saveScannerDocument('edi-'+documentId,rows);
            this.bus.publish('erp.saved',{source:'editor',sourceRevision:editor.revision,persisted:result.persisted,documentId});
            a._showToast(`«${editor.name||'Накладная'}» сохранена в учёте · строк: ${result.count}.`);
        }catch(error){
            this.erpSaveError={revision:editor.revision,message:'Не удалось записать накладную в учёт. '+error.message};
            throw error;
        }finally{
            this.erpSaveBusy=false;
            const state=this.bus.getState();
            this.renderEditorErp(state,workflow(state).erpCurrent);
        }
    }
    async viewEditorErp(){
        const id=this.editorId,name=this.app.activeFileName;
        await this.app._ensureErpReady();
        const saved=await SQLiteWasmService.readScannerDocument('edi-'+id);
        if(this.editorId!==id)throw Error('Открыта другая накладная. Повторите просмотр.');
        await this.dialogs.ask({title:'Запись накладной в учёте',message:saved?
            `${name}\nСохранено ${fmtDate(Date.parse(saved.at))} · строк: ${saved.count}.`+
            (saved.count>saved.rows.length?` Показано первых строк: ${saved.rows.length}.`:''):
            `${name}\nДля этой рабочей копии записи в учёте пока нет.`,
            rows:saved?.rows||[],submit:'Закрыть',dismissOnly:true});
    }
    async classify(file){if(/\.(mdb|accdb|sqlite3?|db|pdf|html?|png|jpe?g|webp)$/i.test(file.name))return classifyStudioFile(file.name);try{const report=await UniversalImporter.importFile(file,file.name,null,{order:true});return classifyStudioFile(file.name,report);}catch(e){const info=classifyStudioFile(file.name);info.readError=e.message;info.route='archive';info.routes=info.routes.filter(option=>option.value==='archive');return info;}}
    folderOptions(){const list=this.nodes.filter(n=>n.kind==='folder'&&!isUnder(this.nodes,n.id,'trash'));return list.map(n=>({value:n.id,label:this.path(n.id)}));}
    path(id){const names=[],seen=new Set();while(id&&!seen.has(id)){seen.add(id);const n=this.nodes.find(x=>x.id===id);if(!n)break;names.unshift(n.name);id=n.parent;}return names.join(' / ');}
    async routeFile(file,{preferred=null,existing=null}={}){if(this.routing)throw Error('Другой импорт ещё выполняется');this.routing=true;try{EdgeCaseGuard.file(file);if(!this.nodes.length)await this.refreshFiles();const info=await this.classify(file);if(this.role!=='pro')info.routes=info.routes.filter(option=>option.value!=='erp');if(preferred&&info.routes.some(r=>r.value===preferred)){info.route=preferred;info.preferred=true;}if(this.parent!=='root'&&!isUnder(this.nodes,this.parent,'trash')&&this.nodes.some(n=>n.id===this.parent))info.folder=this.parent;
        const choice=await this.classifier.choose(file,info,this.folderOptions());if(!choice)return;const saved=existing||await this.archiveOriginal(file,{parent:choice.parent,meta:{route:choice.route,type:info.route==='registry'?'registry':info.route==='order'?'order':choice.route==='price'?'price':choice.route==='otkaz'?'otkaz':info.folder==='databases'?'database':'file',rows:info.count}});if(existing){if(existing.parent!==choice.parent)await this.vfs.move(existing.id,choice.parent);await this.vfs.metadata(existing.id,{route:choice.route});}await this.openRoute(file,choice.route,saved.id);return saved;
    }finally{this.routing=false;}}
    async openRoute(file,route,id){const a=this.app;if(route==='archive'){a.openApp('winFiles');return;}if(route==='sqlite'||route==='access-lite'){a.openApp('winDb');a.accessLite.show();await a.accessLite.run(()=>a.accessLite.importFiles([file]));return;}if(route==='scanner'||route==='registry'){a.openApp('winScanner');await a.scanner.importFile(file,route==='registry',{archivedId:id});return;}if(route==='order'){const rep=await UniversalImporter.importFile(file,file.name,null,{order:true});await a._calculateReconciliation(rep.mappedRecords,a.scannerReconciliationRows||a.records);a.orderRecords=rep.mappedRecords;this.orderFile={name:file.name,records:a.orderRecords};await this.vfs.metadata(id,{type:'order',route:'order',rows:rep.mappedRecords.length});await a.openApp('winReconcile');return;}if(route==='erp'){const rows=await readCatalogFile(file,{chooseTable:names=>a.scanner.chooseTable(names)});if(!await this.prepareTransfer(rows,'Mini-ERP','Импортируется отдельная таблица, без изменения номенклатуры и остатков.'))return;const cols=[...new Set(rows.flatMap(Object.keys))].map(name=>({name,type:'text'}));await a._ensureErpReady();const result=await SQLiteWasmService.importAccessTable(file.name,{name:file.name,columns:cols,rowCount:rows.length},rows);a._erpAccessId=result.id;a._erpSqlResult=null;a._erpAccessOffset=0;a.accessLite?.showLegacy();a.openApp('winDb');a._showToast(`ERP: импорт ${result.rowCount} строк${result.persisted?'':' (только в памяти)'}`);return;}
        // Re-use established import and Access worker, rather than a second incompatible parser.
        a.openApp('winEditor');await a.loadFile(file,{direct:true,archivedId:id,requestedFormat:route==='edi'?'nakl':['price','otkaz'].includes(route)?route:null});
    }
    setupFiles(){const root=$('winFiles');$('pgVfsUpload').addEventListener('click',()=>$('pgVfsInput').click());$('pgVfsRefresh').addEventListener('click',()=>this.refreshFiles());for(const id of ['pgVfsSearch','pgVfsSort','pgVfsDirection','pgVfsTagFilter','pgVfsStatusFilter'])$(id).addEventListener(id==='pgVfsSearch'?'input':'change',()=>this.renderFiles());
        const act=(id,fn)=>$(id).addEventListener('click',()=>this.run(fn));act('pgVfsNewFolder',async()=>{const answer=await this.dialogs.ask({title:'Новая папка',fields:[{name:'name',label:'Имя папки'}],submit:'Создать'});if(answer)await this.vfs.createFolder(this.parent,answer.name);});act('pgVfsRename',async()=>{const n=this.selection();const answer=await this.dialogs.ask({title:'Переименовать',fields:[{name:'name',label:'Имя',value:n.name}],submit:'Сохранить'});if(answer)await this.vfs.rename(n.id,answer.name);});act('pgVfsMove',async()=>{const n=this.selection(),answer=await this.dialogs.ask({title:'Перемещение',fields:[{name:'parent',label:'Папка',value:n.parent,options:this.folderOptions().filter(x=>!isUnder(this.nodes,x.value,n.id))}],submit:'Переместить'});if(answer)await this.vfs.move(n.id,answer.parent);});act('pgVfsDelete',async()=>{const n=this.selection();this.assertNotCurrentCopy(n.id);const trash=isUnder(this.nodes,n.id,'trash');if(!await this.dialogs.confirm(trash?'Удалить окончательно, включая содержимое папки?':'Переместить в корзину?'))return;this.assertNotCurrentCopy(n.id);if(trash)await this.vfs.purge(n.id);else await this.vfs.trash(n.id);this.selected=null;});act('pgVfsRestore',()=>this.vfs.restore(this.selection().id));act('pgVfsTag',async()=>{const n=this.selection(),answer=await this.dialogs.ask({title:'Цветная метка',fields:[{name:'tag',label:'Метка',value:n.tag||'',options:Object.entries(colors).map(([value,label])=>({value,label}))}]});if(answer)await this.vfs.tag(n.id,answer.tag);});act('pgVfsOpen',()=>this.openNode(this.selection().id));act('pgVfsDownload',()=>this.download(this.selection().id));act('pgVfsRoute',async()=>{const n=await this.vfs.get(this.selection().id);if(n.kind!=='file'||!n.body)throw Error('Выберите файл');await this.routeFile(new File([n.body],n.name,{type:n.body.type}),{existing:n});});
        root.addEventListener('dragstart',e=>{const n=e.target.closest('[data-pg-file]');if(!n||!e.dataTransfer)return;e.dataTransfer.setData('application/x-pharmagate-vfs',n.dataset.pgFile);e.dataTransfer.effectAllowed='move';});
    }
    selection(){const n=this.nodes.find(x=>x.id===this.selected);if(!n)throw Error('Выберите файл или папку');return n;}
    goto(id){this.collection51=null;this.parent=id;this.selected=null;$('pgVfsSearch').value='';this.renderFiles();}
    renderFiles(){if(!$('pgVfsList'))return;if(!this.nodes.some(n=>n.id===this.parent&&n.kind==='folder'))this.parent='root';const tree=$('pgVfsTree');tree.replaceChildren();const visit=(parent,depth)=>{for(const n of this.nodes.filter(x=>x.kind==='folder'&&x.parent===parent).sort((a,b)=>Number(b.system)-Number(a.system)||a.name.localeCompare(b.name,'ru'))){const b=button(`${folderIcons[n.id]||'▸'}  ${n.id==='incoming'?'Входящие':n.name}`,()=>this.goto(n.id),'pg-tree-item');b.dataset.pgFolder=n.id;b.style.setProperty('--pg-depth',String(depth));b.setAttribute('aria-current',n.id===this.parent?'page':'false');tree.append(b);visit(n.id,depth+1);}};const home=button('⌂  Все файлы студии',()=>this.goto('root'),'pg-tree-item');home.dataset.pgFolder='root';home.setAttribute('aria-current',this.parent==='root'?'page':'false');tree.append(home);
        for(const [kind,name] of [['drafts','Рабочие копии'],['valid','Проверенные'],['match','Сверка']]){
            const link=button(name,()=>{this.collection51=kind;this.parent='root';this.selected=null;$('pgVfsSearch').value='';$('pgVfsStatusFilter').value='';this.renderFiles();},'pg-tree-item');
            link.setAttribute('aria-current',this.collection51===kind?'page':'false');tree.append(link);
        }
        if(this.collection51)home.setAttribute('aria-current','false');
        visit('root',0);$('pgVfsPath').textContent=this.path(this.parent)||'Файлы студии';
        const category=this.collection51;
        const files=category?this.nodes.filter(n=>n.kind==='file'&&!isUnder(this.nodes,n.id,'trash')&&(category==='drafts'?isEditorCopy(n)||isScannerCopy(n):category==='valid'?n.meta?.status==='valid':n.meta?.type==='order'||n.meta?.type==='otkaz'||/сверк|расхожд|торг.?2/i.test(n.name))).map(n=>({...n,parent:'root'})):this.nodes;
        if(category)$('pgVfsPath').textContent='Файлы студии / '+(category==='drafts'?'Рабочие копии':category==='valid'?'Проверенные':'Сверка');
        const rows=queryNodes(files,{parent:this.parent,search:$('pgVfsSearch').value,sort:$('pgVfsSort').value,direction:Number($('pgVfsDirection').value),tag:$('pgVfsTagFilter').value,status:$('pgVfsStatusFilter').value});const list=$('pgVfsList');list.replaceChildren();for(const n of rows){const tr=el('tr');tr.dataset.pgFile=n.id;tr.tabIndex=0;if(!n.system&&!isUnder(this.nodes,n.id,'trash'))tr.draggable=true;if(n.kind==='folder')tr.dataset.pgFolder=n.id;tr.setAttribute('aria-selected',String(n.id===this.selected));const name=el('td');const b=button((n.kind==='folder'?'📁 ':'▤ ')+fileLabel(n),()=>this.run(()=>this.openNode(n.id)),'pg-file-open');name.append(b);if(n.tag){const dot=el('span','●','pg-tag');dot.dataset.tag=n.tag;dot.title=colors[n.tag];name.prepend(dot);}tr.append(name,el('td',fileKind(n)),el('td',fmtDate(n.modified)),el('td',size(n.size)),el('td',n.meta?.network||'—'),el('td',statuses[n.meta?.status]||'—'));tr.addEventListener('click',()=>{this.selected=n.id;this.renderSelection();for(const r of list.children)r.setAttribute('aria-selected',String(r.dataset.pgFile===n.id));});tr.addEventListener('keydown',e=>{if(e.target!==tr)return;if(e.key==='Enter'){e.preventDefault();this.run(()=>this.openNode(n.id));}else if(e.key===' '){e.preventDefault();tr.click();}});list.append(tr);} $('pgVfsEmpty').hidden=rows.length>0;$('pgVfsCount').textContent=`${rows.length} объектов`;
        if(this.selected&&!rows.some(n=>n.id===this.selected))this.selected=null;this.renderSelection();}
    renderSelection(){const n=this.nodes.find(x=>x.id===this.selected),root=$('pgVfsMeta');
        root.replaceChildren(el('div',n?.kind==='file'?(n.name.split('.').pop()||'Файл').slice(0,8).toUpperCase():'▱','file51'),el('strong',n?fileLabel(n):'Выберите файл для просмотра'));
        $('pgVfsOpen').textContent=n?.kind==='folder'?'Открыть папку':isEditorCopy(n)?'Продолжить редактирование':isScannerCopy(n)?'Открыть список приёмки':'Открыть файл';if(n)for(const [key,val] of [['Вид',fileKind(n)],['Размер',size(n.size)],['Изменён',fmtDate(n.modified)],['Сеть',n.meta?.network],['Строк',n.meta?.rows],['Сумма с НДС',n.meta?.total!=null?rub(n.meta.total):null],['ФЛК',statuses[n.meta?.status]],['Папка',this.path(n.parent)]]){const p=el('p');p.append(el('span',key),el('b',val??'—'));root.append(p);}const trash=n&&isUnder(this.nodes,n.id,'trash');for(const id of ['pgVfsRename','pgVfsMove','pgVfsDelete','pgVfsTag'])$(id).disabled=!n||n.system||(trash&&id!=='pgVfsDelete');$('pgVfsRestore').disabled=!n||n.parent!=='trash';$('pgVfsOpen').disabled=!n||Boolean(trash&&n.kind==='file');$('pgVfsDownload').disabled=!n||n.kind!=='file';$('pgVfsRoute').disabled=!n||n.kind!=='file'||Boolean(trash)||n.meta?.draft||n.meta?.type==='print';$('pgVfsNewFolder').disabled=isUnder(this.nodes,this.parent,'trash');const trashButton=$('pgVfsDelete');
        const holdsCurrent=n&&!trash&&isUnder(this.nodes,this.editorId,n.id);
        if(holdsCurrent)trashButton.disabled=true;
        trashButton.textContent=holdsCurrent?'Сначала откройте другой документ':trash?'Удалить навсегда':'В корзину';}
    assertNotCurrentCopy(id){
        if(isUnder(this.nodes,this.editorId,id))
            throw Error('Эта рабочая копия сейчас открыта. Сначала откройте другой документ.');
    }
    async dropInternal(id,parent){if(!parent)throw Error('Перетащите на папку');if(parent==='trash'){this.assertNotCurrentCopy(id);return this.vfs.trash(id);}return this.vfs.move(id,parent);}
    async download(id){const n=await this.vfs.get(id);if(!n?.body)throw Error('Содержимое отсутствует');const url=URL.createObjectURL(n.body),a=el('a');a.href=url;a.download=n.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
    async openNode(id){const n=await this.vfs.get(id);if(!n)throw Error('Файл не найден');if(n.kind==='folder'){this.app.openApp('winFiles');this.goto(n.id);return;}if(isUnder(this.nodes,id,'trash'))throw Error('Сначала восстановите файл из корзины');if(!n.body)throw Error('Содержимое отсутствует');if(isEditorCopy(n)&&n.id===this.editorId){this.app.openApp('winEditor');return;}if(isEditorCopy(n)||isScannerCopy(n)){const p=validateSnapshot(JSON.parse(await n.body.text()));if(p.kind==='editor'){if(!await this.dialogs.confirm(`${fileLabel(n)} · сохранено ${fmtDate(n.modified)}. Текущая накладная будет сохранена как рабочая копия.`,'Продолжить редактирование?','Открыть рабочую копию'))return;await this.beforeEditorReplace({demo:p.demo===true,id:n.id});const a=this.app;a.history.clear();a.records=p.records;a.metaHeader=p.metaHeader||{};a.activeProfileKey=ProfileManager.getProfile(p.profile)?p.profile:a.activeProfileKey;a.activeFileName=p.name||n.name;const schema=new DocumentSchema(p.schema.name,p.schema.title,p.schema.headerFields,p.schema.fields.map(f=>new FieldRule(f.name,f.type,f.length,f.decimal,f.required,f.userName,f.defaultValue,f.synonyms||[])));a.setFormatDriver(p.format,schema);a.activeEncoding=p.encoding||a.activeEncoding;a.openApp('winEditor');}else{if(!await this.dialogs.confirm('Открыть сохранённый документ Сканкода? Текущие сканы будут сохранены.','Восстановление сканов'))return;await this.flushScanner();const sc=this.app.scanner;sc.stopCamera();sc.generation++;sc.lines=p.lines;sc.batchId=p.batch||uid();this.scannerArchivePrefix=uid();this.scannerSavedRevision=-1;sc.last=p.last||null;sc.renderCard();sc.renderLines();this.app.openApp('winScanner');}return;}
        if(n.meta?.type==='print'&&n.body.type.startsWith('text/html')){const frame=$('pgVfsPreviewFrame');frame.srcdoc=await n.body.text();$('pgVfsPreviewTitle').textContent=n.name;$('pgVfsPreview').showModal();return;}if(n.meta?.type==='print'){await this.download(id);return;}const f=new File([n.body],n.name,{type:n.body.type});if(n.meta?.route&&n.meta.route!=='archive'){if(!await this.dialogs.confirm(`${n.name}. Файл откроется в сохранённом разделе. Правки из рабочей копии хранятся отдельно.`,'Открыть исходный файл?','Открыть файл'))return;await this.openRoute(f,n.meta.route,n.id);}else if(/\.(pdf|html?|png|jpe?g|webp)$/i.test(n.name)){await this.download(id);}else await this.routeFile(f,{existing:n});}
}
