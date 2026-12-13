import { AGENT_COLUMNS, agentNumbers } from '../domain/scanner_engine.js';
import { decimal } from '../engine/edge_case_guard.js';
import { PharmaMath } from '../engine/pharma_math.js';
import { actionButton, reportDialog, showQuickReport, showShortcuts } from './studio_workbench.js';

const byId=id=>document.getElementById(id);
const unsafeFill=/^(?:CODEPST|EAN13|GTIN|KIZ|CIS|SGTIN|RAW_CIS_ARRAY|SCANCODE|MARK)$/i;
const significant=['SER','FIRM'];

export function nearbyNumbers(number,before,after) {
    if(!/^\d{1,32}$/.test(number))return [];
    const base=BigInt(number);
    const result=[];
    for(let i=-before;i<=after;i++){
        const n=base+BigInt(i);
        if(n<0n)continue;
        result.push(String(n).padStart(number.length,'0'));
    }
    return result;
}

export class ContextMenuEngine {
    constructor(app) { this.app=app;this.filters=new WeakMap(); }

    init() {
        this.menuEl=byId('desktopContextMenu')||document.createElement('div');
        this.menuEl.id='desktopContextMenu';
        this.menuEl.setAttribute('role','menu');
        document.body.append(this.menuEl);
        this.hide();
        document.addEventListener('contextmenu',event=>this.handle(event));
        document.addEventListener('pointerdown',event=>{if(!this.menuEl.contains(event.target))this.hide();});
        window.addEventListener('resize',()=>this.hide());
        this.menuEl.addEventListener('keydown',event=>{
            if(event.key==='Escape'){event.preventDefault();this.hide(true);return;}
            if(event.key==='Tab'){this.hide();return;}
            if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
            event.preventDefault();
            const buttons=[...this.menuEl.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
            buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:
                (i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
        });
    }

    handle(event) {
        const target=event.target;
        if(target.closest('input,textarea,select,[contenteditable=true],dialog[open]'))return;
        const row=target.closest('.tabulator-row');
        let items;
        if(row&&target.closest('#tabulatorGridContainer,#reconcilerGridContainer')){
            const grid=target.closest('#reconcilerGridContainer')?this.app.reconcilerGrid:this.app.mainGrid?.tabulator;
            const component=grid?.getRow(row);
            if(component)items=this.gridActions(grid,component,target.closest('.tabulator-cell'));
        }else if(target.closest('#pg34Rows td[data-pg40-label="Номер"]')){
            items=this.agentActions(target.closest('tr'),target.closest('td span')?.textContent);
        }else if(target.closest('.desktop-icon')){
            const win=target.closest('.desktop-icon').dataset.app;
            if(win)items=[['Открыть сводку этого модуля','info',()=>{this.app.openApp(win);byId(win)?.querySelector('.pg90-module-info:not([hidden])')?.click();}]];
        }else if(target.closest('#desktopArea,#taskbar,#osTopBar')&&!target.closest('.os-window,.desktop-gadget')){
            items=this.desktopActions();
        }
        if(!items?.length)return;
        event.preventDefault();
        event.stopPropagation();
        const rect=target.getBoundingClientRect();
        this._showAt(event.clientX||rect.left,event.clientY||rect.bottom,items);
    }

    hide(restore=false) {
        this.menuEl?.classList.add('hidden');
        if(restore&&this.opener?.isConnected)this.opener.focus();
    }

    _showAt(x,y,items) {
        this.opener=document.activeElement;
        this.menuEl.replaceChildren(...items.map(([label,icon,action])=>{
            const button=actionButton(label,icon,()=>{
                this.hide(true);
                Promise.resolve().then(action).catch(error=>this.app._showToast(error.message));
            });
            button.classList.add('ctx-menu-item');
            button.setAttribute('role','menuitem');
            return button;
        }));
        this.menuEl.classList.remove('hidden');
        const rect=this.menuEl.getBoundingClientRect();
        this.menuEl.style.left=Math.max(8,Math.min(x,innerWidth-rect.width-8))+'px';
        this.menuEl.style.top=Math.max(8,Math.min(y,innerHeight-rect.height-8))+'px';
        this.menuEl.querySelector('button')?.focus({preventScroll:true});
    }

    desktopActions(){
        return [
            ['Сводный экспресс-отчёт','report',()=>showQuickReport(this.app)],
            ['Шпаргалка клавиш текущей оболочки','keyboard',()=>showShortcuts(this.app)],
            [this.app.geometry90?.locked?'Освободить размеры окон':'Зафиксировать размеры окон',
                this.app.geometry90?.locked?'unlock':'lock',()=>this.app.geometry90?.setLocked(!this.app.geometry90.locked)]
        ];
    }
    openForDesktop(x,y){this._showAt(x,y,this.desktopActions());}
    openForDock(x,y){this.openForDesktop(x,y);}
    openForIcon(x,y,icon){this._showAt(x,y,[['Сводка модуля','info',()=>{this.app.openApp(icon.dataset.app);byId(icon.dataset.app)?.querySelector('.pg90-module-info')?.click();}]]);}
    openForGridRow(x,y,row,cell){
        const grid=this.app.mainGrid?.tabulator,component=grid?.getRow(row);
        if(component)this._showAt(x,y,this.gridActions(grid,component,cell));
    }

    gridActions(grid,component,cell) {
        const row=component.getData(),field=cell?.getAttribute('tabulator-field'),main=this.app.mainGrid;
        const editable=grid===main?.tabulator,index=editable?main._getRowIndex(component):-1,items=[];
        const stored=editable?this.app.records[index]:null;
        if(stored&&field&&this.app.schema.fields.some(f=>f.name===field)&&!unsafeFill.test(field)&&index<this.app.records.length-1){
            items.push(['Заполнить это значение вниз по колонке','down',async()=>{
                const records=this.app.records;
                const version=this.app.studioBus.getState().editor.revision;
                if(!await this.app.studio.dialogs.confirm('Заполнить '+field+' ещё в '+(records.length-index-1)+' строках до конца накладной?','Заполнение колонки'))return;
                if(version!==this.app.studioBus.getState().editor.revision||this.app.records!==records)throw Error('Накладная изменилась. Выберите строку заново.');
                main.applyContextEdit(Array.from({length:records.length-index-1},(_,i)=>index+i+1),{[field]:stored[field]},'Заполнение '+field);
            }]);
        }
        const supply=editable?null:this.app.scannerReconciliationRows||this.app.records;
        const byProduct=new Map();
        const identity=r=>String(r.CODEPST??r.code??'').trim()||String(r.NAME??r.name??'').trim().toLowerCase();
        if(supply)for(const r of supply){const key=identity(r);if(!byProduct.has(key))byProduct.set(key,[]);byProduct.get(key).push(r);}
        const source=stored??byProduct.get(identity(row))?.[0]??row;
        for(const [which,label] of [['SER','этой серией'],['FIRM','этим производителем']]){
            if(!String(source[which]??'').trim())continue;
            items.push(['Отфильтровать строки с '+label,'filter',()=>{
                this.removeFilter(grid);
                const filter=r=>editable?r[which]===source[which]:
                    (byProduct.get(identity(r))??[]).some(lot=>lot[which]===source[which]);
                this.filters.set(grid,filter);grid.addFilter(filter);
            }]);
        }
        if(this.filters.has(grid))items.push(['Снять фильтр контекста','filter',()=>this.removeFilter(grid)]);
        if(stored){
            const prices=Object.fromEntries(['PRICE','PRICE1','PRICE2','PRICE2N'].flatMap(key=>{
                const v=decimal(stored[key]);return Number.isFinite(v)?[[key,PharmaMath.roundMoney(v)]]:[];
            }));
            if(Object.keys(prices).length)items.push(['Округлить цены этой строки','prices',()=>main.applyContextEdit([index],prices,'Округление цен')]);
        }
        items.push(['Открыть строку в карточке Access Lite','access',()=>this.app.accessLite.previewDocumentRow(source)]);
        return items;
    }

    removeFilter(grid){
        const filter=this.filters.get(grid);
        if(filter){grid.removeFilter(filter);this.filters.delete(grid);}
    }

    agentActions(tr,clickedNumber) {
        const sc=this.app.scanner;
        const row=sc.agentRows[Number(tr.dataset.pgAgentIndex)];
        if(!row)return [];
        const numbers=agentNumbers(row['Номер']);
        const number=numbers.includes(clickedNumber)?clickedNumber:numbers.at(-1);
        if(!number)return [];
        return [
            ['Сгенерировать диапазон +10 шт.','range',()=>{
                const range=nearbyNumbers(number,0,10).slice(1);
                sc.setAgentInputMode('manual');
                const field=byId('m5ScanInput');
                field.value=range.join(', ');
                sc.renderAgentPreview();field.focus();
                sc.agentStatus('Следующие 10 номеров подготовлены. Проверьте диапазон перед отправкой.');
            }],
            ['Проверить соседние номера (±5) по снимку','search',()=>{
                if(!sc.agentReady)throw Error('Загрузите снимок реестра, затем повторите проверку.');
                const list=document.createElement('ul');
                for(const n of nearbyNumbers(number,5,5).filter(n=>n!==number)){
                    const li=document.createElement('li'),count=sc.agentMap.get(n)?.length||0;
                    li.textContent=n+' · '+(count?'есть в снимке ('+count+')':'нет в снимке');list.append(li);
                }
                reportDialog('Соседние номера по снимку',list);
            }],
            ['Скопировать строку отчёта','copy',async()=>{
                await navigator.clipboard.writeText(AGENT_COLUMNS.map(key=>{
                    const value=String(row[key]??'').replace(/[\r\n\t]/g,' ');
                    return /^[=+\-@]/.test(value.trim())?"'"+value:value;
                }).join('\t'));
                sc.agentStatus('Строка отчёта скопирована.');
            }]
        ];
    }
}
