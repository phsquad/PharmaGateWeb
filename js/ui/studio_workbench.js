import { APP_CONFIG } from '../engine/app_config.js';
import { decimal, expiryDate } from '../engine/edge_case_guard.js';
import { paintStudioIcon } from './studio_icons.js';

export const VERSION_RULE = 'ГОД.МАЖОР.ПАТЧ · 2026.X.0 — глобальный релиз при завершении 80% и более крупных изменений. 2026.X.1, 2026.X.2 и далее — точечные патчи до 30% изменений без смены архитектуры.';
const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const dt = new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});
const DAY = 86400000;
const time = date => Date.parse(date+'T00:00:00Z');
const text = (tag,value) => Object.assign(document.createElement(tag),{textContent:value});
export function actionButton(label,icon,action) {
    const button = text('button',label);
    button.type = 'button';
    paintStudioIcon(button,icon);
    button.onclick = action;
    return button;
}

export function reportDialog(title,content) {
    const dialog = document.createElement('dialog');
    dialog.className = 'pg90-dialog pg-os-dialog';
    dialog.setAttribute('aria-label',title);
    const header = document.createElement('header');
    header.append(text('h2',title),actionButton('Закрыть','close',()=>dialog.close()));
    dialog.append(header,content);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
}

export function expiryRows(records, today, days) {
    return records.flatMap(row=>{
        const date=expiryDate(row.GDATE);
        if (!date || date.startsWith('1900-') || date.startsWith('1990-')) return [];
        const delta=Math.round((time(date)-time(today))/DAY);
        return delta <= days ? [{name:String(row.NAME||row.CODEPST||'Позиция'),series:String(row.SER??''),date,delta}] : [];
    }).sort((a,b)=>a.delta-b.delta||a.name.localeCompare(b.name,'ru'));
}

export function priceRows(records,order) {
    const index = new Map();
    const key = row => String(row.CODEPST??'').trim() || String(row.EAN13??'').trim();
    for (const r of order) {
        const id=key(r),price=decimal(r.PRICE??r.PRICE2);
        if (!id || !Number.isFinite(price) || price<=0) continue;
        if (!index.has(id)) index.set(id,{price,ean:String(r.EAN13??'').trim()});
        else if (index.get(id)?.price!==price || index.get(id)?.ean!==String(r.EAN13??'').trim()) index.set(id,null);
    }
    return records.flatMap(r=>{
        const match=index.get(key(r)), actual=decimal(r.PRICE2??r.PRICE);
        if(!match||!Number.isFinite(actual)||actual<0||match.ean&&r.EAN13&&match.ean!==String(r.EAN13).trim()) return [];
        const difference=Math.round((actual-match.price)*100)/100;
        return [{name:String(r.NAME||key(r)),expected:match.price,actual,difference}];
    }).sort((a,b)=>Math.abs(b.difference)-Math.abs(a.difference)||a.name.localeCompare(b.name,'ru'));
}

function table(columns,rows,empty) {
    const box=document.createElement('div');
    box.className='pg90-report-table';
    if (!rows.length) { box.append(text('p',empty)); return box; }
    const t=document.createElement('table'),h=t.createTHead().insertRow();
    for(const col of columns){const th=text('th',col);th.scope='col';h.append(th);}
    const body=t.createTBody();
    for(const row of rows.slice(0,250)){const tr=body.insertRow();for(const cell of row)tr.insertCell().textContent=cell;}
    if(rows.length>250)box.append(text('p','Показаны первые 250 из '+rows.length+' записей.'));
    box.append(t);
    return box;
}

export function showExpiry(app) {
    const form=document.createElement('div'),select=document.createElement('select'),rows=document.createElement('div');
    select.name='expiry-period';
    for (const value of [15,30,60,90]) select.add(new Option(value+' дней',String(value)));
    select.value='30';
    const label=text('label','Горизонт ');
    label.append(select);
    form.append(text('p','Истёкшие сроки выделены в списке. Решение об уценке принимает сотрудник.'),label,rows);
    const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
    const render=()=>{
        const records=(app.scanner?.lines ?? []).filter(line=>!line.transferred&&!line.source.startsWith('ДЕМО'))
            .map(({product,scan})=>({...product,SER:scan.batch||product.SER,GDATE:scan.expiry||product.GDATE}));
        const positions=[...app.records,...records];
        rows.replaceChildren(table(['Дата','Позиция','Серия','Решение'],expiryRows(positions,today,Number(select.value))
            .map(r=>[dt.format(time(r.date)),r.name,r.series||'—',r.delta<0?'Срок истёк':r.delta===0?'Истекает сегодня':'Проверить уценку · '+r.delta+' дн.']),
        'В выбранном горизонте нет позиций с известным сроком.'));
    };
    select.onchange=render;
    render();
    reportDialog('Календарь сроков и уценки',form);
}

