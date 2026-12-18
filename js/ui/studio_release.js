import { legalCard, VERSION_RULE } from "./studio_workbench.js";
import { APP_CONFIG } from '../engine/app_config.js';
import { googleSheetTarget, summarizeCloudRows42 } from '../services/scanner_catalog.js';
import { exportPreferences } from '../services/smart_habits_engine.js';
import { UniversalImporter } from '../services/universal_importer.js';
import { dailyVisits } from '../domain/scanner_engine.js';
import { FLKEngine } from '../domain/flk_engine.js';
import { CommercialGuard } from '../domain/commercial_guard.js';
import { getNaklSchema } from '../domain/models.js';
import { PharmaMath } from '../engine/pharma_math.js';
import { EdgeCaseGuard } from '../engine/edge_case_guard.js';

const $=id=>document.getElementById(id);
function el(tag,text,cls){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(cls)node.className=cls;
    return node;
}
function button(label,action){
    const b=el('button',label,'pg60-link');
    b.type='button';
    b.onclick=async()=>{
        b.disabled=true;
        try{await action(b);}
        catch(e){alert(e.message);}
        finally{b.disabled=false;}
    };
    return b;
}
function panel(title){
    const d=el('dialog',null,'pg60');
    d.setAttribute('aria-label',title);
    const head=el('header');
    head.append(el('h2',title),button('Закрыть',()=>d.close()));
    d.append(head);
    d.onclose=()=>d.remove();
    document.body.append(d);
    d.showModal();
    return d;
}
function draft(title,text){
    const d=panel(title), area=el('textarea');
    area.value=text; area.setAttribute('aria-label',title);
    d.append(area,button('Копировать',async b=>{
        area.select();
        await navigator.clipboard.writeText(area.value);
        b.textContent='Скопировано';
    }));
    return d;
}

