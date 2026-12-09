import { agentBonus } from '../domain/scanner_engine.js';
/** Local-only, bounded frequency learning. No network, tokens, scans or patient records. */
export const HABITS_KEY='pg_smart_habits_v1';
export const COMPLEXITY_KEY='pg_ui_complexity';
export const HABIT_TOOLS=Object.freeze({btnOpenCreateWizard:'Создать накладную',btnEditorUndo:'Отменить правку',btnEditorRedo:'Повторить правку',m7EditorProtocol:'Протокол ЖНВЛП',m7EditorLabels:'Ценники',btnExportTorg12:'ТОРГ-12',btnExportUpd:'УПД',btnCopyTsv:'Копировать TSV',btnVat10:'НДС 10%',btnVat0:'НДС 0%',btnPriceAddRow:'Строка прайса',btnPriceExportXlsx:'Прайс XLSX',btnPriceSaveDbf:'Прайс DBF'});
export const MAIN_STEPS=Object.freeze({btnOpenFile:'Открыть файл',btnAutoRepair:'Авто-ремонт ФЛК',pg40Reconcile:'Сверить с заказом',btnSaveDbf:'Сохранить / экспорт'});
const clean=v=>String(v??'').trim().replace(/\s+/g,' ').slice(0,200);
const fold=v=>clean(v).toLocaleLowerCase('ru');
export function readComplexity(storage){try{return (storage??globalThis.localStorage).getItem(COMPLEXITY_KEY)==='expert'?'expert':'clean';}catch{return 'clean';}}
export function writeComplexity(value,storage){try{(storage??globalThis.localStorage).setItem(COMPLEXITY_KEY,value==='expert'?'expert':'clean');}catch{}}
const empty=()=>({version:1,enabled:true,visits:[],tools:[],steps:[],lastStep:''});
function count(v){return Number.isSafeInteger(v)&&v>0?Math.min(v,1000000):0;}
function validEntry(x){return x&&typeof x==='object'&&count(x.count)>0&&Number.isFinite(x.at);}
function rank(a){return [...a].sort((a,b)=>b.count-a.count||b.at-a.at||a.key.localeCompare(b.key));}
function visitData(v){const drug=clean(v?.drug),doctor=clean(v?.doctor);if(!drug||!doctor)return null;try{return {drug,doctor,bonus:String(agentBonus(v?.bonus))};}catch{return null;}}
function visitKey(v){return JSON.stringify([fold(v.drug),v.bonus,fold(v.doctor)]);}
export function normalizeHabits(input){const s=empty();if(input?.version!==1)return s;s.enabled=input.enabled!==false;const uniq=(values)=>{const m=new Map();for(const x of values){const old=m.get(x.key);if(!old||x.count>old.count)m.set(x.key,x);}return rank([...m.values()]).slice(0,60);};s.visits=uniq((Array.isArray(input.visits)?input.visits:[]).slice(0,200).filter(validEntry).flatMap(x=>{const v=visitData(x.value);return v?[{key:visitKey(v),value:v,count:count(x.count),at:x.at}]:[];}));s.tools=uniq((Array.isArray(input.tools)?input.tools:[]).slice(0,200).filter(x=>validEntry(x)&&Object.hasOwn(HABIT_TOOLS,x.key)).map(x=>({key:x.key,count:count(x.count),at:x.at})));s.steps=uniq((Array.isArray(input.steps)?input.steps:[]).slice(0,200).filter(x=>validEntry(x)&&typeof x.key==='string').flatMap(x=>{try{const [from,to]=JSON.parse(x.key);return Object.hasOwn(MAIN_STEPS,from)&&Object.hasOwn(MAIN_STEPS,to)&&from!==to?[{key:JSON.stringify([from,to]),from,to,count:count(x.count),at:x.at}]:[];}catch{return [];}}));s.lastStep=Object.hasOwn(MAIN_STEPS,input.lastStep)?input.lastStep:'';return s;}
export class SmartHabitsEngine{
 constructor({storage,now=()=>Date.now(),onChange=()=>{}}={}){this.storage=storage;this.now=now;this.onChange=onChange;this.state=empty();try{this.state=normalizeHabits(JSON.parse((storage??globalThis.localStorage).getItem(HABITS_KEY)||'null'));}catch{} }
 persist(){try{(this.storage??globalThis.localStorage).setItem(HABITS_KEY,JSON.stringify(this.state));}catch{}try{this.onChange();}catch(e){console.warn('Smart habits UI',e); }}
 bump(list,key,extra={}){const prev=this.state[list].find(x=>x.key===key);this.state[list]=rank([...this.state[list].filter(x=>x.key!==key),{key,...extra,count:Math.min(1000000,(prev?.count||0)+1),at:this.now()}]).slice(0,60);}
 recordVisit(v){if(!this.state.enabled)return false;const value=visitData(v);if(!value)return false;this.bump('visits',visitKey(value),{value});this.persist();return true;}
 recordTool(id){if(!this.state.enabled||!Object.hasOwn(HABIT_TOOLS,id))return false;this.bump('tools',id);this.persist();return true;}
 recordStep(id){if(!this.state.enabled||!Object.hasOwn(MAIN_STEPS,id))return false;const from=this.state.lastStep;if(from&&from!==id)this.bump('steps',JSON.stringify([from,id]),{from,to:id});this.state.lastStep=id;this.persist();return true;}
 visits(){return this.state.enabled?rank(this.state.visits).slice(0,3).map(x=>({...x.value,count:x.count})):[];}
 tools(){return this.state.enabled?rank(this.state.tools).slice(0,3).map(x=>({id:x.key,label:HABIT_TOOLS[x.key],count:x.count})):[];}
 nextStep(){if(!this.state.enabled)return null;const x=rank(this.state.steps.filter(x=>x.from===this.state.lastStep))[0];return x?{id:x.to,label:MAIN_STEPS[x.to],count:x.count}:null;}
 setEnabled(v){this.state.enabled=Boolean(v);this.state.lastStep='';this.persist();}
 reset(){const enabled=this.state.enabled;this.state=empty();this.state.enabled=enabled;this.persist();}
}