export function showPrices(app) {
    const rows=priceRows(app.scannerReconciliationRows||app.records,app.orderRecords||[]);
    const box=document.createElement('div');
    box.append(text('p','Цена за единицу с НДС по заказу и поставке. Неоднозначные позиции требуют ручной сверки.'),
        table(['Позиция','Заказ','Поставка','Разница'],rows.map(r=>[r.name,money.format(r.expected),money.format(r.actual),money.format(r.difference)]),
        'Загрузите заказ и накладную с совпадающими артикулами или штрихкодами.'));
    reportDialog('Контроль закупочных цен',box);
}

export function showQuickReport(app) {
    const s=app.studioBus.getState();
    const content=table(['Источник','Текущие данные'],[
        ['Накладная',s.editor.rows+' строк · '+s.editor.issues+' замечаний'],
        ['Сканкод',s.scanner.rows+' строк · '+s.scanner.untransferred+' не передано'],
        ['Ведомость агента',(app.scanner?.agentRows?.length||0)+' строк'],
        ['Сверка',s.reconcile.orderRows+' строк заказа · '+s.reconcile.discrepancies+' расхождений последнего расчёта'],
        ['Файлы',s.files.length+' объектов вне корзины']
    ],'');
    reportDialog('Экспресс-отчёт по рабочей смене',content);
}

export function showShortcuts(app) {
    const shortcuts=app.shortcuts?.getAll?.() ?? [];
    const panel=table(['Действие','Клавиши'],shortcuts.map(x=>[x.title||x.label||x.description||x.id,
        x.formatted||'Не назначено']), 'Клавиши ещё не загружены.');
    reportDialog('Клавиши текущей оболочки',panel);
}

export function legalCard() {
    const card=document.createElement('section');
    card.className='pg90-legal';
    const contact=text('a',APP_CONFIG.SUPPORT_EMAIL);
    contact.href='mailto:'+APP_CONFIG.SUPPORT_EMAIL;
    paintStudioIcon(contact,'mail');
    const status=text('span','');
    status.setAttribute('role','status');
    const copy=actionButton('Скопировать почту','copy',async()=>{
        try { await navigator.clipboard.writeText(APP_CONFIG.SUPPORT_EMAIL); status.textContent='Почта скопирована.'; }
        catch { status.textContent='Выделите адрес рядом и скопируйте вручную.'; }
    });
    card.append(text('h3','О программе и авторских правах'),
        text('p','Разработчик и правообладатель — Alexander Talents Agency'),
        text('p','© 2026 Alexander Talents Agency. Все права защищены.'),
        text('p','ПО работает локально на устройстве пользователя и не является официальным государственным шлюзом ФНС, МДЛП или ГРЛС; расчётные предельные цены и подсказки носят справочный характер'),
        contact,copy,status);
    return card;
}

export function mountWorkbench(app) {
    document.getElementById('tabSystem')?.append(legalCard());
    const footer=document.createElement('footer');
    footer.append(legalCard());
    document.getElementById('pgMissionHub')?.append(footer);
    const tools=document.createElement('div');
    tools.className='pg90-workbench-tools';
    const expiry=actionButton('Календарь сроков и уценки','calendar',()=>showExpiry(app));
    const prices=actionButton('Контроль закупочных цен','prices',()=>showPrices(app));
    tools.append(expiry,prices);
    document.getElementById('pgMissionHub')?.querySelector('.pg-mission-heading')?.after(tools);
    const shell=document.createElement('div');
    shell.className='pg90-shell-tools';
    shell.append(
        actionButton('Качество поставки','shield',()=>{
            const {editor,reconcile}=app.studioBus.getState();
            reportDialog('Качество поставки',table(['Проверка','Состояние'],[
                ['ФЛК',editor.audit==='pending'?'Ожидает проверки':editor.issues+' замечаний'],
                ['Сверка',reconcile.orderRows?reconcile.discrepancies+' расхождений':'Заказ не загружен']
            ],''));
        }),
        actionButton('Календарь сроков','calendar',()=>showExpiry(app)),
        actionButton('Сравнить цены','prices',()=>showPrices(app)),
        actionButton('Карточка раскладки','layout',()=>app.geometry90.show())
    );
    [...shell.children].forEach((button,index)=>{
        button.dataset.pgShellTool=['hub','app','modern-os','retro-os'][index];
    });
    document.getElementById('osTopBar')?.append(shell);
    const terminal=actionButton('Клавиши TTY','tty',()=>showShortcuts(app));
    document.getElementById('pg41TTYExit')?.after(terminal);
}
