import { reportDialog } from './studio_workbench.js';
import { assertLiteSize, joinLiteTables, liteCell, liteColumn, LITE_TYPES, makeLiteTable } from '../domain/access_lite_table.js';
import { accessFileName } from '../services/access_transfer.js';
import { AccessLiteStore, readLiteErp, readLiteFile } from '../services/access_lite_storage.js';
import { googleSheetTarget } from '../services/scanner_catalog.js';

function element(tag,text,className){
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(className)node.className=className;
    return node;
}
function toolbar(...children){
    const node=element('div',null,'pg70-access-bar');
    node.append(...children);
    return node;
}
function labeled(text,control){
    const label=element('label',text);
    label.append(control);
    return label;
}
function list(options){
    const control=element('select');
    options.forEach(([value,label])=>control.add(new Option(label,value)));
    return control;
}
function button(text,action){
    const node=element('button',text);
    node.type='button';
    node.addEventListener('click',action);
    return node;
}
const count=value=>value.toLocaleString('ru-RU');

export class AccessLite {
    previewDocumentRow(record) {
        const fields = element('dl', null, 'pg90-record-card');
        for (const [field, value] of Object.entries(record)) {
            if (field.startsWith('_') || value == null || typeof value === 'object') continue;
            fields.append(element('dt', field), element('dd', String(value)));
        }
        return reportDialog('Карточка Access Lite', fields);
    }

    constructor(app,{store=new AccessLiteStore()}={}){
        this.app=app;
        this.store=store;
        this.tables=new Map();
        this.mode='grid';
        this.row=0;
        this.busy=false;
        this.dirty=false;
        const window=document.getElementById('winDb');
        this.legacy=window.querySelector('[data-access-legacy]');
        this.panel=element('section',null,'pg70-access-pane');
        this.panel.setAttribute('aria-label','Базы и Формы (Access Lite)');
        this.status=element('p',null,'pg70-access-status');
        this.status.role='status';
        this.body=element('div',null,'pg70-access-body');
        this.tableSelect=list([]);
        this.tableSelect.addEventListener('change',()=>{
            if(this.busy||!this.leaveDraft()){this.tableSelect.value=this.id??'';return;}
            this.activate(this.tableSelect.value);
        });
        this.file=element('input');
        this.file.type='file';
        this.file.accept='.mdb,.accdb,.dbf,.xlsx,.sqlite,.sqlite3,.db';
        this.file.multiple=true;
        this.file.hidden=true;
        this.file.addEventListener('change',()=>{
            const files=[...this.file.files];
            this.file.value='';
            if(files.length)this.run(()=>this.importFiles(files));
        });
        const actions=toolbar(
            this.action('Открыть файл',()=>this.file.click()),
            this.proAction('Новая таблица',()=>this.newTable()),
            this.proAction('Из Mini-ERP',()=>this.importErp()),
            this.staffAction('Из редактора',()=>this.importEditor()),
            this.staffAction('Скачать XLSX',()=>this.download()),
            this.action('Обновить список',()=>this.reload()),
            this.file
        );
        this.modeButtons=new Map([
            ['grid','Таблица'],['form','Карточка-форма'],['design','Поля и связи']
        ].map(([mode,label])=>[mode,button(label,()=>{
            if(this.busy||this.mode===mode||mode==='design'&&this.app.studio.role!=='pro'||!this.leaveDraft())return;
            this.mode=mode;
            this.render();
        })]));
        this.modeButtons.get('design').dataset.uiMin='pro';
        this.views=toolbar(...this.modeButtons.values());
        this.views.setAttribute('aria-label','Режим просмотра');
        this.source=element('p',null,'pg70-access-source');
        this.panel.append(actions,toolbar(labeled('Рабочая таблица',this.tableSelect),this.source),this.views,this.status,this.body);
        this.switcher=toolbar(button('Базы и Формы',()=>this.show()),button('SQLite Mini-ERP',()=>{
            if(!this.busy&&this.leaveDraft())this.showLegacy();
        }));
        this.switcher.classList.add('pg70-access-switch');
        this.switcher.dataset.uiMin='pro';
        this.switcher.setAttribute('aria-label','Раздел баз данных');
        this.legacy.before(this.switcher,this.panel);
        this.setLegacy(false);
        this.render();
    }

    applyRole(){
        if(this.app.studio.role==='pro')return;
        if(this.panel.hidden)this.show();
        if(this.mode==='design'){
            this.mode='grid';
            this.render();
            this.modeButtons.get('grid').focus();
        }
    }

