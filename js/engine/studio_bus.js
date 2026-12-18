/** PharmaGate Studio Bus — revisioned, read-only projections of operational documents. */
import { summarizeFinance, protocolRows, discrepancyRows, scannerFinanceRows } from '../services/print_forms_service.js';
const copy = value => structuredClone(value);
const freeze = value => { if(value && typeof value==='object' && !Object.isFrozen(value)){Object.freeze(value);for(const v of Object.values(value))freeze(v);}return value; };
const initial = () => ({revision:0,editor:{revision:0,rows:0,format:'nakl',name:'',profile:'',audit:'pending',issues:0,finance:summarizeFinance([]),protocol:0,demo:false},scanner:{revision:0,rows:0,untransferred:0,catalog:0,finance:summarizeFinance([]),last:null,batch:''},reconcile:{revision:0,source:'editor',sourceRevision:-1,orderRows:0,discrepancies:0,fulfillment:null},erp:{source:null,sourceRevision:-1,persisted:false,bySource:{}},print:{source:null,sourceRevision:-1,prepared:false,forms:{}},files:[],storage:'initializing'});
export function workflow(s){
    const editor=s.editor,scan=s.scanner,rec=s.reconcile;
    const audited=editor.audit==='valid'&&editor.format==='nakl'&&editor.rows>0&&!editor.demo;
    const recCurrent=rec.orderRows>0&&rec.sourceRevision===s[rec.source]?.revision;
    const readyReconcile=audited&&recCurrent&&rec.source==='editor';
    const saved=s.erp.bySource?.editor||s.erp;
    const erp=saved.source==='editor'&&saved.persisted&&saved.sourceRevision===editor.revision;
    const forms=s.print.forms||{};
    const current=(kind)=>{const f=forms['editor:'+kind];return !!(f?.prepared&&f.sourceRevision===editor.revision&&(kind!=='torg2'||f.reconcileRevision===rec.revision));};
    const generic=current('document');
    const labels=current('labels'),protocol=current('protocol'),act=current('torg2');
    const print=generic||labels||protocol;
    const discrepancyReady=!rec.discrepancies||act;
    const steps=[scan.rows>scan.finance.demo||editor.rows>0&&!editor.demo,editor.rows>0&&editor.format==='nakl'&&!editor.demo,audited,readyReconcile,readyReconcile&&discrepancyReady&&erp&&print];
    let next;
    if(scan.untransferred>0)next={label:'Проверить и передать сканы',window:'winScanner'};
    else if(!steps[1])next={label:'Начать приёмку',window:'winScanner'};
    else if(editor.audit==='pending')next={label:'Запустить аудит ФЛК',window:'winEditor',action:'audit'};
    else if(!audited)next={label:'Устранить замечания ФЛК',window:'winInspector'};
    else if(!readyReconcile)next={label:'Загрузить заказ / обновить сверку',window:'winReconcile',action:'reconcile'};
    else if(!discrepancyReady)next={label:'Проверить расхождения и подготовить акт',window:'winReconcile'};
    else if(!erp)next={label:'Сохранить накладную в учёте',window:'winEditor',action:'erp'};
    else if(!print)next={label:'Подготовить печатную форму',window:'winEditor'};
    else next={label:'Проверить и завершить смену',window:'winFiles'};
    return {steps,completed:steps.filter(Boolean).length,next,reconcileCurrent:recCurrent,erpCurrent:Boolean(erp),printCurrent:Boolean(print),forms:{labels,protocol,act}};
}
export class PharmaGateStudioBus {
    #documents=new Map(); #state=freeze(initial()); #listeners=new Set(); #queue=[]; #dispatching=false;
    constructor({onError=console.error}={}){this.onError=onError;}
    // Live data references are owned here; legacy grid mutates at an explicit commit boundary.
    getDocument(key){return this.#documents.get(key);}
    setDocument(key,value){this.#documents.set(key,value);return value;}
    getState(){return this.#state;}
    subscribe(fn,{immediate=true}={}){this.#listeners.add(fn);if(immediate)fn(this.#state,{type:'init'});return ()=>this.#listeners.delete(fn);}
    publish(type,payload={}){
        this.#queue.push({type,payload:copy(payload)});if(this.#dispatching)return;
        this.#dispatching=true;try{while(this.#queue.length){const event=this.#queue.shift(),p=event.payload,old=this.#state;let patch={};
            switch(event.type){
                case 'editor.changed':patch.editor={...old.editor,...p,revision:old.editor.revision+1,audit:p.audit??'pending',issues:0};break;
                case 'editor.audit':if(p.revision!==old.editor.revision)continue;patch.editor={...old.editor,audit:p.audit,issues:p.issues};break;
                case 'scanner.changed':patch.scanner={...old.scanner,...p,revision:old.scanner.revision+1};break;
                case 'scanner.card':patch.scanner={...old.scanner,last:p.last};break;
                case 'catalog.changed':patch.scanner={...old.scanner,catalog:p.count};break;
                case 'reconcile.changed':patch.reconcile={...old.reconcile,...p,revision:old.reconcile.revision+1};break;
                case 'erp.saved':patch.erp={...p,bySource:{...old.erp.bySource,[p.source]:p}};break;
                case 'print.prepared':patch.print={...p,forms:{...old.print.forms,[p.source+':'+(p.kind||'document')]:p}};break;
                case 'files.changed':patch.files=p.files;patch.storage='ready';break;
                case 'storage.error':patch.storage=p.message;break;
                default:continue;
            }
            this.#state=freeze({...old,...patch,revision:old.revision+1});
            for(const fn of [...this.#listeners])try{fn(this.#state,freeze(event),old);}catch(e){this.onError(e);}
        }}finally{this.#dispatching=false;}
    }
    editorChanged({records=[],format='nakl',name='',profile='',demo=false}){this.publish('editor.changed',{rows:records.length,format,name,profile,demo,finance:summarizeFinance(format==='nakl'?records:[]),protocol:format==='nakl'?protocolRows(records).length:0,audit:format==='nakl'?'pending':'not-applicable'});return this.#state.editor.revision;}
    audit(issues=[],revision=this.#state.editor.revision){this.publish('editor.audit',{revision,issues:issues.length,audit:issues.length?'issues':'valid'});}
    card(last){const p=last?.product||{},scan=last?.scan||{};return last?{name:p.NAME||'',ean:scan.ean||p.EAN13||'',gtin:scan.gtin||p.GTIN||'',batch:scan.batch||p.SER||'',expiry:scan.expiry||p.GDATE||'',source:last.source||'',demo:String(last.source).startsWith('ДЕМО')}:null;}
    scannerCard(last){const card=this.card(last);if(JSON.stringify(card)!==JSON.stringify(this.#state.scanner.last))this.publish('scanner.card',{last:card});}
    scannerChanged(lines=[],batch='',last=null){this.publish('scanner.changed',{rows:lines.length,untransferred:lines.filter(l=>!l.transferred&&!String(l.source).startsWith('ДЕМО')&&!l.product?.demo).length,batch,finance:summarizeFinance(scannerFinanceRows(lines)),last:this.card(last)});}
    reconciled(report,source,orderRows){const signature=JSON.stringify([source,this.#state[source].revision,orderRows,this.getDocument('order.records'),report]);if(signature===this.reconcileSignature)return;this.reconcileSignature=signature;this.publish('reconcile.changed',{source,sourceRevision:this.#state[source].revision,orderRows,discrepancies:discrepancyRows(report).length,fulfillment:report?.fulfillmentRatePercent??null,metrics:report?{fulfilledPositions:report.fulfilledPositions,orderedPositions:report.orderedPositions,fulfilledUnits:report.fulfilledUnits,orderedUnits:report.orderedUnits,unitRatePercent:report.unitRatePercent,totalRefusedSum:report.totalRefusedSum}:null});}
}
