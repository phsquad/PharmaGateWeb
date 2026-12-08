/** Native OS dialogs, no HTML interpolation of document data. */
const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);return n;};
export class StudioDialogs {
    constructor(dialog=document.getElementById('pgStudioDialog')){this.dialog=dialog;this.queue=Promise.resolve();}
    ask(options){const job=this.queue.then(()=>this.show(options));this.queue=job.catch(()=>null);return job;}
    show({title,message='',fields=[],rows=[],submit='Продолжить',danger=false}){
        const d=this.dialog,form=d.querySelector('form'),content=d.querySelector('[data-pg-dialog-content]'),heading=d.querySelector('h2'),ok=d.querySelector('[data-pg-dialog-submit]');
        heading.textContent=title;content.replaceChildren(el('p',message));ok.textContent=submit;ok.dataset.danger=String(danger);const controls=[];
        if(rows.length){const table=el('table'),head=el('thead'),hr=el('tr');['Наименование','Код','Кол-во'].forEach(x=>hr.append(el('th',x)));head.append(hr);table.append(head);const body=el('tbody');rows.slice(0,12).forEach(r=>{const tr=el('tr');[r.NAME||r.name||'—',r.EAN13||r.GTIN||r.CODEPST||'—',r.QNT??'—'].forEach(x=>tr.append(el('td',x)));body.append(tr);});table.append(body);content.append(table);if(rows.length>12)content.append(el('p',`Показано 12 из ${rows.length} строк`));}
        for(const f of fields){const label=el('label',f.label),control=el(f.options?'select':'input');control.name=f.name;control.required=f.required!==false;if(f.options){for(const o of f.options){const opt=el('option',o.label);opt.value=o.value;control.append(opt);}}else{control.type='text';control.maxLength=240;}control.value=f.value??'';label.append(control);content.append(label);controls.push(control);}
        return new Promise((resolve,reject)=>{let value=null;const close=()=>{form.onsubmit=null;d.removeEventListener('close',close);resolve(value);};form.onsubmit=e=>{e.preventDefault();value=Object.fromEntries(controls.map(c=>[c.name,c.value]));d.close();};d.addEventListener('close',close,{once:true});try{d.showModal();(controls[0]||(danger?d.querySelector('[data-pg-dialog-cancel]'):ok)).focus();}catch(e){d.removeEventListener('close',close);form.onsubmit=null;reject(e);}});
    }
    async confirm(message,title='Подтвердите действие'){return (await this.ask({title,message,danger:true}))!==null;}
}
export class SmartFileClassifierDialog {
    constructor(dialogs){this.dialogs=dialogs;}
    choose(file,info,folders){return this.dialogs.ask({title:'Маршрут файла',message:`${file.name} · ${(file.size/1024).toFixed(1)} КБ\n${info.reason}\n${info.count==null?'Количество строк не определено':info.count+' строк'}. Оригинал будет сохранён без изменения. Открытие в EDI заменяет текущий документ после его архивации.`,rows:info.sample||[],fields:[{name:'route',label:'Открыть в',value:info.route,options:info.routes},{name:'parent',label:'Папка оригинала',value:info.folder,options:folders}],submit:'Сохранить и открыть'});}
}
export class CrossModuleSyncDialog {
    constructor(dialogs){this.dialogs=dialogs;}
    async preview(rows,target,{message='Проверьте данные и количество. Перенос выполняется только после подтверждения.'}={}){return (await this.dialogs.ask({title:`Синхронизация → ${target}`,message:`${rows.length} строк. ${message}`,rows,submit:'Подтвердить перенос'}))!==null;}
}
