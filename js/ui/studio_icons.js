const SVG = 'http://www.w3.org/2000/svg';
const glyphs = {
    file: 'M6 3h8l4 4v14H6z M14 3v5h4 M9 13h6m-6 4h6',
    open: 'M3 9V5h7l2 3h9v12H3z M3 12h18',
    save: 'M4 3h13l3 3v15H4z M8 3v6h8V3 M8 21v-8h8v8',
    repair: 'M5 19l11-11 3 3L8 22z M5 3v6m-3-3h6 M17 2v5m-2.5-2.5h5 M19 15v5m-2.5-2.5h5',
    balance: 'M12 3v18m-6 0h12M4 7h16M6 7l-4 8h8z M18 7l-4 8h8z',
    scan: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M7 7h4v4H7zm6 6h4v4h-4z M13 7h4m-10 8v2m2 0h2',
    camera: 'M3 7h5l2-3h4l2 3h5v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
    cloud: 'M6 18a4 4 0 1 1 1-8 5 5 0 0 1 10-1 4.5 4.5 0 0 1 1 9z M9 14h6m-3-3v6',
    book: 'M3 4h6l3 2 3-2h6v15h-6l-3 2-3-2H3z M12 6v15 M6 8h3m6 0h3m-12 4h3m6 0h3',
    guide: 'M3 4h18v13H3z M9 21h6m-3-4v4 M8 10l2 2 5-5',
    lock: 'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2',
    unlock: 'M6 11h12v10H6z M8 11V7a4 4 0 0 1 7-3 M12 15v2',
    calendar: 'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16 M8 14h2m4 0h2m-8 4h2',
    prices: 'M4 4v16h16 M7 16l4-5 3 2 5-7m-4 0h4v4',
    report: 'M4 3h16v18H4z M8 16v-3m4 3V8m4 8v-5',
    keyboard: 'M2 5h20v14H2z M5 9h1m3 0h1m3 0h1m3 0h1 M5 13h1m3 0h6m2 0h1',
    zoom: 'M3 5h18v14H3z M9 12h6m-3-3v6',
    access: 'M12 3c5 0 8 2 8 4s-3 4-8 4-8-2-8-4 3-4 8-4z M4 7v10c0 2 3 4 8 4s8-2 8-4V7 M4 12c0 2 3 4 8 4s8-2 8-4',
    settings: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6',
    basic: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-3a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v3',
    staff: 'M4 8h16v12H4z M8 8V4h8v4 M4 12l8 3 8-3 M10 15h4',
    pro: 'M12 2l9 5v10l-9 5-9-5V7z M12 7l4 5-4 5-4-5z',
    inclusive: 'M12 4a1.5 1.5 0 1 0 0-.1z M4 8l8 2 8-2m-8 2v5m0 0l-4 6m4-6l4 6',
    hub: 'M3 3h18v18H3z M3 9h18m-9 0v12 M6 6h1m2 0h1',
    app: 'M3 4h18v16H3z M6 7h3m3 0h3m-9 5h12m-12 4h8',
    modern: 'M3 3h18v18H3z M5 6h6v8H5z M13 6h6v5h-6z M8 18h8',
    retro: 'M3 4h18v16H3z M3 8h18m-6-2h1m2 0h1 M6 11h7v5H6z',
    tty: 'M2 4h20v16H2z M6 8l4 4-4 4m7 0h5',
    phone: 'M7 2h10v20H7z M10 5h4m-4 14h4 M3 9v6m18-6v6',
    filter: 'M3 5h18l-7 8v5l-4 2v-7z',
    down: 'M5 4h14M5 9h7m-7 5h7m4-4v10m-3-3 3 3 3-3',
    range: 'M6 5H3v14h3m12-14h3v14h-3 M8 12h8m-4-4v8',
    search: 'M15 10a5 5 0 1 1-10 0 5 5 0 0 1 10 0zm-1 4 6 6',
    copy: 'M8 7h12v14H8z M16 7V3H4v14h4',
    info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M12 11v6m0-10v1',
    time: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v6l4 2',
    audio: 'M4 9h4l5-4v14l-5-4H4z M16 9a4 4 0 0 1 0 6m2-9a7 7 0 0 1 0 12',
    power: 'M12 2v9 M7 5a8 8 0 1 0 10 0',
    mail: 'M3 5h18v14H3z M3 6l9 7 9-7',
    shield: 'M12 2l8 4v6c0 5-8 10-8 10s-8-5-8-10V6z M8 12l3 3 5-6',
    list: 'M4 4h16v16H4z M7 8h2m2 0h6M7 12h2m2 0h6M7 16h2m2 0h6',
    more: 'M4 12h2m5 0h2m5 0h2',
    close: 'M5 5l14 14m0-14L5 19',
    layout: 'M3 4h18v16H3z M11 4v16m3-11h4m-4 5h4',
    palette: 'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3c-.9-1 0-2.7 1.5-2.7h2a3 3 0 0 0 3-3 9 9 0 0 0-9-9z M7 12h.2M9 7h.2M14 7h.2M17 10h.2',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c6 4 6 14 0 18-6-4-6-14 0-18z',
    cursor: 'M5 3l14 11-7 1-3 6z',
    contrast: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 3v18 M13 7l4 4m-4 0 4 4',
    bolt: 'M13 2l-8 12h6l-1 8 9-12h-6z',
    sliders: 'M5 3v5m0 4v9m7-18v10m0 4v4m7-18v2m0 4v12M3 8h4v4H3zm7 5h4v4h-4zm7-8h4v4h-4z',
    tag: 'M3 4h9l9 9-8 8-10-10z M7 8h.1',
    monitor: 'M3 4h18v13H3z M8 21h8m-4-4v4'
};
const names = {
    winScanner:'scan',winEditor:'file',winReconcile:'balance',winDb:'access',winSettings:'settings',
    winFiles:'open',winGuide:'guide',winWizard:'repair',winKb:'book',winInspector:'report',winSchema:'layout',
    'modern-os':'modern','retro-os':'retro','tty-terminal':'tty'
};
const tabs={tabPersonalization:'palette',tabDesktop:'monitor',tabOptimization:'bolt',tabSounds:'audio',
    tabShortcuts:'keyboard',tabCloud40:'cloud',tabFlk:'shield',tabStorage:'access',tabSystem:'settings',tabTime:'time'};
