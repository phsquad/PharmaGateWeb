import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {GoogleAgentSheets,googleSheetTarget,googleAgentRows,planGoogleAgentAppend,loadAgentGIS,GOOGLE_SHEETS_SCOPE,GOOGLE_SHEETS_CLIENT_ID,GOOGLE_GIS_URL} from '../js/services/scanner_catalog.js';
import {AGENT_COLUMNS,agentIndex} from '../js/domain/scanner_engine.js';
const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const hash=arr=>createHash('sha256').update(arr.join('\n')).digest('hex');
const ids=html=>[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
const paths=sw=>[...sw.match(/ASSETS_TO_CACHE\s*=\s*\[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
const newIds=['pg37Connection','pg37GooglePanel','pg37Sheet','pg37GoogleLogin','pg37GoogleLogout','pg37GoogleStatus','pg37ScriptPanel'];
const target=googleSheetTarget('https://docs.google.com/spreadsheets/d/Fake_ID-123/edit#gid=42');
const row=(number,comment='')=>({'Дата':'2026-12-09','Препарат':'суприм','Кол-во':1,'Бонус':1000,'Номер':number,'Агент':'Марина','ФИО':'Доктор Тест','Комментарии':comment});
const matrix=rows=>[AGENT_COLUMNS,...rows.map(r=>AGENT_COLUMNS.map(k=>r[k]))];
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
function installOAuth(reply={access_token:'test-memory-token',scope:GOOGLE_SHEETS_SCOPE,expires_in:3600}){
    let config,request;globalThis.google={accounts:{oauth2:{initTokenClient:c=>{config=c;return {requestAccessToken:r=>{request=r;if(reply.popup)c.error_callback({type:reply.popup});else c.callback(reply);}};}}}};
    return {get config(){return config;},get request(){return request;}};
}
async function session(t,fetcher,reply){const oauth=installOAuth(reply);const api=new GoogleAgentSheets({fetcher});t.after(()=>{api.clear();delete globalThis.google;});await api.authorize();return {api,oauth};}
test('all 561 baseline DOM IDs retained, 7 new unique IDs, all 83 cache paths unchanged',()=>{
    const html=file('index.html'),all=ids(html),old=all.filter(id=>!newIds.includes(id)),sw=file('sw.js');
    assert.equal(all.length,568);assert.equal(new Set(all).size,568);assert.equal(old.length,561);assert.equal(hash(old.sort()),'9502fd7b6f86ad1ca2fbfeefdaddbc35f820ed7f1ce19aac7fb467680411ec1d');
    assert.equal(paths(sw).length,83);assert.equal(hash(paths(sw)),'c0dee86439372748f46eb6accab24e8b88df21574561d48ec898ef49b441ab55');assert.match(sw,/pharmagate-pwa-v2026\.3\.7/);assert.match(file('js/engine/app_config.js'),/VERSION: "2026\.3\.7"/);
    assert.ok(newIds.every(id=>all.includes(id)));assert.doesNotMatch(html,/<script[^>]+src=["']https:\/\/accounts\.google\.com/);assert.match(file('css/webos_theme.css'),/\.pg37-google\[hidden\]/);
});
test('strict Google sheet target, quoted Cyrillic and apostrophes, stable snapshot key',()=>{
    assert.equal(target.id,'Fake_ID-123');assert.equal(target.sheet,'Лист1');assert.equal(new URL(target.readURL).origin,'https://sheets.googleapis.com');assert.match(decodeURIComponent(target.readURL),/'Лист1'!A1:H/);
    assert.match(decodeURIComponent(target.appendURL),/'Лист1'!A:H:append\?valueInputOption=USER_ENTERED/);
    const alt=googleSheetTarget('https://docs.google.com/spreadsheets/u/0/d/Fake_ID-123/edit?gid=99');assert.equal(alt.key,target.key);
    assert.match(decodeURIComponent(googleSheetTarget('https://docs.google.com/spreadsheets/d/abc/edit',"О'Брайен").readURL),/'О''Брайен'!A1:H/);
    assert.notEqual(googleSheetTarget('https://docs.google.com/spreadsheets/d/Fake_ID-123/edit','Лист2').key,target.key);
    for(const bad of ['https://google.com','https://docs.google.com.evil.example/spreadsheets/d/abc/edit','https://docs.google.com/spreadsheets/d/e/abc/pubhtml','http://docs.google.com/spreadsheets/d/abc/edit'])assert.throws(()=>googleSheetTarget(bad),/обычную ссылку/);
});
test('strict eight-column schema and blank rows, source row number preserved',()=>{
    const rows=googleAgentRows([AGENT_COLUMNS,[],Object.values(row('234-236'))]);assert.equal(rows[0]._sourceRow,3);assert.deepEqual([...agentIndex(rows).keys()],['234','235','236']);
    assert.throws(()=>googleAgentRows([]),/восемь колонок/);assert.throws(()=>googleAgentRows([[...AGENT_COLUMNS].reverse()]),/восемь колонок/);
});
test('preflight rejects whole conflicting groups and local duplicate groups, accepts new QR tail',()=>{
    const p=planGoogleAgentAppend([row('234,235,236'),row('C280826-2541')],[row('233-234'),row('0002541'),row('C280826-02542,2543','=IMPORTXML("x","y")'),row('2543')]);
    assert.deepEqual(p.conflicts,['234','2541','2543']);assert.deepEqual(p.acceptedIndexes,[2]);assert.equal(p.accepted[0]['Кол-во'],2);assert.equal(p.values[0][4],"'2542,2543");assert.equal(p.values[0][7],"'=IMPORTXML(\"x\",\"y\")");assert.equal(p.values[0][3],1000);assert.equal(p.values[0].length,8);
    assert.throws(()=>planGoogleAgentAppend([],[{...row('1'),'Бонус':-1}]),/Некорректная строка/);
});
test('GIS is loaded only on demand, simultaneous loads share one script',async t=>{
    let count=0;globalThis.document={createElement:()=>({remove(){}}),head:{append(s){count++;assert.equal(s.src,GOOGLE_GIS_URL);queueMicrotask(()=>{installOAuth();s.onload();});}}};t.after(()=>{delete globalThis.document;delete globalThis.google;});
    await Promise.all([loadAgentGIS(),loadAgentGIS()]);assert.equal(count,1);
});
test('OAuth uses only Sheets scope and client ID; token remains private; no network before login',async t=>{
    const api=new GoogleAgentSheets({fetcher:async()=>assert.fail('unexpected fetch')});await assert.rejects(api.read(target),/Войдите/);api.clear();
    const {api:logged,oauth}=await session(t,async()=>response({values:matrix([row('123')])}));
    assert.equal(oauth.config.client_id,GOOGLE_SHEETS_CLIENT_ID);assert.equal(oauth.config.scope,'https://www.googleapis.com/auth/spreadsheets');assert.equal(oauth.config.include_granted_scopes,false);assert.equal(oauth.request.prompt,'select_account');assert.equal(logged.connected,true);assert.doesNotMatch(JSON.stringify(logged),/test-memory-token/);assert.equal(Object.keys(logged).length,0);
});
test('denied scope or popup failure does not establish a session',async t=>{
    const api=new GoogleAgentSheets();t.after(()=>{api.clear();delete globalThis.google;});installOAuth({access_token:'dummy',scope:'openid',expires_in:3600});await assert.rejects(api.authorize(),/не предоставлено разрешение/);assert.equal(api.connected,false);installOAuth({popup:'popup_closed'});await assert.rejects(api.authorize(),/закрыто/);assert.equal(api.connected,false);
});
test('late OAuth callback after logout is ignored',async t=>{
    let callback;globalThis.google={accounts:{oauth2:{initTokenClient:c=>{callback=c.callback;return {requestAccessToken(){}};}}}};const api=new GoogleAgentSheets();t.after(()=>{api.clear();delete globalThis.google;});const p=api.authorize();api.clear();callback({access_token:'dummy',scope:GOOGLE_SHEETS_SCOPE,expires_in:3600});await assert.rejects(p,/отменён/);assert.equal(api.connected,false);
});
test('authenticated read sends bearer only to Google API; no caching or redirects',async t=>{
    const {api}=await session(t,async(url,init)=>{assert.equal(url,target.readURL);assert.equal(init.method,'GET');assert.equal(init.headers.Authorization,'Bearer test-memory-token');assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');return response({values:matrix([row('234-236')])});});
    assert.equal(agentIndex(await api.read(target)).size,3);await assert.rejects(api.read({...target,readURL:'https://example.org/v4/spreadsheets/a'}),/Недопустимый адрес/);
});
test('401 clears memory token; 403 and 429 provide diagnostics without retry',async t=>{
    let code=403,calls=0;const {api}=await session(t,async()=>{calls++;return response({},code);});await assert.rejects(api.read(target),/403/);assert.equal(api.connected,true);code=429;await assert.rejects(api.read(target),/429/);code=401;await assert.rejects(api.read(target),/401/);assert.equal(api.connected,false);await assert.rejects(api.read(target),/Войдите/);assert.equal(calls,3);
});
test('append performs fresh GET, one POST, refresh GET; only nonconflicting rows acknowledged',async t=>{
    const calls=[];const existing=row('234-236'),newRow=row('2541,2542');const {api}=await session(t,async(url,init)=>{calls.push(init.method);if(init.method==='POST'){assert.equal(url,target.appendURL);assert.equal(init.headers['Content-Type'],'application/json');const body=JSON.parse(init.body);assert.deepEqual(body.values[0],["'2026-12-09","'суприм",2,1000,"'2541,2542","'Марина","'Доктор Тест",'']);return response({spreadsheetId:target.id,updates:{updatedRows:1,updatedColumns:8,updatedCells:7}});}return response({values:matrix(calls.length===1?[existing]:[existing,newRow])});});
    const result=await api.push(target,[row('235,999'),newRow]);assert.deepEqual(calls,['GET','POST','GET']);assert.equal(result.accepted,1);assert.deepEqual(result.acceptedIndexes,[1]);assert.deepEqual(result.acceptedNumbers,['2541','2542']);assert.deepEqual(result.conflicts,['235']);assert.equal(agentIndex(result.rows).size,5);
});
test('all-conflict or empty batch never POSTs; invalid header blocks any append',async t=>{
    let calls=0,bad=false;const {api}=await session(t,async(_url,init)=>{assert.equal(init.method,'GET');calls++;return response({values:bad?[['bad']]:matrix([row('234-236')])});});
    assert.equal((await api.push(target,[row('234,999')])).accepted,0);assert.equal((await api.push(target,[])).accepted,0);bad=true;await assert.rejects(api.push(target,[row('999')]),/восемь колонок/);assert.equal(calls,3);
});
test('lost append response is never automatically retried; next preflight catches existing number',async t=>{
    let posted=0,committed=false;const {api}=await session(t,async(_url,init)=>{if(init.method==='POST'){posted++;committed=true;throw Error('network');}return response({values:matrix(committed?[row('2541')]:[])});});
    await assert.rejects(api.push(target,[row('2541')]),/Запись могла состояться/);const retry=await api.push(target,[row('2541')]);assert.equal(posted,1);assert.equal(retry.accepted,0);assert.deepEqual(retry.conflicts,['2541']);
});
test('invalid append acknowledgement retains pending; confirmed append with failed refresh is reported separately',async t=>{
    let calls=0,good=false;const {api}=await session(t,async(_url,init)=>{calls++;if(init.method==='POST')return response({spreadsheetId:target.id,updates:{updatedRows:good?1:0,updatedColumns:8,updatedCells:8}});if(good&&calls===5)throw Error('offline');return response({values:matrix([])});});
    await assert.rejects(api.push(target,[row('2541')]),/не подтвердил/);good=true;const result=await api.push(target,[row('2541')]);assert.equal(result.accepted,1);assert.equal(result.rows,null);assert.match(result.refreshError,/сеть/);
});
test('legacy Apps Script and URL provisioning remain reachable; cache keyed by method and sheet; token not stored',()=>{
    const controller=file('js/ui/scanner_controller.js'),service=file('js/services/scanner_catalog.js'),html=file('index.html');assert.match(controller,/this\.agentScriptProvisioned\?'script'/);assert.match(controller,/pushAgentRegistry\(url,token,rows\)/);assert.match(controller,/fetchAgentRegistry\(/);assert.match(controller,/cache\.key===this\.agentSourceKey\(\)/);assert.match(controller,/acceptedIndexes\.has\(i\)/);assert.match(html,/id="pg35AgentBootstrap"/);assert.match(html,/id="pg34Token"/);assert.match(html,/id="pg36Transport"/);assert.doesNotMatch(service.slice(service.indexOf('// 2026.3.7: official')),/(?:localStorage|sessionStorage|indexedDB|client_secret|refresh_token)/i);
});
