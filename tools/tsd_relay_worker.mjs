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
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
const reply=p=>new Response(JSON.stringify(p),{headers});
export default {async fetch(request,env){
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method==='GET')return reply(tsdOK({service:'PharmaGate TSD Worker 2026.3.6',ttl:600,poll:600}));
 if(request.method!=='POST')return reply(tsdError('INVALID','POST required'));
 try{const raw=await request.text();if(raw.length>60000)return reply(tsdError('INVALID','Request too large'));const p=JSON.parse(raw);if(!tsdValid(p))return reply(tsdError('INVALID','Invalid request'));return await env.TSD.get(env.TSD.idFromName(p.key)).fetch(new Request('https://tsd.internal/',{method:'POST',body:raw}));}catch(e){return reply(tsdError('SERVER','Worker unavailable'));}
}};
export class TSDRelay {
 constructor(ctx){this.ctx=ctx;}
 async fetch(request){const p=await request.json();return reply(await this.ctx.storage.transaction(async tx=>{const state=await tx.get('session')||null,result=tsdTransition(p,state,Date.now());if(result.state===null){await tx.delete('session');}else if(result.state!==undefined){await tx.put('session',result.state);await tx.setAlarm(result.state.expires);}return result.reply;}));}
 async alarm(){await this.ctx.storage.deleteAll();}
}