    get current(){return this.tables.get(this.id);}
    action(text,fn){return button(text,()=>this.run(fn));}
    proAction(text,fn){const control=this.action(text,fn);control.dataset.uiMin='pro';return control;}
    staffAction(text,fn){const control=this.action(text,fn);control.dataset.uiMin='staff';return control;}
    message(text=''){this.status.textContent=text;}
    leaveDraft(){
        if(this.dirty&&!confirm('В форме есть несохранённые изменения. Закрыть их?'))return false;
        this.dirty=false;
        return true;
    }
    async run(fn){
        if(this.busy)return;
        this.busy=true;
        this.panel.setAttribute('aria-busy','true');
        try{await fn();}
        catch(error){this.message(error.message);}
        finally{this.busy=false;this.panel.removeAttribute('aria-busy');}
    }
    setLegacy(legacy){
        this.legacy.hidden=legacy===false;
        this.panel.hidden=legacy;
        this.switcher.children[0].setAttribute('aria-pressed',String(!legacy));
        this.switcher.children[1].setAttribute('aria-pressed',String(legacy));
    }
    show(){
        this.setLegacy(false);
        this.onOpen();
    }
    showLegacy(){
        if(this.app.studio.role!=='pro'){this.show();return;}
        this.setLegacy(true);
        this.app.erpGrid?.redraw?.();
        this.app._redrawWindowContents('winDb');
    }
    onOpen(){
        if(this.panel.hidden)return;
        if(!this.loaded&&!this.loading){
            this.loading=this.load().catch(error=>this.message(error.message)).finally(()=>{this.loading=null;});
        }else if(this.loaded)this.grid?.redraw?.();
    }
    async load(){
        const tables=await this.store.list();
        this.tables=new Map(tables.map(table=>[table.id,table]));
        this.loaded=true;
        this.activate(this.tables.has(this.id)?this.id:tables[0]?.id);
    }
    async reload(){
        if(!this.leaveDraft())return;
        if(this.loading)await this.loading;
        await this.load();
        this.message('Список обновлён.');
    }
    activate(id,row=0){
        this.id=id;
        this.row=row;
        this.dirty=false;
        this.render();
        this.message();
    }
    render(){
        this.grid?.destroy();
        this.grid=null;
        const current=this.current;
        this.tableSelect.replaceChildren(...[...this.tables.values()].map(table=>new Option(table.name+' · '+table.source,table.id)));
        if(current)this.tableSelect.value=current.id;
        this.tableSelect.disabled=!current;
        this.source.textContent=current?`${count(current.rows.length)} записей · ${count(current.columns.length)} полей · Локальная копия`:'';
        this.views.hidden=!current;
        for(const [mode,control] of this.modeButtons)control.setAttribute('aria-pressed',String(mode===this.mode));
        this.body.replaceChildren();
        if(!current){this.body.append(element('p','Откройте MDB, ACCDB, DBF, XLSX или SQLite, либо создайте новую таблицу.'));return;}
        if(this.mode==='form')this.renderForm(current);
        else if(this.mode==='design')this.renderDesign(current);
        else this.renderGrid(current);
    }

