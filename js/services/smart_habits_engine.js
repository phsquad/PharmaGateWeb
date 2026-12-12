import { agentBonus } from '../domain/scanner_engine.js';
/** Local-only, bounded frequency learning. No network, tokens, scans or patient records. */
export const HABITS_KEY='pg_smart_habits_v1';
export const COMPLEXITY_KEY='pg_ui_complexity';
export const HABIT_TOOLS=Object.freeze({btnOpenCreateWizard:'Создать накладную',btnEditorUndo:'Отменить правку',btnEditorRedo:'Повторить правку',m7EditorProtocol:'Протокол ЖНВЛП',m7EditorLabels:'Ценники',btnExportTorg12:'ТОРГ-12',btnExportUpd:'УПД',btnCopyTsv:'Копировать TSV',btnVat10:'НДС 10%',btnVat0:'НДС 0%',btnPriceAddRow:'Строка прайса',btnPriceExportXlsx:'Прайс XLSX',btnPriceSaveDbf:'Прайс DBF'});
export const MAIN_STEPS=Object.freeze({btnOpenFile:'Открыть файл',btnAutoRepair:'Авто-ремонт ФЛК',pg40Reconcile:'Сверить с заказом',btnSaveDbf:'Сохранить / экспорт'});
const clean=v=>(typeof v==='string'||typeof v==='number'?String(v):'').trim().replace(/\s+/g,' ').slice(0,200);
const fold=v=>clean(v).toLocaleLowerCase('ru');
export function readComplexity(storage){try{return (storage??globalThis.localStorage).getItem(COMPLEXITY_KEY)==='expert'?'expert':'clean';}catch{return 'clean';}}
export function writeComplexity(value,storage){try{(storage??globalThis.localStorage).setItem(COMPLEXITY_KEY,value==='expert'?'expert':'clean');}catch{}}
const empty=()=>({version:1,enabled:true,visits:[],tools:[],steps:[],lastStep:'',lastVisit:null});
function count(v){return Number.isSafeInteger(v)&&v>0?Math.min(v,1000000):0;}
function validEntry(x){return x&&typeof x==='object'&&count(x.count)>0&&Number.isFinite(x.at);}
export function habitPeriod(at=Date.now()){const h=new Date(at).getHours();return h<12?'morning':h<18?'day':'evening';}
const DAY=86400000;
export function habitWeight(x,now=Date.now()){const age=Math.max(0,now-x.at)/DAY;const decay=2**(-Math.max(0,age-14)/14);return (x.count+(x.periods?.[habitPeriod(now)]||0)*0.35)*decay;}
function rank(a,now=Date.now()){return [...a].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||habitWeight(b,now)-habitWeight(a,now)||b.at-a.at||a.key.localeCompare(b.key));}
const periods=x=>Object.fromEntries(['morning','day','evening'].map(k=>[k,count(x?.[k])]));
const entryMeta=x=>({pinned:x.pinned===true,periods:periods(x.periods)});
function visitData(v){const drug=clean(v?.drug),doctor=clean(v?.doctor);if(!drug||!doctor)return null;try{return {drug,doctor,bonus:String(agentBonus(v?.bonus))};}catch{return null;}}
function visitKey(v){return JSON.stringify([fold(v.drug),v.bonus,fold(v.doctor)]);}
export function normalizeHabits(input){const s=empty();if(input?.version!==1)return s;s.enabled=input.enabled!==false;const uniq=(values)=>{const m=new Map();for(const x of values){const old=m.get(x.key);if(!old||x.count>old.count)m.set(x.key,x);}return rank([...m.values()]).slice(0,60);};s.visits=uniq((Array.isArray(input.visits)?input.visits:[]).slice(0,200).filter(validEntry).flatMap(x=>{const v=visitData(x.value);return v?[{key:visitKey(v),value:v,count:count(x.count),at:x.at,...entryMeta(x)}]:[];}));s.tools=uniq((Array.isArray(input.tools)?input.tools:[]).slice(0,200).filter(x=>validEntry(x)&&Object.hasOwn(HABIT_TOOLS,x.key)).map(x=>({key:x.key,count:count(x.count),at:x.at,...entryMeta(x)})));s.steps=uniq((Array.isArray(input.steps)?input.steps:[]).slice(0,200).filter(x=>validEntry(x)&&typeof x.key==='string').flatMap(x=>{try{const [from,to]=JSON.parse(x.key);return Object.hasOwn(MAIN_STEPS,from)&&Object.hasOwn(MAIN_STEPS,to)&&from!==to?[{key:JSON.stringify([from,to]),from,to,count:count(x.count),at:x.at,...entryMeta(x)}]:[];}catch{return [];}}));s.lastStep=Object.hasOwn(MAIN_STEPS,input.lastStep)?input.lastStep:'';const lv=visitData(input.lastVisit?.value);if(lv&&Number.isFinite(input.lastVisit?.at))s.lastVisit={value:lv,at:input.lastVisit.at};return s;}
export class SmartHabitsEngine{
 constructor({storage,now=()=>Date.now(),onChange=()=>{}}={}){this.storage=storage;this.now=now;this.onChange=onChange;this.state=empty();try{this.state=normalizeHabits(JSON.parse((storage??globalThis.localStorage).getItem(HABITS_KEY)||'null'));}catch{} }
 persist(){try{(this.storage??globalThis.localStorage).setItem(HABITS_KEY,JSON.stringify(this.state));}catch{}try{this.onChange();}catch(e){console.warn('Smart habits UI',e); }}
 bump(list,key,extra={}){const prev=this.state[list].find(x=>x.key===key);this.state[list]=rank([...this.state[list].filter(x=>x.key!==key),{key,...extra,count:Math.min(1000000,(prev?.count||0)+1),at:this.now(),pinned:!!prev?.pinned,periods:{...periods(prev?.periods),[habitPeriod(this.now())]:Math.min(1000000,(prev?.periods?.[habitPeriod(this.now())]||0)+1)}}],this.now()).slice(0,60);}
 recordVisit(v){if(!this.state.enabled)return false;const value=visitData(v);if(!value)return false;this.bump('visits',visitKey(value),{value});this.state.lastVisit={value,at:this.now()};this.persist();return true;}
 recordTool(id){if(!this.state.enabled||!Object.hasOwn(HABIT_TOOLS,id))return false;this.bump('tools',id);this.persist();return true;}
 recordStep(id){if(!this.state.enabled||!Object.hasOwn(MAIN_STEPS,id))return false;const from=this.state.lastStep;if(from&&from!==id)this.bump('steps',JSON.stringify([from,id]),{from,to:id});this.state.lastStep=id;this.persist();return true;}
 visits(){return this.state.enabled?rank(this.state.visits,this.now()).slice(0,3).map(x=>({...x.value,count:x.count,pinned:!!x.pinned,key:x.key})):[];}
 tools(){return this.state.enabled?rank(this.state.tools,this.now()).slice(0,3).map(x=>({id:x.key,label:HABIT_TOOLS[x.key],count:x.count})):[];}
 nextStep(){if(!this.state.enabled)return null;const x=rank(this.state.steps.filter(x=>x.from===this.state.lastStep),this.now())[0];return x?{id:x.to,label:MAIN_STEPS[x.to],count:x.count}:null;}
 pinVisit(key,pinned=true){const x=this.state.visits.find(v=>v.key===key);if(!x)return false;x.pinned=!!pinned;this.persist();return true;}
 allVisits(){return rank(this.state.visits,this.now()).map(x=>({...x.value,key:x.key,pinned:!!x.pinned,count:x.count}));}
 merge(input){const incoming=normalizeHabits(input);for(const list of ['visits','tools','steps']){const m=new Map(this.state[list].map(x=>[x.key,x]));for(const x of incoming[list]){const old=m.get(x.key);m.set(x.key,old?{...(old.at>=x.at?old:x),count:Math.max(old.count,x.count),at:Math.max(old.at,x.at),pinned:!!(old.pinned||x.pinned),periods:Object.fromEntries(['morning','day','evening'].map(k=>[k,Math.max(old.periods?.[k]||0,x.periods?.[k]||0)]))}:x);}this.state[list]=rank([...m.values()],this.now()).slice(0,60);}if(incoming.lastVisit&&(!this.state.lastVisit||incoming.lastVisit.at>this.state.lastVisit.at))this.state.lastVisit=incoming.lastVisit;this.persist();}
 setEnabled(v){this.state.enabled=Boolean(v);this.state.lastStep='';this.persist();}
 reset(){const enabled=this.state.enabled;this.state=empty();this.state.enabled=enabled;this.persist();}
}

