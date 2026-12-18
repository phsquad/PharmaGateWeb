/** Module 7: read-only financial analytics and offline printable drafts. */
import { PharmaMath } from '../engine/pharma_math.js';

// A blank, invalid or absent number is not zero. Do not silently coerce arbitrary text.
export function amount(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    const s = v.trim().replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
    const n = Number(s); return Number.isFinite(n) ? n : null;
}
const nonnegative = v => { const n=amount(v); return n!==null&&n>=0 ? n:null; };
const positive = v => { const n=nonnegative(v); return n>0?n:null; };
const cents = v => { const n=Math.round(PharmaMath.roundMoney(v)*100); return Number.isSafeInteger(n)?n:null; };
const fmt = new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const money = v => v==null?'—':fmt.format(v);
const number = v => v==null?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:6}).format(v);
const yes = v => v===true||v===1||v==='1'||String(v??'').trim().toLowerCase()==='да';
const no = v => v===false||v===0||v==='0'||String(v??'').trim().toLowerCase()==='нет';
const mark = r => r.SGTIN||r.KIZ||yes(r.MARK)?true:no(r.MARK)?false:null;
export function lineFinance(r) {
    const q=nonnegative(r.QNT), rate=nonnegative(r.NDS), unitGross=nonnegative(r.PRICE2), unitNet=nonnegative(r.PRICE2N);
    const validRate=rate!==null&&rate<=100?rate:null;
    const declaredGross=nonnegative(r.SUMSTR), declaredVat=nonnegative(r.SUMSNDS);
    // Use amounts as booked if supplied, and flag disagreement with the unit-price calculation.
    const computed=q!==null&&unitGross!==null?cents(q*unitGross):null;
    const gross=declaredGross!==null?cents(declaredGross):computed!==null?computed:q!==null&&unitNet!==null&&validRate!==null?cents(q*unitNet*(1+validRate/100)):null;
    const derivedNet=gross!==null&&validRate!==null?Math.round(gross/(1+validRate/100)):null;
    const vat=declaredVat!==null?cents(declaredVat):derivedNet!==null?gross-derivedNet:null;
    const net=gross!==null&&vat!==null&&vat<=gross?gross-vat:null;
    const mismatch=(computed!==null&&gross!==null&&Math.abs(computed-gross)>1)||(validRate!==null&&derivedNet!==null&&net!==null&&Math.abs(derivedNet-net)>1);
    return {q,rate:validRate,gross,net,vat:net===null?null:vat,mismatch,marked:mark(r)};
}
export function summarizeFinance(rows=[]) {
    const groups=new Map([0,10,20,22].map(rate=>[rate,{rate,rows:0,net:0,vat:0,gross:0,missing:0}]));
    let packages=0,marked=0,unknownMark=0,missingQty=0,missingMoney=0,mismatches=0,demo=0;
    const total={net:0,vat:0,gross:0};
    for(const r of rows){const l=lineFinance(r);if(r.demo||String(r.SCAN_SOURCE??'').startsWith('ДЕМО'))demo++;
        if(l.q===null)missingQty++;else {packages+=l.q;if(l.marked===true)marked+=l.q;else if(l.marked===null)unknownMark+=l.q;}
        if(l.mismatch)mismatches++;
        if(!groups.has(l.rate))groups.set(l.rate,{rate:l.rate,rows:0,net:0,vat:0,gross:0,missing:0});
        const g=groups.get(l.rate);g.rows++;
        if(l.gross===null||l.net===null||l.vat===null||l.rate===null){g.missing++;missingMoney++;continue;}
        for(const k of ['net','vat','gross']){g[k]+=l[k];total[k]+=l[k];}
    }
    const toRub=g=>({...g,net:g.net/100,vat:g.vat/100,gross:g.gross/100});
    return {rows:rows.length,groups:[...groups.values()].sort((a,b)=>(a.rate??Infinity)-(b.rate??Infinity)).map(toRub),total:toRub(total),packages,marked,unknownMark,missingQty,missingMoney,mismatches,demo,markedShare:packages?marked/packages*100:null};
}
// Do not use invoiceRows(): its calculation may overwrite documented amounts, and
// an EAN scan alone does not establish that the package is unmarked.
export function scannerFinanceRows(lines=[]){return lines.map(({product:p={},scan={},quantity,source})=>({...p,QNT:quantity,MARK:scan.sgtin?1:p.MARK,SGTIN:scan.sgtin||'',SER:scan.batch||p.SER,EAN13:scan.ean||p.EAN13,GTIN:scan.gtin||p.GTIN,SCAN_SOURCE:source,SUMSTR:null,SUMSNDS:null}));}
const e=v=>String(v==null||v===''?'—':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const table=(heads,rows)=>`<table><thead><tr>${heads.map(h=>`<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${e(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const isDemo=r=>r.demo||String(r.SCAN_SOURCE??'').startsWith('ДЕМО');
const dateText=()=>new Date().toLocaleDateString('ru-RU');
const header=m=>`<dl class="m7-print-meta"><dt>Документ / номер</dt><dd>${e(m.number||'________________')}</dd><dt>Дата документа</dt><dd>${e(m.date||'________________')}</dd><dt>Поставщик / грузоотправитель</dt><dd>${e(m.supplier||'________________')}</dd><dt>Получатель / аптека</dt><dd>${e(m.buyer||'________________')}</dd><dt>Основание / регион</dt><dd>${e(m.basis||'________________')}</dd></dl>`;
const signs=`<section class="m7-signs"><p>Поставщик: __________________ / __________________</p><p>Аптека: __________________ / __________________</p><p>Дата подписания: __________________</p></section>`;
const title=(t,sub)=>`<h1>${e(t)}</h1><p class="m7-print-note">${e(sub)}</p>`;
export function retailPrice(r, options={}){
    const direct=nonnegative(r.RETAIL_PRICE); if(direct!==null){const v=nonnegative(options.retailVat),rate=v!==null&&v<=100?v:null;return {gross:direct,net:rate===null?null:PharmaMath.roundMoney(direct/(1+rate/100)),rate,source:'Заданная розничная цена'};}
    const markup=nonnegative(options.markup),rate=nonnegative(options.retailVat);
    if(markup===null||markup>1000||rate===null||rate>100)return {gross:null,net:null,rate:null,source:'Не задана'};
    const p=nonnegative(r.PRICE2N)??(nonnegative(r.PRICE2)!==null&&nonnegative(r.NDS)!==null&&nonnegative(r.NDS)<=100?PharmaMath.roundMoney(nonnegative(r.PRICE2)/(1+nonnegative(r.NDS)/100)):null);
    const base=options.jnvlp?positive(r.PRICE1):p;
    if(p===null||base===null)return {gross:null,net:null,rate:null,source:'Нет исходной цены'};
    const net=PharmaMath.roundMoney(p+PharmaMath.roundMoney(base*markup/100));
    return {gross:PharmaMath.roundMoney(net*(1+rate/100)),net,rate,source:'Расчёт по введённой надбавке; не нормативный предел'};
}
export function protocolRows(rows){return rows.filter(r=>!no(r.JNVLP)&&(yes(r.JNVLP)||positive(r.REGPRC)!==null));}
export function renderProtocol(rows,meta={},options={}){
    const items=protocolRows(rows);if(!items.length)throw Error('Нет позиций с признаком ЖНВЛП или реестровой ценой.');
    const body=items.map((r,i)=>{const producer=positive(r.PRICE1), wholesale=nonnegative(r.PRICE2),rate=nonnegative(r.NDS),net=nonnegative(r.PRICE2N)??(wholesale!==null&&rate!==null&&rate<=100?PharmaMath.roundMoney(wholesale/(1+rate/100)):null);const retail=retailPrice(r,{...options,jnvlp:true});return [i+1,r.INN,r.NAME,r.EAN13||r.GTIN,r.SER,r.FIRM,yes(r.JNVLP)?'По данным документа':'Требует подтверждения',money(positive(r.REGPRC)),money(producer),money(net),money(wholesale),rate===null?'—':number(rate)+'%',producer!==null&&net!==null?money(net-producer):'—',money(retail.net),retail.rate===null?'—':number(retail.rate)+'%',money(retail.gross)];});
    return title('Протокол согласования цен ЖНВЛП','РАБОЧИЙ ПРОЕКТ · Не заменяет установленную форму приложения к ПП РФ №462 от 08.04.2025. Проверить статус, регистрацию цены, региональные пределы и ставки до подписания.')+header(meta)+`<p>Позиций: ${items.length}. Розничная надбавка: ${e(amount(options.markup)??'не задана')}% к фактической цене производителя без НДС; НДС розницы: ${e(amount(options.retailVat)??'не задан')}%. Не является расчётом нормативного максимума. Пропуски обозначены «—».</p>`+table(['№','МНН','Наименование','EAN / GTIN','Серия','Производитель','ЖНВЛП','Реестровая цена','Цена производителя без НДС','Оптовая без НДС','Оптовая с НДС','НДС опт.','Суммарная надбавка, ₽','Розница без НДС','НДС розн.','Розница с НДС'],body)+signs;
}
export function discrepancyRows(report){return (report?.discrepancies||[]).filter(d=>['MISSING_ITEM','UNDER_DELIVERY','OVER_DELIVERY','UNORDERED_ITEM','PRICE_MISMATCH'].includes(d.type));}
export function renderTorg2(report,meta={}){const rows=discrepancyRows(report);if(!rows.length)throw Error('Расхождений нет. Акт не сформирован.');return title('Акт расхождений ТОРГ-2','РАБОЧИЙ ПРОЕКТ · По результатам сверки заказ / поставка. Не заменяет утверждённую организацией форму первичного документа.')+header(meta)+(meta.sources?`<p>Заказ: ${e(meta.sources.order)} · Поставка: ${e(meta.sources.delivery)}</p>`:'')+`<p>Количество событий расхождений: ${rows.length}. Одна позиция может иметь несколько событий; количества по событиям не суммируются.</p>`+table(['№','Вид','Артикул','Наименование','Заказано','Поставлено','Разница, шт.','Цена заказа','Цена фактическая','Описание'],rows.map((d,i)=>[i+1,d.badge,d.code,d.name,number(d.ordered),number(d.delivered),d.type==='PRICE_MISMATCH'?'—':number(d.difference),money(d.orderPrice),money(d.actualPrice),d.message]))+`<p>Обстоятельства приёмки, состояние тары, заключение комиссии: ______________________________________________</p><p>Председатель комиссии: __________________ / __________________</p><p>Члены комиссии: __________________ / __________________</p>`+signs;}
export function renderLabels(rows,meta={},options={}){if(!rows.length)throw Error('Нет строк для ценников.');return title('Аптечные ценники','Проект ценников · Проверьте розничные цены перед размещением.')+`<section class="m7-label-grid">${rows.map(r=>{const p=retailPrice(r,{...options,jnvlp:protocolRows([r]).length>0});return `<article class="m7-label"><h2>${e(r.NAME||'Неизвестный товар')}</h2><p>Производитель: ${e(r.FIRM)}</p><p>Страна: ${e(r.CNTR)}</p><strong class="m7-label-price">${p.gross===null?'Цена не задана':e(money(p.gross))+' ₽'}</strong><p>${e(meta.date||dateText())} · ${e(p.source)}</p></article>`;}).join('')}</section>`;}
export function buildPrintDocument(kind,data,meta={},options={}){
    const rows=Array.isArray(data)?data:[];if(rows.some(isDemo))throw Error('Учебные строки нельзя печатать как рабочий документ.');
    const body=kind==='protocol'?renderProtocol(rows,meta,options):kind==='torg2'?renderTorg2(data,meta):kind==='labels'?renderLabels(rows,meta,options):null;
    if(body===null)throw Error('Неизвестный тип печатной формы');
    // CSS lives in the existing stylesheet, used by the same-origin sandboxed preview.
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PharmaGate — печать</title><link rel="stylesheet" href="./css/webos_theme.css"></head><body class="m7-print ${kind==='labels'?'m7-print-labels':'m7-print-wide'}">${body}</body></html>`;
}
export function renderFinance(root,rows){if(!root)return;const s=summarizeFinance(rows);root.innerHTML=`<h3>НДС и приёмка</h3>${table(['НДС','Без НДС','НДС, ₽','С НДС'],s.groups.map(g=>[g.rate===null?'Не указан':g.rate+'%',money(g.rows&&g.missing===g.rows?null:g.net),money(g.rows&&g.missing===g.rows?null:g.vat),money(g.rows&&g.missing===g.rows?null:g.gross)]))}<p><b>Итого по строкам с полными данными:</b> ${e(money(s.total.net))} / ${e(money(s.total.gross))} ₽</p><p>Упаковок: ${e(number(s.packages))} · маркировано: ${s.markedShare===null?'—':e(number(s.markedShare))+'%'} (${e(number(s.marked))} шт.) · статус неизвестен: ${e(number(s.unknownMark))} шт.</p><p class="m7-note">${s.missingMoney?`Без полной финансовой информации: ${s.missingMoney} строк. `:''}${s.missingQty?`Без количества: ${s.missingQty} строк. `:''}${s.mismatches?`Расхождения сумм: ${s.mismatches} строк. `:''}${s.demo?`Учебные строки: ${s.demo}. `:''}Ставки из документа; 20% — историческая ставка, общая ставка с 01.01.2026 — 22%. Доля маркировки — от известного количества, не подтверждение МДЛП.</p>`;}
export function bindPrintForms(app){
    const $=id=>document.getElementById(id),dialog=$('m7PrintDialog'),frame=$('m7PrintFrame');let current=null,revision=0;
    const editorRows=()=>{const grid=app.mainGrid;const selected=grid?.tabulator?.getSelectedRows?.().map(r=>app.records[grid._getRowIndex(r)]).filter(Boolean)||[];return selected.length?selected:app.records;};
    const scannerRows=()=>{const lines=app.scanner?.lines||[],selected=lines.filter(l=>l.printSelected);return scannerFinanceRows(selected.length?selected:lines);};
    const fail=err=>{ $('m7PrintStatus').textContent=err.message; $('m7DoPrint').disabled=true; frame.srcdoc=''; };
    const sources=dialog.querySelector('.pg-print-sources');
    const stale=()=>{if(!current||!app.studioBus)return false;const s=app.studioBus.getState();return s[current.source].revision!==current.sourceRevision||(current.kind==='torg2'&&(s.reconcile.revision!==current.reconcileRevision||app.orderRecords!==current.orderRecords||current.source!==(app.scannerReconciliationRows?'scanner':'editor')));};
    const generate=()=>{try{if(stale())throw Error('Документ изменился. Откройте печатную форму заново.');const meta={number:$('m7DocNumber').value,date:$('m7DocDate').value,supplier:$('m7Supplier').value,buyer:$('m7Buyer').value,basis:$('m7Basis').value,sources:current.sources};const options={markup:$('m7Markup').value,retailVat:$('m7RetailVat').value};$('m7DoPrint').disabled=true;const data=Array.isArray(current.data)?current.data.map((r,i)=>{const price=nonnegative($('m7PriceRows').querySelector(`[data-price-index="${i}"]`)?.value);return price===null?r:{...r,RETAIL_PRICE:price};}):current.data;const html=buildPrintDocument(current.kind,data,meta,options).replace('<body class=',`<body data-m7-revision="${++revision}" class=`);frame.srcdoc=html;if(app.studio)app.studio.archivePrint(`${current.kind}_${current.id.slice(0,8)}.html`,html,current.id,current.source,current.sourceRevision,current.kind,current.reconcileRevision);$('m7PrintStatus').textContent='Загрузка предпросмотра…';}catch(err){fail(err);}};
    const choices=document.createElement('nav');
    choices.className='print51';choices.setAttribute('aria-label','Печатные формы А4');
    $('m7PrintForm').before(choices);
    let source51='editor';
    for(const [kind,title] of [['protocol','Протокол ЖНВЛП'],['torg2','Акт ТОРГ-2'],['labels','Товарные ценники']]){
        const card=document.createElement('button');
        card.type='button';card.dataset.form=kind;card.textContent=title;
        card.onclick=()=>open(kind,kind==='torg2'?'reconcile':source51);
        choices.append(card);
    }
    const open=async(kind,origin)=>{try{if(origin==='editor'&&app.studio?.editorDemo)throw Error('Учебный документ не предназначен для рабочих печатных форм.');if(origin==='editor'&&app.driver?.id!=='nakl')throw Error('Откройте накладную NAKL. Прайс и отказ не являются приходной накладной.');let data;if(kind==='torg2'){if(!app.orderRecords?.length)throw Error('Загрузите заказ.');data=await app._runReconciliation(false);if(!discrepancyRows(data).length)throw Error('Нет расхождений.');}else {data=origin==='editor'?editorRows():scannerRows();if(!data.length)throw Error('Нет строк.');if(data.some(isDemo))throw Error('Удалите учебные строки перед печатью.');if(kind==='protocol'&&!protocolRows(data).length)throw Error('Нет позиций ЖНВЛП с исходными данными.');data=data.map(r=>({...r}));}const source=origin==='scanner'?'scanner':origin==='reconcile'&&app.scannerReconciliationRows?'scanner':'editor';const pair=kind==='torg2'?app.studio?.reconciliationSources():null;sources.hidden=!pair;sources.textContent=pair?`Заказ: ${pair.order} · Поставка: ${pair.delivery}`:'';current={kind,data,source,sources:pair,orderRecords:app.orderRecords,sourceRevision:app.studioBus?.getState()[source].revision,reconcileRevision:app.studioBus?.getState().reconcile.revision,id:globalThis.crypto?.randomUUID?.()||String(Date.now())};$('m7ManualPrices').hidden=kind==='torg2';$('m7PriceRows').replaceChildren();if(Array.isArray(data))data.forEach((r,i)=>{const label=document.createElement('label'),input=document.createElement('input');label.textContent=r.NAME||`Строка ${i+1}`;input.type='number';input.min='0';input.step='0.01';input.dataset.priceIndex=String(i);input.placeholder='Не задана';input.value=nonnegative(r.RETAIL_PRICE)??'';label.append(input);$('m7PriceRows').append(label);});const m=app.metaHeader||{}, first=Array.isArray(data)?data[0]||{}:{};$('m7DocNumber').value=origin==='editor'?(m.NDOC||first.NDOC||''):'';$('m7DocDate').value=origin==='editor'?(m.DATEDOC||first.DATEDOC||''):dateText();$('m7Supplier').value=first.SUPPLIER||'';$('m7Buyer').value='';$('m7Basis').value=kind==='torg2'?'Заказ '+(app.orderRecords[0]?.NUMZ||''):'';$('m7Markup').value='';$('m7RetailVat').value='';$('m7PriceOptions').hidden=kind==='torg2';$('m7PrintTitle').textContent=kind==='protocol'?'Протокол ЖНВЛП':kind==='torg2'?'Акт ТОРГ-2':'Ценники';if(origin!=='reconcile')source51=origin;
        choices.hidden=origin==='reconcile';
        for(const card of choices.children){
            card.hidden=card.dataset.form==='torg2';
            card.setAttribute('aria-pressed',String(card.dataset.form===kind));
        }
        dialog.classList.remove('choose51');
        if(!dialog.open)dialog.showModal();
        generate();}catch(err){if(dialog.open){fail(err);current=null;revision++;dialog.classList.add('choose51');}else app._showToast?.('Печать: '+err.message);}};
    for(const [id,kind,origin] of [['m7EditorProtocol','protocol','editor'],['m7EditorLabels','labels','editor'],['m7ScannerProtocol','protocol','scanner'],['m7ScannerLabels','labels','scanner'],['m7ReconcileTorg2','torg2','reconcile']])$(id)?.addEventListener('click',()=>open(kind,origin));
    $('m7PrintForm').addEventListener('submit',ev=>{ev.preventDefault();generate();});
    app.studioBus?.subscribe(()=>{if(dialog.open&&stale())fail(Error('Данные изменились. Откройте печатную форму заново.'));},{immediate:false});
    frame.addEventListener('load',()=>{if(current&&!stale()&&frame.contentDocument?.body?.dataset.m7Revision===String(revision)){$('m7DoPrint').disabled=false;const count=Array.isArray(current.data)?current.data.length:discrepancyRows(current.data).length;$('m7PrintStatus').textContent=`Предпросмотр готов · строк: ${count}. Проверьте реквизиты и цены.`;}});
    $('m7PrintForm').addEventListener('input',()=>{$('m7DoPrint').disabled=true;revision++;$('m7PrintStatus').textContent='Обновите предпросмотр после изменения реквизитов.';});
    // Print synchronously from a user click; do not print a stale frame.
    $('m7DoPrint').addEventListener('click',()=>{if($('m7DoPrint').disabled)return;try{if(stale())throw Error('Документ изменился. Откройте печатную форму заново.');frame.contentWindow.focus();frame.contentWindow.print();}catch(err){fail(err);}});
    $('m7PrintClose').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{if(!dialog.open){current=null;sources.hidden=true;revision++;$('m7DoPrint').disabled=true;frame.srcdoc='';}});
}