    async choose(names){
        if(!names.length)throw Error('Нет доступных таблиц.');
        if(names.length===1)return names;
        const result=await this.app.studio.dialogs.ask({
            title:'Выберите таблицы',message:'Каждая выбранная таблица будет сохранена как локальная рабочая копия.',
            fields:[{name:'table',label:'Таблица или лист',value:'0',options:[
                ...names.map((label,i)=>({label,value:String(i)})),{label:'Все таблицы и листы',value:'all'}
            ]}],submit:'Открыть'
        });
        if(!result)return [];
        return result.table==='all'?names:[names[Number(result.table)]];
    }
    async save(tables){
        if(!tables.length)return [];
        if(this.loading)await this.loading;
        const committed=await this.store.save(tables);
        committed.forEach(table=>this.tables.set(table.id,table));
        return committed;
    }
    async importFiles(files){
        if(!this.leaveDraft())return;
        const imported=[];
        const errors=[];
        for(const file of files){
            this.message('Открываем '+file.name+'…');
            try{
                const tables=await readLiteFile(file,{
                    choose:names=>this.choose(names),
                    accessWorker:(...args)=>this.app._runAccessWorker(...args)
                });
                imported.push(...await this.save(tables));
            }catch(error){errors.push(file.name+' — '+error.message);}
        }
        if(imported.length){this.mode='grid';this.activate(imported[0].id);}
        const result=imported.length?`Открыто таблиц: ${imported.length}.`:'Таблицы не выбраны.';
        this.message([result,...errors].join(' '));
    }
    async importAccessTable(source,table,records){
        if(this.busy||!this.leaveDraft())throw Error('Завершите текущую работу в Базах и Формах.');
        this.busy=true;
        try{
            const [saved]=await this.save([makeLiteTable({source,name:table.name,columns:table.columns,rows:records})]);
            this.mode='grid';
            this.activate(saved.id);
            this.show();
        }finally{this.busy=false;}
    }
    async importErp(){
        if(!this.leaveDraft())return;
        const tables=await this.save(await readLiteErp(names=>this.choose(names)));
        if(tables.length){this.mode='grid';this.activate(tables[0].id);this.message('Копия SQLite Mini-ERP сохранена.');}
    }
    async importEditor(){
        if(!this.leaveDraft())return;
        const {records,schema,activeFileName}=this.app;
        if(!records.length)throw Error('Откройте документ в редакторе.');
        const table=makeLiteTable({name:activeFileName,source:'Редактор EDI',columns:schema.fields,rows:records});
        await this.save([table]);
        this.mode='grid';
        this.activate(table.id);
    }
    async newTable(){
        if(!this.leaveDraft())return;
        const answer=await this.app.studio.dialogs.ask({
            title:'Новая таблица',fields:[{name:'name',label:'Имя таблицы'}],submit:'Создать'
        });
        if(!answer)return;
        if(!answer.name.trim())throw Error('Введите имя таблицы.');
        const table=makeLiteTable({name:answer.name,source:'Создано в Базах и Формах',columns:[{name:'Наименование'}],rows:[]});
        await this.save([table]);
        this.mode='design';
        this.activate(table.id);
    }

    renderGrid(table){
        const search=element('input');
        search.type='search';
        search.placeholder='Найти запись';
        const scope=list([['','Все поля'],...table.columns.map(({name},i)=>[String(i),name])]);
        const presence=list([['','Все записи'],['filled','Поле заполнено'],['empty','Поле пустое']]);
        const host=element('div',null,'pg70-access-grid');
        const open=element('button','Открыть выбранную карточку');
        open.type='button';
        open.disabled=true;
        this.body.append(toolbar(labeled('Поиск',search),labeled('Поле',scope),labeled('Быстрый фильтр',presence),open),host);
        const rowData=table.rows.map((row,index)=>Object.fromEntries([['_index',index],...row.map((v,i)=>['c'+i,v])]));
        const columns=table.columns.map((column,i)=>({
            title:column.name,field:'c'+i,minWidth:112,
            titleFormatter:()=>element('span',column.name),
            formatter:'plaintext',
            sorter:column.kind==='number'?'number':'string',
            ...(column.kind==='number'?{hozAlign:'right'}:{})
        }));
        const grid=new window.Tabulator(host,{
            data:rowData,columns,index:'_index',layout:'fitDataFill',height:'min(50vh, 500px)',
            pagination:true,paginationSize:50,placeholder:'Записи отсутствуют.'
        });
        this.grid=grid;
        let selected=null;
        let built=false;
        const filter=()=>{
            if(!built)return;
            selected=null;
            open.disabled=true;
            const query=search.value.trim().toLocaleLowerCase('ru');
            const fields=scope.value===''?columns.map(({field})=>field):['c'+scope.value];
            const kind=presence.value;
            if(query||kind)grid.setFilter(row=>{
                const values=fields.map(key=>String(row[key]??'').trim().toLocaleLowerCase('ru'));
                const filled=values.some(Boolean);
                if(kind==='filled'&&!filled||kind==='empty'&&filled)return false;
                return !query||values.some(value=>value.includes(query));
            });
            else grid.clearFilter();
        };
        grid.on('tableBuilt',()=>{built=true;filter();});
        search.addEventListener('input',filter);
        scope.addEventListener('change',filter);
        presence.addEventListener('change',filter);
        grid.on('rowClick',(_,row)=>{
            host.querySelector('.pg70-access-selected')?.classList.remove('pg70-access-selected');
            row.getElement().classList.add('pg70-access-selected');
            selected=row.getData()._index;
            open.disabled=false;
        });
        const openRow=index=>{
            if(this.busy)return;
            this.mode='form';
            this.activate(table.id,index);
        };
        grid.on('rowDblClick',(_,row)=>openRow(row.getData()._index));
        open.onclick=()=>{if(selected!==null)openRow(selected);};
    }

