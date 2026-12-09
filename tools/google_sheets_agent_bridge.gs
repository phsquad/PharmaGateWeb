// 2026.3.8: field-agent registry + unchanged pg-tsd-v1 HTTPS relay.
// Script properties: AGENT_TOKEN (long random secret), SPREADSHEET_ID. Fixed tab: Лист1.
const PG_HEADERS=['Дата','Препарат','Кол-во','Бонус','Номер','Агент','ФИО','Комментарии'];
function pgReply(data){return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);}
const canonicalNumber = s => String(s).replace(/^0+(?=\d)/,'');
// Strip scanner framing and invisible Unicode without changing meaningful separators.
function cleanAgentCode(value){return String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').trim();}
function singleAgentNumber(value){
    const s=cleanAgentCode(value).replace(/^№\s*/, '').replace(/^[Сс]/,'C');
    const m=s.match(/^(?:[\p{L}][\p{L}\d]*[-–—/])?(\d{1,15})$/u);
    return m?canonicalNumber(m[1]):null;
}
function normalizeAgentQR(raw) {
    const full=cleanAgentCode(raw);
    if(!full||full.length>8192)throw Error('Пустой или слишком длинный QR');
    let candidates=[full];
    if(/^https?:\/\//i.test(full)){
        const m=full.match(/^https?:\/\/[^/?#]+([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i);
        if(!m)throw Error('Некорректная ссылка QR');
        const path=decodeURIComponent(m[1]).split('/').filter(Boolean);
        const named=(m[2]||'').split('&').filter(Boolean).map(pair=>{const p=pair.indexOf('=');return p<0?['','']:[decodeURIComponent(pair.slice(0,p).replace(/\+/g,' ')),decodeURIComponent(pair.slice(p+1).replace(/\+/g,' '))];}).filter(([k])=>/^(id|number|num|code|serial|qr|n|номер)$/i.test(k)).map(([,v])=>v);
        candidates=[...named,path[path.length-1]||'',decodeURIComponent(m[3]||'')];
    }
    const numbers=new Set(candidates.map(singleAgentNumber).filter(n=>n!==null));
    if(numbers.size!==1){const error=Error('QR не содержит однозначного номера. Введите номер со стикера вручную.');error.code='AGENT_NUMBER_REQUIRED';throw error;}
    return {full,number:[...numbers][0]};
}
function agentNumbers(cell,{maxRange=200,maxTotal=20000}={}){
    const text=cleanAgentCode(cell);if(!text)return [];
    if(text.length>200000)throw Error('Слишком длинный список номеров');
    if(/^https?:\/\//i.test(text)&&!/[;,\s]/.test(text))return [normalizeAgentQR(text).number];
    const out=new Set();
    for(const part of text.replace(/№\s+/g,'№').replace(/(\d)\s*([-–—])\s*(?=\d)/g,'$1$2').split(/[,;\s]+/).filter(Boolean)){
        const range=part.match(/^(\d{1,15})[-–—](\d{1,15})$/);
        if(range){const a=Number(range[1]),b=Number(range[2]);if(b<a||b-a+1>maxRange)throw Error('Недопустимый диапазон (максимум '+maxRange+' номеров): '+part);for(let n=a;n<=b;n++)out.add(String(n));}
        else out.add(normalizeAgentQR(part).number);
        if(out.size>maxTotal)throw Error('Слишком много номеров в списке (максимум '+maxTotal+')');
    }return [...out];
}
// Historical registries can contain larger ranges from older releases. Keep them indexed.
function registryAgentNumbers(cell){return agentNumbers(cell,{maxRange:10001});}
const headerKey=x=>cleanAgentCode(x).toLocaleLowerCase('ru').replace(/[\s\-–—.]+/g,'');
function agentBonus(value){
    const s=cleanAgentCode(value).toLocaleLowerCase('ru').replace(/\s+/g,'').replace(/₽$|руб\.?$/,'').replace(',','.');
    if(s==='безбонуса')return 0;
    if(!/^\d+(?:\.\d{1,2})?$/.test(s)||!Number.isFinite(Number(s)))throw Error('Укажите бонус числом или «без бонуса»');return Number(s);
}
function agentLayout(matrix){
    if(!Array.isArray(matrix)||matrix.some(r=>!Array.isArray(r)))throw Error('Некорректный формат реестра');
    const keys=PG_HEADERS.map(headerKey);let partial=false;
    for(let i=0;i<Math.min(5,matrix.length);i++){
        const row=matrix[i].slice(0,8).map(headerKey),indices=keys.map(k=>row.indexOf(k));
        if(indices.every(n=>n>=0)&&new Set(row).size===8)return {indices,headerRow:i+1,fallback:false};
        if(row.filter(x=>keys.includes(x)).length>=2)partial=true;
    }
    if(partial)throw Error('Неполные или повторяющиеся заголовки: проверьте 8 колонок в A:H');
    return {indices:keys.map((_,i)=>i),headerRow:0,fallback:true};
}
function agentRows(matrix,layout=agentLayout(matrix)){
    const rows=[];
    for(let i=layout.headerRow;i<matrix.length;i++){
        const r=matrix[i];if(!r.some(x=>String(x??'').trim()))continue;
        const row=Object.fromEntries(PG_HEADERS.map((k,j)=>[k,String(r[layout.indices[j]]??'').trim()]));
        if(!row['Номер']&&r.some(x=>/^(итого|всего)(?:\s|:|$)/i.test(String(x??'').trim())))continue;
        if(!row['Номер']){
            // Ignore introductory title rows only before any positional data; never silently drop a malformed visit.
            if(layout.fallback&&i<5&&!rows.length&&r.filter(x=>String(x??'').trim()).length===1)continue;
            throw Error('Строка '+(i+1)+': отсутствует номер упаковки');
        }
        try{registryAgentNumbers(row['Номер']);if(row['Бонус']!=='')row['Бонус']=agentBonus(row['Бонус']);}catch(e){throw Error('Строка '+(i+1)+': '+e.message);}
        rows.push({...row,_sourceRow:i+1});
    }
    if(layout.fallback&&!rows.length&&matrix.some(r=>r.some(x=>String(x??'').trim()))&&!matrix.every(r=>!r.some(x=>String(x??'').trim())||r.some(x=>/^(итого|всего)(?:\s|:|$)/i.test(String(x??'').trim()))))throw Error('Не найдены заголовки или строки реестра A:H');
    return rows;
}

function pgSheet(){
 const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');if(!id)throw Error('Настройте SPREADSHEET_ID');
 const s=SpreadsheetApp.openById(id).getSheetByName('Лист1');if(!s)throw Error('Создайте вкладку Лист1');
 if(s.getLastRow()===0)s.getRange(1,1,1,8).setValues([PG_HEADERS]);return s;
}
function pgSnapshot(s){const matrix=s.getLastRow()?s.getRange(1,1,s.getLastRow(),8).getDisplayValues():[];const layout=agentLayout(matrix),rows=agentRows(matrix,layout);return {layout,rows};}
function doGet(e){if(e?.parameter?.service==='pg-tsd-v1')return pgReply(tsdOK({service:'PharmaGate TSD Relay 2026.3.6',ttl:600,poll:600}));return pgReply({ok:true,service:'PharmaGate Agent Bridge 2026.3.8',columns:PG_HEADERS,tsd:'pg-tsd-v1'});}
function doPost(e){
 let p;try{p=JSON.parse(e.postData.contents);}catch(err){return pgReply({ok:false,error:'Неверный JSON'});}
 if(p?.service==='pg-tsd-v1')return pgReply(tsdGas(p));
 const lock=LockService.getScriptLock();
 try{
  const secret=PropertiesService.getScriptProperties().getProperty('AGENT_TOKEN');if(!secret||secret.length<24||p.token!==secret)throw Error('Нет доступа: проверьте AGENT_TOKEN');
  if(!Array.isArray(p.rows)||p.rows.length>1000)throw Error('Допустимо не более 1000 строк');
  lock.waitLock(25000);const s=pgSheet(),{layout,rows:existing}=pgSnapshot(s),seen=new Set(existing.flatMap(r=>registryAgentNumbers(r['Номер']))),accepted=[],conflicts=[];
  if(layout.fallback&&!existing.length&&p.rows.length)throw Error('Создайте 8 заголовков в A:H');
  for(const r of p.rows){const nums=agentNumbers(r['Номер']),bonus=agentBonus(r['Бонус']);
   if(!nums.length||!['Агент','ФИО','Препарат'].every(k=>String(r[k]??'').trim())||!/^\d{4}-\d{2}-\d{2}$/.test(r['Дата']))throw Error('Некорректная строка визита');
   const hits=nums.filter(n=>seen.has(n));if(hits.length){conflicts.push(...hits);continue;}nums.forEach(n=>seen.add(n));accepted.push({...r,'Номер':nums.join(','),'Кол-во':nums.length,'Бонус':bonus});
  }
  if(accepted.length){const start=s.getLastRow()+1;const cells=accepted.map(r=>{const ordered=Array(8).fill('');PG_HEADERS.forEach((k,i)=>{const v=r[k];if(typeof v==='number'){ordered[layout.indices[i]]=v;return;}const t=String(v??'');if(t.length>20000)throw Error('Ячейка больше 20 000 символов');ordered[layout.indices[i]]=/^\s*[=+\-@\t\r]/.test(t)?"'"+t:t;});return ordered;});
   s.getRange(start,layout.indices[PG_HEADERS.indexOf('Номер')]+1,cells.length,1).setNumberFormat('@');s.getRange(start,1,cells.length,8).setValues(cells);SpreadsheetApp.flush();}
  return pgReply({ok:true,accepted:accepted.length,acceptedNumbers:accepted.flatMap(r=>agentNumbers(r['Номер'])),conflicts:[...new Set(conflicts)],rows:pgSnapshot(s).rows});
 }catch(err){return pgReply({ok:false,error:String(err.message||err)});}finally{if(lock.hasLock())lock.releaseLock();}
}

// Shared protocol core (also used by the optional Worker). No Sheet or network access.
const TSD_PROTOCOL='pg-tsd-v1', TSD_TTL=600000;
function tsdError(code,error){return {protocol:TSD_PROTOCOL,ok:false,code,error};}
function tsdOK(data={}){return {protocol:TSD_PROTOCOL,ok:true,...data};}
function tsdKey(v){return typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);}
function tsdValid(p){return p&&p.service===TSD_PROTOCOL&&typeof p.code==='string'&&/^\d{6}$/.test(p.code)&&tsdKey(p.key)&&['create','join','push','poll','ack','status','close'].includes(p.op);}
// Caller serializes access and persists `state` only when changed. Fixed 10-minute lifetime.
function tsdTransition(p,state,now){
 const bad=(code,error)=>({reply:tsdError(code,error)}), good=(data={},next)=>({reply:tsdOK(data),state:next});
 if(!tsdValid(p))return bad('INVALID','Некорректный запрос ТСД');
 if(state&&state.expires<=now)state=null;
 if(p.op==='create'){
  if(!tsdKey(p.host))return bad('AUTH','Нет ключа ПК');
  if(state){if(state.code===p.code&&state.host===p.host)return good({expires:state.expires});return bad('AUTH','Сессия уже существует');}
  const next={code:p.code,host:p.host,phone:null,expires:now+TSD_TTL,items:[],done:{}};return good({expires:next.expires},next);
 }
 if(!state||state.code!==p.code)return bad('EXPIRED','Сессия истекла или кэш удалён. Создайте новый QR');
 const isHost=['poll','ack','close'].includes(p.op);
 if(isHost){if(!tsdKey(p.host)||state.host!==p.host)return bad('AUTH','Неверный ключ ПК');}
 else if(!tsdKey(p.phone))return bad('AUTH','Нет ключа телефона');
 if(p.op==='join'){if(state.phone&&state.phone!==p.phone)return bad('AUTH','Сессия уже занята другим телефоном');if(state.phone===p.phone)return good({expires:state.expires});state.phone=p.phone;return good({expires:state.expires},state);}
 if(!isHost&&state.phone!==p.phone)return bad('AUTH','Телефон не подключён к этой сессии');
 if(p.op==='close')return good({},null);
 if(p.op==='poll')return good({joined:!!state.phone,items:state.items.slice(0,8),expires:state.expires});
 if(p.op==='push'){
  if(!tsdKey(p.id)||typeof p.value!=='string'||!p.value||p.value.length>8192||typeof p.format!=='string'||p.format.length>64)return bad('INVALID','Некорректный скан');
  if(state.done[p.id])return good(state.done[p.id]);
  const existing=state.items.find(m=>m.id===p.id);if(existing){if(existing.value!==p.value||existing.format!==p.format)return bad('INVALID','Конфликт идентификатора скана');return good({state:'queued'});}
  if(state.items.length>=64||state.items.length+Object.keys(state.done).length>=512)return bad('FULL','Очередь/лимит сессии заполнены');
  state.items.push({id:p.id,value:p.value,format:p.format});
  // ASCII-escaped length is an upper bound on UTF-8 bytes (GAS cache max 100 KB).
  if(JSON.stringify(state).replace(/[^\x00-\x7f]/g,'\\u0000').length>75000)return bad('FULL','Очередь превышает безопасный размер кэша');
  return good({state:'queued'},state);
 }
 if(p.op==='ack'){
  if(!tsdKey(p.id)||!['delivered','rejected'].includes(p.state))return bad('INVALID','Некорректное подтверждение');
  if(state.done[p.id])return good(state.done[p.id]);
  if(!state.items.some(m=>m.id===p.id))return bad('INVALID','Скан не найден в очереди');
  const result={state:p.state};if(p.state==='rejected')result.reason=String(p.reason||'Не принят').slice(0,200);
  state.items=state.items.filter(m=>m.id!==p.id);state.done[p.id]=result;
  if(JSON.stringify(state).replace(/[^\x00-\x7f]/g,'\\u0000').length>75000)delete result.reason;
  return good(result,state);
 }
 if(p.op==='status'){
  if(!Array.isArray(p.ids)||p.ids.length>64||p.ids.some(id=>!tsdKey(id)))return bad('INVALID','Некорректный список подтверждений');
  return good({states:Object.fromEntries(p.ids.map(id=>[id,state.done[id]||{state:state.items.some(m=>m.id===id)?'queued':'missing'}]))});
 }
 return bad('INVALID','Неизвестная операция');
}
// GAS adapter: cache only, no writes to the sheet. No sleep; short critical section.
function tsdGas(p){
 if(!tsdValid(p))return tsdError('INVALID','Некорректный запрос ТСД');
 const lock=LockService.getScriptLock();let held=false;
 try{
  held=lock.tryLock(1000);if(!held)return tsdError('BUSY','HTTPS-мост занят; повторите запрос');
  const cache=CacheService.getScriptCache(),key='pg-tsd-v1:'+p.key,raw=cache.get(key),now=Date.now();
  const result=tsdTransition(p,raw?JSON.parse(raw):null,now);
  if(result.state===null)cache.remove(key);else if(result.state!==undefined)cache.put(key,JSON.stringify(result.state),Math.max(1,Math.ceil((result.state.expires-now)/1000)));
  return result.reply;
 }catch(err){return tsdError('SERVER','HTTPS-мост: '+String(err.message||err).slice(0,200));}finally{if(held)lock.releaseLock();}
}
