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
function tsdReply(p){return ContentService.createTextOutput(JSON.stringify(p)).setMimeType(ContentService.MimeType.JSON);}
function doGet(){return tsdReply(tsdOK({service:'PharmaGate TSD Relay 2026.3.6',ttl:600,poll:600}));}
function doPost(e){try{return tsdReply(tsdGas(JSON.parse(e.postData.contents)));}catch(err){return tsdReply(tsdError('INVALID','Некорректный JSON'));}}