    renderForm(table){
        const {columns,rows}=table;
        const isNew=this.row>=rows.length;
        const values=isNew?columns.map(()=>null):rows[this.row];
        const move=index=>{
            if(this.busy||!this.leaveDraft())return;
            this.activate(table.id,index);
        };
        const position=element('span',isNew?'Новая запись':`Запись ${count(this.row+1)} из ${count(rows.length)}`);
        position.role='status';
        const first=button('◀ Первая',()=>move(0));
        const prev=button('Пред.',()=>move(Math.max(0,this.row-1)));
        const next=button('След.',()=>move(this.row+1));
        const last=button('Последняя ▶',()=>move(rows.length-1));
        first.disabled=prev.disabled=!rows.length||this.row===0;
        next.disabled=last.disabled=isNew||this.row===rows.length-1;
        const add=button('+ Новая запись',()=>move(rows.length));
        add.disabled=isNew;
        const duplicate=this.action('Дублировать',async()=>{
            if(!this.leaveDraft())return;
            assertLiteSize(rows.length+1,columns.length);
            await this.save([{...table,rows:[...rows,values.slice()]}]);
            this.activate(table.id,rows.length);
            this.message('Копия записи сохранена.');
        });
        const remove=this.action('Удалить',async()=>{
            if(!await this.app.studio.dialogs.confirm(`Удалить запись ${this.row+1} из таблицы «${table.name}»?`,'Удаление записи'))return;
            const updated=rows.filter((_,index)=>index!==this.row);
            await this.save([{...table,rows:updated}]);
            this.activate(table.id,Math.max(0,Math.min(this.row,updated.length-1)));
            this.message('Запись удалена.');
        });
        duplicate.disabled=remove.disabled=isNew;
        const form=element('form',null,'pg70-record-form');
        const fields=element('div',null,'pg70-form-fields');
        const controls=columns.map(({name,kind,options},index)=>{
            const display=String(values[index]??'');
            const control=kind==='choice'?list([['','Пусто'],...options.map(option=>[option,option])]):element('input');
            if(kind==='date')control.type='date';
            if(kind==='number')control.inputMode='decimal';
            if(kind==='barcode')control.inputMode='numeric';
            control.value=display;
            fields.append(labeled(name,control));
            return control;
        });
        const submit=element('button',isNew?'Сохранить новую запись':'Сохранить запись');
        submit.type='submit';
        form.append(fields,toolbar(submit,duplicate,remove));
        form.addEventListener('input',()=>{this.dirty=true;});
        form.addEventListener('submit',event=>{
            event.preventDefault();
            this.run(async()=>{
                assertLiteSize(rows.length+Number(isNew),columns.length);
                const updated=rows.slice();
                updated[this.row]=controls.map((control,i)=>control.value===String(values[i]??'')
                    ? values[i] : liteCell(control.value,columns[i]));
                await this.save([{...table,rows:updated}]);
                this.activate(table.id,this.row);
                this.message('Запись сохранена.');
            });
        });
        this.body.append(toolbar(first,prev,position,next,last,add),form);
    }

    renderDesign(table){
        const fieldList=list([['new','Новое поле'],...table.columns.map(({name},i)=>[String(i),name])]);
        const columnName=element('input');columnName.maxLength=120;
        const type=list(Object.entries(LITE_TYPES));
        const choices=element('textarea');choices.rows=3;
        const choicesLabel=labeled('Варианты, по одному на строку',choices);
        const changeField=()=>{
            const column=table.columns[Number(fieldList.value)];
            columnName.value=column?.name??'';
            type.value=column?.kind??'text';
            choices.value=column?.options?.join('\n')??'';
            choicesLabel.hidden=type.value!=='choice';
        };
        fieldList.addEventListener('change',changeField);
        type.addEventListener('change',()=>{choicesLabel.hidden=type.value!=='choice';});
        changeField();
        const fields=element('section');
        fields.append(element('h3','Поля таблицы'),labeled('Поле',fieldList),labeled('Название',columnName),
            labeled('Тип',type),choicesLabel,this.action('Сохранить поле',async()=>{
                const index=fieldList.value==='new'?null:Number(fieldList.value);
                const updated=liteColumn(table,index,{name:columnName.value,kind:type.value,options:choices.value.split(/\r?\n/)});
                await this.save([updated]);
                this.activate(table.id);
                this.message('Схема сохранена.');
            }));
        const join=element('section');
        join.append(element('h3','Объединить таблицы'));
        const others=[...this.tables.values()].filter(item=>item.id!==table.id);
        if(others.length)this.renderJoin(join,table,others);
        else join.append(element('p','Откройте вторую таблицу, чтобы выбрать ключ связи.'));
        const cloud=this.action('☁ Синхронизировать таблицу с Google',()=>this.sendToGoogle(table));
        const login=button('Подключение Google',()=>this.app.studio.openScannerSettings('agent'));
        const design=element('div',null,'pg70-access-design');
        design.append(fields,join);
        this.body.append(design,toolbar(login,cloud));
    }