export const UI_ROLE_KEY='pg_ui_role';
export const INCLUSIVE_KEY='pg_ui_inclusive';
export const UI_ROLES=Object.freeze(['basic','staff','pro']);
const roleFrom=(role,legacy)=>UI_ROLES.includes(role)?role:legacy==='expert'?'pro':'basic';
export function readRole(storage){return roleFrom(safeGet(UI_ROLE_KEY,storage),readComplexity(storage));}
export function legacyRole(role){return role==='pro'?'expert':'clean';}
export function writeRole(role,storage){
    const value=roleFrom(role,role);
    safeSet(UI_ROLE_KEY,value,storage);
    writeComplexity(legacyRole(value),storage);
    return value;
}
export function readInclusive(storage){return safeGet(INCLUSIVE_KEY,storage)==='1';}
export function writeInclusive(on,storage){safeSet(INCLUSIVE_KEY,on?'1':'0',storage);}

export const UI_SHELLS=Object.freeze(['hub','app','modern-os','retro-os','tty-terminal']);
export const UI_MODULES=Object.freeze(['winScanner','winEditor','winReconcile','winFiles','winSettings']);
export const DEFAULT_COMMENTS=Object.freeze(['отгружено по ЦЦ','без бонуса','повторный визит']);
const PREFS={dpi:['auto',...Array.from({length:21},(_,i)=>String(75+i*5))],font:['system','business','terminal','large'],cursor:['standard','large','retro','crosshair'],autoTheme:['off','on'],resource:['auto','eco','turbo']};
export function safeGet(key,storage){try{return (storage??globalThis.localStorage).getItem(key);}catch{return null;}}
export function safeSet(key,value,storage){try{(storage??globalThis.localStorage).setItem(key,value);return true;}catch{return false;}}
export function readShell(storage){const v=safeGet('pg_ui_shell',storage);return UI_SHELLS.includes(v)?v:'hub';}
export function readUIPrefs(storage){return Object.fromEntries(Object.entries(PREFS).map(([k,vs])=>{const v=safeGet('pg_ui_'+k,storage);return [k,vs.includes(v)?v:vs[0]];}));}
export function cleanComments(value){return [...new Set((Array.isArray(value)?value:[]).filter(v=>typeof v==='string').map(v=>clean(v)).filter(Boolean))].slice(0,20);}
export function readComments(storage){try{return cleanComments(JSON.parse(safeGet('pg_quick_comments_v1',storage)||'null')||DEFAULT_COMMENTS);}catch{return [...DEFAULT_COMMENTS];}}
export function portablePreferences(input){
    if(!input||input.version!==1)throw Error('Неизвестный пакет настроек');
    const prefs=Object.fromEntries(Object.entries(PREFS).map(([k,vs])=>[k,vs.includes(input.prefs?.[k])?input.prefs[k]:vs[0]]));
    const role=roleFrom(input.role,input.complexity);
    return {version:1,shell:UI_SHELLS.includes(input.shell)&&input.shell!=='tty-terminal'?input.shell:'hub',
        complexity:legacyRole(role),...(UI_ROLES.includes(input.role)?{role}:{}),
        ...(typeof input.inclusive==='boolean'?{inclusive:input.inclusive}:{}),
        prefs,comments:cleanComments(input.comments),habits:normalizeHabits(input.habits)};
}
export function exportPreferences(habits,storage){
    return portablePreferences({version:1,shell:readShell(storage),role:readRole(storage),inclusive:readInclusive(storage),
        prefs:readUIPrefs(storage),comments:readComments(storage),habits:habits?.state});
}
export function importPreferences(input,habits,storage){
    const p=portablePreferences(input);
    for(const [k,v] of Object.entries(p.prefs))safeSet('pg_ui_'+k,v,storage);
    safeSet('pg_ui_shell',p.shell,storage);
    writeRole(roleFrom(p.role,p.complexity),storage);
    if(typeof p.inclusive==='boolean')writeInclusive(p.inclusive,storage);
    safeSet('pg_quick_comments_v1',JSON.stringify(cleanComments([...readComments(storage),...p.comments])),storage);
    habits?.merge(p.habits);
    return p;
}
export function effectiveDpi(choice,width){if(width<768)return 1;if(choice==='auto')return width>=2560?1.3:width>=1920?1.15:1;return PREFS.dpi.includes(choice)?Number(choice)/100:1;}
export function resourcePolicy(shell,profile,visible=true,widgets=true){const modern=shell==='modern-os';return {effects:modern&&profile!=='eco',pulse:modern&&profile!=='eco'&&visible&&widgets,backgroundCamera:false};}
export function capitalizeDoctor(value){return String(value??'').trim().replace(/(^|[\s-])([а-яёa-z])/giu,(_,sep,c)=>sep+c.toLocaleUpperCase('ru'));}