function formatReleaseNotes(text){
    const container=el('div',null,'pg70-release-notes');
    let block=null;
    let code=null;
    for(const line of text.split('\n')){
        if(line.startsWith('```')){
            if(code){container.append(el('pre',code.join('\n')));code=null;}
            else code=[];
            block=null;
            continue;
        }
        if(code){code.push(line);continue;}
        if(!line.trim()){block=null;continue;}
        const heading=line.match(/^#{1,6}\s+(.*)$/);
        if(heading){
            container.append(el('h4',heading[1]));
            block=null;
        }else if(/^[-*]\s+/.test(line)){
            if(block?.tagName!=='UL'){block=el('ul');container.append(block);}
            block.append(el('li',line.slice(2)));
        }else if(line.startsWith('|')){
            if(block?.tagName!=='PRE'){block=el('pre');container.append(block);}
            block.append(line+'\n');
        }else{
            if(block?.tagName!=='P'){block=el('p');container.append(block);}
            block.append((block.textContent?' ':'')+line);
        }
    }
    if(code)container.append(el('pre',code.join('\n')));
    return container;
}

async function historyPage(app){
    const d=panel('История изменений и Дорожная карта');
    d.classList.add('pg70-history');
    const status=el('p','Загружаем историю…');
    status.role='status';
    d.append(status);
    let history;
    try{history=await import('../data/release_history.js');}
    catch{
        status.textContent='Не удалось открыть историю. Закройте окно и попробуйте ещё раз.';
        return;
    }
    if(!d.open)return;
    const {RELEASE_CATEGORIES:tags,RELEASE_HISTORY:releases}=history;
    const current=el('section',null,'pg70-release-current');
    current.append(el('h3',APP_CONFIG.version+' · Текущая версия'),
        el('p',releases.find(release=>release.version===APP_CONFIG.version)?.summary||'Обновления по версиям и рабочим разделам.'),
        el('p',VERSION_RULE), legalCard(),
        button('Открыть Базы и Формы →',()=>{d.close();app.openApp('winDb');app.accessLite?.show();}));
    const filters=el('nav',null,'pg70-history-filters');
    filters.setAttribute('aria-label','Категории релизов');
    const feed=el('div',null,'pg60-feed');
    const label=el('label','Поиск по истории релизов');
    const search=el('input');
    search.type='search';
    search.placeholder='Версия, сверка, ведомость, рабочая копия…';
    label.append(search);
    let selected=-1;
    const normalize=text=>text.toLocaleLowerCase('ru').replaceAll('ё','е');
    const items=releases.map(release=>{
        const {version,date,dateSource,category,title,summary,notes,destination,source}=release;
        const item=el('article');
        const dateLabels={version:'Дата версии',notes:'Дата в заметках',archive:'Дата файла в архиве'};
        const time=date?el('time',date.split('-').reverse().join('.')):null;
        if(time)time.dateTime=date;
        if(time)time.title=dateLabels[dateSource]||'';
        const meta=el('small');
        if(time)meta.append(time,' · ');
        meta.append(tags[category],dateSource==='archive'?' · дата файла':'');
        const details=el('details');
        details.append(el('summary','Полный список изменений'));
        details.addEventListener('toggle',()=>{
            if(!details.open||details.childElementCount>1)return;
            if(source)details.append(el('p',source,'pg70-notes-source'));
            details.append(formatReleaseNotes(notes));
        });
        item.append(el('strong',version),meta,el('h3',title),el('p',summary),details,
            button(destination.label+' →',()=>{
                d.close();
                app.openApp(destination.window);
                if(destination.tab)app.openSettingsTab(destination.tab);
            }));
        feed.append(item);
        return {item,version,category,text:normalize([version,date,tags[category],title,summary,notes].join(' '))};
    });
    function update(){
        const words=normalize(search.value.trim()).split(/\s+/).filter(Boolean);
        [...filters.children].forEach((b,k)=>b.setAttribute('aria-pressed',String(k===selected+1)));
        let visible=0;
        const exactVersion=words.length===1&&items.some(item=>item.version===words[0]);
        for(const {item,version,category,text} of items){
            item.hidden=(selected>=0&&category!==selected)||(exactVersion?version!==words[0]:!words.every(word=>text.includes(word)));
            if(!item.hidden)visible++;
        }
        status.textContent=visible?`Показано ${visible} из ${items.length}`:'Совпадений нет. Измените запрос или категорию.';
    }
    ['Все',...tags].forEach((tag,k)=>filters.append(button(tag,()=>{selected=k-1;update();})));
    search.addEventListener('input',update);
    status.remove();
    const plans=el('section');
    plans.append(el('h3','Дорожная карта'),
        el('p','Календарь сроков годности, контроль скачков закупочных цен и студия ценников А4'));
    d.append(current,label,filters,status,feed,plans);
    update();
    search.focus();
}

const appearance={
    pharmagate_theme:['pharma-light','anthropic-warm','office-classic','obsidian-dark','nebula','matrix'],
    pharmagate_accent:['blue','emerald','amber','violet','coral'],
    pg_ui_day:['pharma-light','anthropic-warm','office-classic'],
    pg_ui_night:['obsidian-dark','nebula','matrix'],
    pg_ui_density:['compact','normal','large'],pg_ui_radius:['4','10','16']
};
function safeAppearance(source){
    return Object.fromEntries(Object.entries(appearance).flatMap(([k,allowed])=>allowed.includes(source?.[k])?[[k,source[k]]]:[]));
}
async function report(app){
    if(!app.orderRecords?.length)throw Error('Сначала загрузите заказ');
    const r=await app._runReconciliation(false);
    if(!r?.discrepancies.length)throw Error('Расхождений нет');
    return r;
}
export function invoiceTables(app,details){
    if(!app.records.length||app.driver.id!=='nakl'||app.studio.editorDemo)throw Error('Откройте рабочую накладную');
    const first=app.records[0],m=app.metaHeader||{},issues=app._collectDocumentIssues();
    const key=[m.DATEDOC||first.DATEDOC,m.SENDER_NAME||m.SUPPLIER||first.SUPPLIER,m.NDOC||first.NDOC];
    const money=r=>PharmaMath.cleanDecimal(r.SUMSTR,PharmaMath.cleanDecimal(r.QNT)*PharmaMath.cleanDecimal(r.PRICE2));
    const total=PharmaMath.roundMoney(app.records.reduce((s,r)=>s+money(r),0));
    const status=issues.some(x=>x.severity==='CRITICAL')?'Ошибки':issues.length?'Есть замечания':'Проверено';
    const header=['Дата','Поставщик','Номер документа'];
    const tables=[{title:'Накладные_Аптека',header:[...header,'Позиций','Сумма с НДС','Статус ФЛК'],rows:[[...key,app.records.length,total,status]]}];
    if(details)tables.push({title:'Строки_Накладных',header:[...header,'Артикул','Штрихкод','Наименование','Серия','Количество','Цена с НДС','Сумма с НДС'],
        rows:app.records.map(r=>[...key,r.CODEPST,r.EAN13,r.NAME,r.SER??r.SERIA,r.QNT,r.PRICE2,money(r)])});
    return tables;
}
async function cloud(app,kind,details){
    const sc=app.scanner, client=sc.googleAgent;
    let id;
    try{id=googleSheetTarget($('pg34URL').value).id;}
    catch{throw Error('Выберите книгу в Настройках → Облако и ТСД → Мои таблицы или укажите ссылку в Сканкоде.');}
    if(sc.agentMode==='agent'&&sc.agentAction==='check'&&kind!=='restore')throw Error('Включён режим «Только проверка». Переключитесь в режим записи.');
    const backup={title:'Настройки_и_Привычки',header:['Сохранено','Параметры']};
    let tables;
    if(kind==='invoice')tables=invoiceTables(app,details);
    else if(kind==='report'){
        if(!app.scannerReconciliationRows&&app.studio.editorDemo)throw Error('Для выгрузки нужна рабочая поставка');
        const r=await report(app),num=app.orderRecords[0].NUMZ;
        tables=[{title:'Сверка_и_Отказы',header:['Заказ','Тип','Артикул','Наименование','Заказано','Поставлено','Разница','Описание','Цена заказа'],
            rows:[...r.discrepancies.map(x=>[num,x.badge,x.code,x.name,x.ordered,x.delivered,x.difference,x.message,x.orderPrice]),
                  ...r.otkazRecords.map(x=>[x.NUMZ||num,'Отказ',x.CODEPST,'','','',-x.QNT,x.DATEEXP,x.PRICE])]}];
    }else if(kind==='restore'){
        const data=JSON.parse(await client.studioSheets(id,[backup],true)||'null');
        if(googleSheetTarget($('pg34URL').value).id!==id)throw Error('Книга изменилась. Выберите копию заново.');
        if(data?.version!==1||!data.prefs||data.habits?.version!==1)throw Error('Нет подходящей копии');
        if(!confirm('Применить настройки и объединить привычки с текущими?'))return;
        const settings=safeAppearance(data.appearance);
        for(const [k,v] of Object.entries(settings)){
            if(k==='pharmagate_theme')app.crossPlatform.setTheme(v,false);
            else{
                const control=document.querySelector('[data-choice="'+k.replace(/^(pg_ui_|pharmagate_)/,'')+'"]');
                if(control){control.value=v;control.dispatchEvent(new Event('change'));}
            }
        }
        app.studio.applyImportedPreferences41({...data,comments:[]});
        app._showToast('Настройки применены, привычки объединены');
        return;
    }else{
        const data=exportPreferences(app.habits);
        delete data.comments;
        data.appearance=safeAppearance(localStorage);
        const json=JSON.stringify(data);
        if(json.length>49000)throw Error('Копия слишком велика для одной ячейки');
        tables=[{...backup,rows:[[new Date().toISOString(),json]]}];
    }
    const note=kind==='backup'?'Копия содержит привычки, включая имена врачей и препараты. ':'';
    if(!confirm(note+'Добавить записи в книгу docs.google.com/spreadsheets/d/'+id+'?\n'+tables.map(t=>t.title+' · '+t.rows.length).join('\n')))return;
    await client.studioSheets(id,tables);
    app._showToast('Сохранено в Google Таблицах');
}

async function batch(files,profile){
    const d=panel('Пакетная приёмка'),list=el('ol'),schema=getNaklSchema();
    const {CFB,utils}=window.XLSX, archive=CFB.utils.cfb_new();
    const download=button('Скачать все исправленные (ZIP)',()=>{
        const bytes=CFB.write(archive,{type:'array',fileType:'zip'});
        const a=el('a');a.download='Накладные.zip';
        a.href=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    });
    download.disabled=true;
    const status=el('p','Авто-ремонт копий · Результат в XLSX. Проверьте лист ФЛК перед приёмкой.');
    status.role='status';d.append(status,list,download);
    let count=0;
    for(const [i,file] of files.entries()){
        if(!d.open)return;
        const line=el('li',file.name+' · Проверяем…');
        list.append(line);
        try{
            if(!/\.(dbf|xml|xlsx)$/i.test(file.name))throw Error('Нужен DBF, XML или XLSX');
            EdgeCaseGuard.file(file);
            const {mappedRecords,metaHeader}=await UniversalImporter.importFile(file,file.name,schema);
            if(!mappedRecords.length||!mappedRecords.some(r=>r.NAME||r.CODEPST||r.EAN13))throw Error('Не найдены позиции накладной');
            const {repairedRecords:rows,fixedCount}=FLKEngine.autoRepairRecords(schema,mappedRecords,profile);
            const issues=[...FLKEngine.validateDocument(schema,rows,profile),...CommercialGuard.inspect(rows,FLKEngine.getActiveRules(),metaHeader)];
            const book=utils.book_new();
            utils.book_append_sheet(book,utils.json_to_sheet(rows),'Накладная');
            utils.book_append_sheet(book,utils.aoa_to_sheet([['Исходный файл',file.name],['Строка','Поле','Уровень','Что проверить'],...issues.map(x=>[x.rowIndex,x.field,x.severity,x.userText])]),'ФЛК');
            const data=window.XLSX.write(book,{type:'array',bookType:'xlsx'});
            const output='invoice-'+String(i+1).padStart(3,'0')+'.xlsx';
            CFB.utils.cfb_add(archive,output,new Uint8Array(data));
            count++;
            line.textContent=(issues.length?'⚠ ':'✓ ')+file.name+' → '+output+' · Исправлено '+fixedCount+' · Замечания '+issues.length;
        }catch(e){line.textContent='✕ '+file.name+' · '+e.message;}
        await new Promise(resolve=>setTimeout(resolve,0));
    }
    status.textContent='В ZIP войдут '+count+' из '+files.length+' файлов в XLSX. Проверьте лист ФЛК в каждой книге.';
    download.disabled=!count;
}

function installSteps(app,bar){
    const detail=el('div',null,'pg60-bar');
    detail.hidden=true;detail.role='status';
    bar.after(detail);
    const label='Разбор ошибок по шагам';
    const start=button(label,()=>walk(0));
    bar.append(start);
    function walk(index){
        app._revalidateDocument(true);
        const items=app.issues.filter(x=>x.rowIndex>0&&x.rowIndex<=app.records.length);
        detail.replaceChildren();detail.hidden=false;
        if(!items.length){detail.append(el('span',app.issues.length?'Проверьте шапку документа в журнале ФЛК':'Нет замечаний по строкам'),button('Закрыть',()=>detail.hidden=true));return;}
        index%=items.length;
        const issue=items[index];
        const focus=()=>app.mainGrid.teleportToIssue(issue);
        focus();
        detail.append(el('span',(index+1)+' из '+items.length+' · Строка '+issue.rowIndex+' · '+issue.field+' — '+issue.userText));
        if(FLKEngine.getSafeIssueRepair(issue,app.records,app.schema)){
            detail.append(button('Исправить',()=>{app._repairSingleIssue(issue);walk(index);}));
        }
        detail.append(button('Изменить вручную',async()=>{
            if(!app.issues.includes(issue))return walk(index);
            if(await focus())app.mainGrid.tabulator.getSelectedRows()[0]?.getCell(issue.field)?.edit?.();
        }),button('Далее →',()=>walk(index+1)),button('Закрыть',()=>detail.hidden=true));
    }
    const refresh=()=>{
        detail.hidden=true;
        const n=app.issues.filter(x=>x.rowIndex>0).length;
        start.textContent=label+(n?' ('+n+')':'');
    };
    return {refresh,reviewIssues:()=>walk(0)};
}

export function installRelease(app){
    document.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>historyPage(app));
    const cloudBar=el('div',null,'pg60-bar');cloudBar.dataset.uiMin='staff';
    cloudBar.append(el('span','Книга из Сканкода · Google Таблицы'),button('Подключение Google',()=>app.studio.openScannerSettings('agent')),
        button('☁ Сохранить привычки в Google',()=>cloud(app,'backup')),button('⬇ Восстановить из Google',()=>cloud(app,'restore')));
    const auth=el('p');auth.role='status';
    const updateAuth=()=>auth.textContent=$('pg37GoogleStatus').textContent;
    new MutationObserver(updateAuth).observe($('pg37GoogleStatus'),{childList:true,subtree:true,characterData:true});
    updateAuth();
    $('tabCloud40').querySelector('h2').after(cloudBar,auth);
    const editor=el('div',null,'pg60-bar'),rec=el('div',null,'pg60-bar');
    $('winEditor').querySelector('.pg50-steps').after(editor);
    $('winReconcile').querySelector('.pg50-steps').after(rec);
    const include=el('input'),label=el('label');include.type='checkbox';
    label.append(include,' Со строками');
    const exports=el('details',null,'pg40-disclosure pg81-cloud-actions');
    exports.dataset.uiMin='staff';
    exports.append(el('summary','УПД и Google'),button('Реквизиты УПД',async()=>{
        if(await app.editUpdHeader())app._showToast('Реквизиты УПД сохранены.');
    }),button('☁ Сохранить накладную в Google',()=>cloud(app,'invoice',include.checked)),label);
    editor.append(exports);
    const {refresh,reviewIssues}=installSteps(app,editor);refresh();
    rec.dataset.uiMin='staff';
    rec.append(button('☁ Выгрузить расхождения и отказы в Google',()=>cloud(app,'report')),button('Сформировать претензию поставщику',()=>{
        const r=report(app),doc=(app.scannerReconciliationRows||app.records)[0]||{};
        const text=['Поставщику '+(doc.SUPPLIER||app.metaHeader?.SENDER_NAME||'________'),
            'Претензия по заказу № '+(app.orderRecords[0].NUMZ||'____')+', накладной № '+(doc.NDOC||'____')+' от '+(doc.DATEDOC||'____'),
            'При приёмке обнаружены расхождения.',...r.discrepancies.map((x,i)=>(i+1)+'. '+x.name+' · '+x.badge+' · '+x.message),
            'Просим проверить поставку, согласовать устранение расхождений и направить исправленные документы.',
            'Приложение — акт ТОРГ-2.','Ответственный __________________'];
        const d=draft('Претензия поставщику',text.join('\n'));
        d.append(button('Подготовить акт ТОРГ-2',()=>{d.close();$('m7ReconcileTorg2').click();}));
    }));
    const daily=button('📊 Итог дня',()=>{
        const sc=app.scanner,agent=sc.agentVisit().agent.trim();
        sc.assertDraftSource42();
        const day=dailyVisits(sc.agentReady?sc.agentRegistry:[],sc.agentRows,agent);
        const sum=summarizeCloudRows42(day.rows);
        if(sum.invalidBonus)throw Error('Проверьте бонусы за день');
        draft('Итог моего дня',[agent+' · '+day.date,'Врачи / клиники — '+day.doctors,'Упаковки — '+sum.unique,
            'Сумма бонусов — '+sum.bonus.toLocaleString('ru-RU')+' ₽',sc.agentReady?'По снимку и местной ведомости':'Только местная ведомость'].join('\n'));
    });
    daily.dataset.uiMin='staff';
    $('pg34Visit').append(daily);
    return {refresh,reviewIssues,batch:files=>batch(files,app.activeProfileKey).catch(e=>alert(e.message))};
}