    renderJoin(section,left,others){
        const rightSelect=list(others.map(table=>[table.id,table.name+' · '+table.source]));
        const leftKey=list(left.columns.map(({name},i)=>[String(i),name]));
        const rightKey=list([]);
        const mode=list([['left','Все записи слева'],['inner','Только совпадения']]);
        const sum=list([]);
        const selected=()=>others.find(table=>table.id===rightSelect.value);
        const refresh=()=>{
            const right=selected();
            rightKey.replaceChildren(...right.columns.map(({name},i)=>new Option(name,String(i))));
            const same=right.columns.findIndex(({name})=>name===left.columns[Number(leftKey.value)].name);
            if(same>=0)rightKey.value=String(same);
            sum.replaceChildren(new Option('Без суммирования',''),
                ...[...left.columns,...right.columns].flatMap(({name,kind},i)=>kind==='number'
                    ? [new Option((i<left.columns.length?'Слева · ':'Справа · ')+name,String(i))]:[]));
        };
        refresh();
        rightSelect.addEventListener('change',refresh);
        leftKey.addEventListener('change',()=>{
            const match=selected().columns.findIndex(({name})=>name===left.columns[Number(leftKey.value)].name);
            if(match>=0)rightKey.value=String(match);
        });
        section.append(labeled('Правая таблица',rightSelect),labeled('Ключ слева',leftKey),labeled('Ключ справа',rightKey),
            labeled('Какие записи включать',mode),labeled('Поле для суммы',sum),
            element('p','Пустые ключи пропускаются. Повторяющийся ключ создаёт строку для каждой совпавшей пары.'),
            this.action('Создать результат',async()=>{
                const {table,matched,amount}=joinLiteTables(left,selected(),{
                    leftKey:Number(leftKey.value),rightKey:Number(rightKey.value),mode:mode.value,
                    sumIndex:sum.value===''?null:Number(sum.value)
                });
                await this.save([table]);
                this.mode='grid';
                this.activate(table.id);
                this.message(`Записей в результате: ${count(table.rows.length)}. Совпало слева: ${count(matched)} из ${count(left.rows.length)}.`
                    +(amount===null?'':` Сумма: ${amount.toLocaleString('ru-RU',{maximumFractionDigits:8})}.`));
            }));
    }
    download(){
        const table=this.current;
        if(!table)throw Error('Откройте таблицу.');
        const {utils,writeFile}=window.XLSX;
        const book=utils.book_new();
        utils.book_append_sheet(book,utils.aoa_to_sheet([table.columns.map(({name})=>name),...table.rows]),'Таблица');
        writeFile(book,accessFileName(table.name)+'.xlsx');
        this.message('XLSX подготовлен.');
    }
    async sendToGoogle(table){
        const scanner=this.app.scanner;
        if(scanner.agentMode==='agent'&&scanner.agentAction==='check')throw Error('Для записи в Google отключите режим «Только проверка» в Сканкоде.');
        const answer=await this.app.studio.dialogs.ask({
            title:'Экспорт таблицы в Google',
            message:`Книга получит ${count(table.rows.length)} записей. Существующие строки сохранятся. Повторная отправка добавит строки заново.`,
            fields:[
                {name:'url',label:'Ссылка на Google Таблицу',value:document.getElementById('pg34URL')?.value??''},
                {name:'title',label:'Имя листа',value:'Базы_и_формы'}
            ],submit:'Добавить записи'
        });
        if(!answer)return;
        const {id}=googleSheetTarget(answer.url);
        const title=answer.title.trim();
        const header=table.columns.map(({name})=>name);
        const rows=table.rows;
        if(new Blob([JSON.stringify([header,...rows])]).size>1400000||rows.length*header.length>50000)
            throw Error('Таблица слишком велика для одной отправки. Скачайте XLSX и импортируйте его в Google Таблицы.');
        await scanner.googleAgent.studioSheets(id,[{title,header,rows}]);
        this.message(`В Google Таблицы отправлено записей: ${count(rows.length)}.`);
    }
}
