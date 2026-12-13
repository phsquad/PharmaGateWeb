import { paintStudioIcon } from './studio_icons.js';

const key = 'pg_module_popovers';
const names = { winEditor:'Накладная',winScanner:'Сканкод',winReconcile:'Сверка',winFiles:'Файлы',
    winDb:'Базы и формы',winSchema:'Конструктор',winWizard:'Мастер',winInspector:'Инспектор',
    winSettings:'Настройки',winGuide:'Гид',winKb:'База знаний' };

function popoverLines(id, app) {
    const state = app.studioBus.getState();
    if (id === 'winEditor' || id === 'winInspector') {
        const counts = new Map();
        for (const issue of app.issues ?? []) {
            const field = issue.field || 'Реквизиты документа';
            counts.set(field, (counts.get(field) || 0) + 1);
        }
        const rows = [...counts].sort((a,b) => b[1]-a[1]).slice(0,3);
        return [app.metaHeader?.SENDER_NAME || 'Поставщик в шапке не указан',
            ...(rows.length ? rows.map(([field,count]) => field + ' · ' + count) : ['По текущему расчёту ФЛК замечаний нет.'])];
    }
    if (id === 'winScanner') {
        const sc = app.scanner;
        const age = sc?.agentCacheAt ? Math.max(0,Math.floor((Date.now()-sc.agentCacheAt)/60000)) : null;
        return sc?.agentMode === 'agent' ? [
            sc.agentReady && age !== null ? 'Снимок реестра · ' + age + ' мин назад' : 'Снимок реестра ещё не загружен',
            sc.draftGuard?.stale ? 'В другой вкладке изменился черновик.' : 'Локальные строки · ' + (sc.agentRows?.length || 0)
        ] : ['Импортировано в каталог · '+ (state.scanner.catalog || 0), 'Ctrl+V распознаёт снимок экрана в активном Сканкоде.'];
    }
    if (id === 'winReconcile') return ['Строк в заказе · '+state.reconcile.orderRows,
        'Сверка по источнику «'+(state.reconcile.source === 'scanner' ? 'Сканкод' : 'Накладная')+'»',
        'Расхождений в последнем расчёте · '+state.reconcile.discrepancies];
    if (id === 'winFiles') return ['Файлов вне корзины · '+state.files.length,
        state.storage === 'ready' ? 'Локальное хранилище доступно.' : 'Хранилище · '+state.storage];
    const hints = {
        winDb:'Карточка Access Lite показывает рабочую копию. Исходный файл остаётся отдельно.',
        winSchema:'При сужении поля DBF следите за длиной значения в байтах.',
        winWizard:'Начните с кода упаковки. Если товар найден, сверяйте форму выпуска и дозировку.',
        winSettings:'Роль меняет рабочие инструменты. Инклюзивный вид настраивается независимо.',
        winGuide:'Упражнения сохраняются на этом устройстве. Ими можно заниматься по одному.',
        winKb:'Выберите правило по полю из замечаний ФЛК, чтобы увидеть причину и пример.'
    };
    return [hints[id]];
}

export function mountModulePopovers(app) {
    let enabled = true;
    try { enabled = localStorage.getItem(key) !== 'false'; } catch {}
    const controls = [];
    const label = document.createElement('label');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.name = key;
    toggle.checked = enabled;
    label.append(toggle, ' Мини-подсказки модулей');
    document.getElementById('tabSystem')?.prepend(label);
    for (const [id,name] of Object.entries(names)) {
        const heading = document.getElementById(id)?.querySelector('.win-header');
        if (!heading) continue;
        const info = document.createElement('button');
        info.type = 'button';
        info.className = 'pg90-module-info';
        info.setAttribute('aria-label','Дополнительная сводка · '+name);
        info.setAttribute('aria-expanded','false');
        paintStudioIcon(info,'info');
        const panel = document.createElement('section');
        panel.className = 'pg90-module-popover';
        panel.hidden = true;
        panel.setAttribute('aria-label','Сводка · '+name);
        const title = document.createElement('strong');
        title.textContent = 'Сводка · '+name;
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'pg90-icon-control';
        close.setAttribute('aria-label','Закрыть сводку');
        paintStudioIcon(close,'close');
        const lines = document.createElement('ul');
        panel.append(title,close,lines);
        const strip = document.createElement('div');
        strip.className = 'pg90-module-strip';
        strip.hidden = true;
        heading.after(strip);
        heading.append(info);
        heading.parentElement.append(panel);
        const hide = () => { panel.hidden = true; info.setAttribute('aria-expanded','false'); };
        close.onclick = () => { hide(); info.focus(); };
        info.onclick = () => {
            if (!panel.hidden) return hide();
            controls.forEach(entry => entry.hide());
            lines.replaceChildren(...popoverLines(id,app).map(line => Object.assign(document.createElement('li'),{textContent:line})));
            panel.hidden = false;
            info.setAttribute('aria-expanded','true');
            close.focus();
        };
        info.hidden = !enabled;
        controls.push({ info,panel,hide,heading,strip,win:heading.parentElement });
    }
    const hideOutside = event => {
        for (const {info,panel,hide} of controls)
            if (!panel.hidden && !panel.contains(event.target) && !info.contains(event.target)) hide();
    };
    document.addEventListener('pointerdown',hideOutside);
    document.addEventListener('keydown',event => {
        if (event.key !== 'Escape') return;
        const entry = controls.find(({panel}) => !panel.hidden);
        if (entry) { entry.hide(); entry.info.focus(); }
    });
    const observer = new MutationObserver(records => {
        for (const {target} of records) if (target.classList.contains('minimized')) controls.find(e=>e.win===target)?.hide();
    });
    for (const {win} of controls) observer.observe(win,{attributes:true,attributeFilter:['class']});
    function placeTriggers() {
        for(const {info,heading,strip} of controls){
            const useStrip=getComputedStyle(heading).display==='none';
            strip.hidden=!enabled||!useStrip;
            const host=useStrip?strip:heading;
            if(info.parentElement!==host)host.append(info);
        }
    }
    const placement=new MutationObserver(placeTriggers);
    placement.observe(document.body,{attributes:true,attributeFilter:['class','data-ui-shell']});
    window.addEventListener('resize',placeTriggers);
    placeTriggers();
    toggle.onchange = () => {
        enabled=toggle.checked;
        try { localStorage.setItem(key,String(toggle.checked)); } catch {}
        controls.forEach(({info,hide})=>{info.hidden=!enabled; if (!enabled) hide();});
        placeTriggers();
    };
}