const categories = [
    ['cursor', /курс[о]р/i], ['contrast', /контраст|прозрач|размыт/i], ['palette', /обои|оформлен|палитр|цвет|тем[ауы]/i],
    ['globe', /регион|язык|сеть|интернет/i], ['tag', /ценник|этикет/i], ['bolt', /производительност|ускорени/i],
    ['sliders', /плотност|фильтр|сдвиг/i],
    ['camera', /камер|видео|фото|фонар/i], ['scan', /скан|штрих|qr|датамат/i],
    ['cloud', /облак|google|реестр.*сет/i], ['phone', /телефон|тсд|устройств/i],
    ['lock', /зафикс|блокиров|защит/i], ['calendar', /срок|календар|дат[ауые]/i],
    ['prices', /цен[аыоу]|наценк|прайс/i], ['balance', /свер|сравн|расхожд/i],
    ['repair', /исправ|ремонт|мастер/i], ['save', /сохран|скачат|экспорт/i], ['open', /откры|импорт|загруз/i],
    ['access', /access|sqlite|баз[аыу]|хранил/i], ['book', /гид|справ|знани/i],
    ['shield', /флк|провер|аудит|соглас/i], ['keyboard', /клавиш|команд|горяч/i],
    ['audio', /звук|громк/i], ['time', /врем|час/i], ['zoom', /масштаб|dpi|шрифт/i],
    ['inclusive', /инклюзив|доступност/i], ['layout', /окн|панел|оболоч|размер|рабочий стол/i],
    ['file', /файл|документ|накладн/i], ['power', /систем|режим|нагрузк|энерг/i],
    ['search', /поиск|найти/i], ['report', /отч[её]т|сводк|истори/i]
];

export function studioIcon(key) {
    const svg = document.createElementNS(SVG, 'svg');
    for (const [k,v] of Object.entries({ viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
        'stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false' }))
        svg.setAttribute(k,v);
    svg.classList.add('pg90-icon');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', glyphs[key] ?? glyphs.settings);
    svg.append(path);
    return svg;
}

export function paintStudioIcon(node, key) {
    if (!node || node.querySelector(':scope > .pg90-icon')) return;
    if (node.matches('input, select, textarea')) return;
    const label = node.getAttribute('aria-label') || node.textContent.trim();
    if (!label || node.children.length === 0 && node.matches('button') && /^[\s\p{P}\p{S}]+$/u.test(label) && !node.hasAttribute('aria-label')) return;
    const icon = key || node.dataset.pgIcon || names[node.dataset.app] || tabs[node.dataset.tab] || names[node.dataset.shellChoice] ||
        node.dataset.shellChoice || categories.find(([,rule]) => rule.test(label))?.[0] || 'settings';
    const prefix = /^[\s]*[\p{Extended_Pictographic}\uFE0F\u200D]+\s*/u;
    const first = node.firstChild;
    if (first?.nodeType === 3 && first.textContent.replace(prefix,'').trim()) first.textContent = first.textContent.replace(prefix,'');
    if (first?.nodeType === 1 && first.tagName === 'SPAN' && prefix.test(first.textContent) &&
        !first.id && !first.querySelector('input,select,button') && !first.textContent.replace(prefix,'').trim()) first.remove();
    node.prepend(studioIcon(icon));
}

export function observeStudioIcons() {
    const selector = '#desktopArea button, #desktopArea summary, #winSettings label, #winSettings .pg40-settings-card h3, ' +
        '#winSettings .pg41-card h3, #winSettings .pg41-card h2, #desktopArea [data-app], #pg41Terminal button, #pg41Terminal label, ' +
        '#pgMissionHub h2, #osTopBar button, [data-pg-icon]';
    const repaint = root => {
        if (root.matches?.(selector)) paintStudioIcon(root);
        root.querySelectorAll?.(selector).forEach(node => paintStudioIcon(node));
    };
    const selectors=[
        ['pg40ComplexitySettings',{basic:'basic',staff:'staff',pro:'pro'}],
        ['pg41ShellSelect',{hub:'hub',app:'app','modern-os':'modern','retro-os':'retro','tty-terminal':'tty'}]
    ];
    for(const [id,icons] of selectors){
        const select=document.getElementById(id);
        const label=select?.closest('label');
        if(!label)continue;
        const update=()=>{
            label.dataset.pgIcon=icons[select.value]||'layout';
            label.querySelector(':scope > .pg90-icon')?.remove();
            paintStudioIcon(label);
        };
        select.addEventListener('change',()=>queueMicrotask(update));
        update();
    }
    repaint(document);
    const observer = new MutationObserver(records => {
        for (const record of records) {
            if (record.target.matches?.(selector) && !record.target.querySelector(':scope > .pg90-icon')) repaint(record.target);
            for (const node of record.addedNodes) if (node.nodeType === 1 && !node.classList.contains('pg90-icon')) repaint(node);
        }
    });
    observer.observe(document.body, { childList:true, subtree:true });
    return observer;
}
