import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {AGENT_DEFAULT_URL,agentSavedURL,agentBridgeURL,agentExportURL,agentShareURL,loadAgentKey,persistAgentKey} from '../js/services/scanner_catalog.js';
import {ScannerController} from '../js/ui/scanner_controller.js';
import {APP_CONFIG} from '../js/engine/app_config.js';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const bootstrap=html.match(/<script id="pg35AgentBootstrap">([\s\S]*?)<\/script>/)[1];
const base='https://example.test/pharmagate/index.html';
const exec='https://script.google.com/macros/s/test_deployment-A/exec';
const other='https://script.google.com/macros/s/other_deployment/exec';
const token='synthetic-test-secret-0123456789+&%#'; // synthetic test fixture, never a deployment credential
function boot(href,fail=false){
    const ctx={URL,URLSearchParams,location:{href},window:{},history:{state:{keep:1},replaceState(state,title,next){assert.deepEqual(state,{keep:1});if(fail)throw Error('blocked');ctx.location.href=next;}}};
    vm.runInNewContext(bootstrap,ctx);return {href:ctx.location.href,setup:ctx.window.__pg35AgentSetup};
}
function storage(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k),clear:()=>data.clear()};}
function stores(){globalThis.localStorage=storage();globalThis.sessionStorage=storage();}
function fakeUI(setup,reset=true){
    if(reset)stores();const ids=['pg34BridgeURL','pg34Token','pg35Remember','pg35IncludeToken','pg35AccessStatus','pg35CopyLink'];
    const fields=Object.fromEntries(ids.map(id=>[id,{value:'',checked:false,textContent:'',events:{},addEventListener(name,fn){this.events[name]=fn;}}]));
    globalThis.document={getElementById:id=>fields[id]};globalThis.window={__pg35AgentSetup:setup,prompt(){throw Error('unexpected fallback');}};
    globalThis.location={href:base+'?mode=agent'};const copied=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async value=>copied.push(value)}}});
    const controller={agentStatus(){},agentReady:true};ScannerController.prototype.initAgentAccess.call(controller);
    return {fields,copied,controller};
}
test('both default addresses and placeholder guards',()=>{
    assert.equal(AGENT_DEFAULT_URL,'https://google.com');for(const v of [undefined,null,'','  '])assert.equal(agentSavedURL(v),AGENT_DEFAULT_URL);
    assert.equal(agentSavedURL(exec),exec);assert.throws(()=>agentBridgeURL(AGENT_DEFAULT_URL));assert.throws(()=>agentExportURL(AGENT_DEFAULT_URL));
    assert.match(html,/<input id="pg34URL"[^>]*value="https:\/\/google\.com"/);assert.match(html,/<input id="pg34BridgeURL"[^>]*value="https:\/\/google\.com"/);
});
test('legacy query token is captured and immediately scrubbed; unrelated parameters remain',()=>{
    const u=new URL(base);u.searchParams.set('mode','agent');u.searchParams.set('exec',exec);u.searchParams.set('token',token);u.searchParams.set('keep','1');u.hash='anchor';
    const result=boot(u.href);assert.equal(result.setup.token,token);assert.equal(result.setup.exec,exec);assert.equal(result.setup.cleaned,true);
    const clean=new URL(result.href);assert.equal(clean.searchParams.has('token'),false);assert.equal(clean.searchParams.get('keep'),'1');assert.equal(clean.hash,'#anchor');
});
test('generated link has fragment-only secret; both token locations scrubbed',()=>{
    const link=agentShareURL(base+'?terminal=123456#old',exec,token);const u=new URL(link);
    assert.equal(u.searchParams.get('mode'),'agent');assert.equal(u.searchParams.get('exec'),exec);assert.equal(u.searchParams.has('terminal'),false);assert.equal(u.searchParams.has('token'),false);
    assert.equal(new URLSearchParams(u.hash.slice(1)).get('token'),token);u.searchParams.set('token','old');
    const result=boot(u.href);assert.equal(result.setup.token,token);assert.equal(new URL(result.href).hash,'');assert.equal(new URL(result.href).searchParams.has('token'),false);
    assert.equal(new URL(agentShareURL(base,exec)).hash,'');assert.equal(boot(base+'#token=abc').setup.token,'abc');
});
test('invalid endpoint cannot be shared or receive stored credentials',()=>{
    for(const url of ['https://evil.test/macros/s/x/exec','https://script.google.com:444/macros/s/x/exec','https://user@script.google.com/macros/s/x/exec','http://script.google.com/macros/s/x/exec','https://script.google.com/macros/s/x/dev'])assert.throws(()=>agentShareURL(base,url,token));
    assert.throws(()=>agentShareURL(base,exec,'short'));stores();assert.equal(persistAgentKey('https://evil.test',token,true),false);assert.equal(localStorage.getItem('pg35_agent_key'),null);
});
test('session key stays bound to endpoint; opt-in remembers and opt-out removes permanent copy',()=>{
    stores();assert.equal(persistAgentKey(exec,token),true);assert.deepEqual(loadAgentKey(exec),{token,remember:false});assert.equal(localStorage.getItem('pg35_agent_key'),null);assert.deepEqual(loadAgentKey(other),{token:'',remember:false});
    persistAgentKey(exec,token,true);sessionStorage.clear();assert.deepEqual(loadAgentKey(exec),{token,remember:true});persistAgentKey(exec,token,false);assert.equal(localStorage.getItem('pg35_agent_key'),null);assert.equal(loadAgentKey(exec).token,token);persistAgentKey(exec,'');assert.equal(loadAgentKey(exec).token,'');
});
test('controller consumes setup, saves exec, fills key, restores it in same session',()=>{
    let {fields}=fakeUI({exec,token,cleaned:true});assert.equal(fields.pg34BridgeURL.value,exec);assert.equal(fields.pg34Token.value,token);assert.equal(fields.pg35Remember.checked,false);assert.equal(JSON.parse(localStorage.getItem('pg34_bridge')),exec);assert.equal('__pg35AgentSetup' in window,false);assert.equal(localStorage.getItem('pg35_agent_key'),null);
    ({fields}=fakeUI(undefined,false));assert.equal(fields.pg34Token.value,token);fields.pg35Remember.checked=true;fields.pg35Remember.events.change();sessionStorage.clear();({fields}=fakeUI(undefined,false));assert.equal(fields.pg35Remember.checked,true);assert.equal(fields.pg34Token.value,token);fields.pg35Remember.checked=false;fields.pg35Remember.events.change();assert.equal(localStorage.getItem('pg35_agent_key'),null);
});
test('existing address is retained; invalid incoming exec cannot overwrite it or inject key',()=>{
    stores();localStorage.setItem('pg34_bridge',JSON.stringify(exec));const {fields}=fakeUI({exec:'https://evil.test/exec',token,cleaned:true},false);assert.equal(fields.pg34BridgeURL.value,exec);assert.equal(fields.pg34Token.value,'');assert.equal(JSON.parse(localStorage.getItem('pg34_bridge')),exec);assert.match(fields.pg35AccessStatus.textContent,/отклонён/);
});
test('manual endpoint change clears unrelated key and invalidates registry',()=>{
    const {fields,controller}=fakeUI({exec,token,cleaned:true});fields.pg34BridgeURL.value=other;fields.pg34BridgeURL.events.change();assert.equal(fields.pg34Token.value,'');assert.equal(controller.agentReady,false);assert.equal(JSON.parse(localStorage.getItem('pg34_bridge')),other);
});
test('copy button omits key by default; explicit inclusion uses fragment and resets opt-in',async()=>{
    const {fields,copied}=fakeUI({exec,token,cleaned:true});await fields.pg35CopyLink.events.click();assert.equal(copied[0],agentShareURL(base,exec));fields.pg35IncludeToken.checked=true;await fields.pg35CopyLink.events.click();assert.equal(copied[1],agentShareURL(base,exec,token));assert.equal(fields.pg35IncludeToken.checked,false);
});
test('history failure is surfaced, and bootstrap runs before resource loads',()=>{
    const result=boot(agentShareURL(base,exec,token),true);assert.equal(result.setup.cleaned,false);assert.equal(result.setup.token,token);assert.ok(html.indexOf('id="pg35AgentBootstrap"')<html.indexOf('<link rel="manifest"'));assert.match(html,/<meta name="referrer" content="no-referrer">/);
    const {fields}=fakeUI(result.setup);assert.match(fields.pg35AccessStatus.textContent,/Не удалось очистить URL/);
});
test('PWA retains all 83 paths, 547 original IDs; no duplicate IDs; versions match',()=>{
    const hash=values=>createHash('sha256').update(values.join('\n')).digest('hex');
    const assets=[...sw.match(/const ASSETS_TO_CACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
    assert.equal(assets.length,83);assert.equal(hash(assets),'c0dee86439372748f46eb6accab24e8b88df21574561d48ec898ef49b441ab55');
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size);const original=ids.filter(id=>!id.startsWith('pg35')).sort();assert.equal(original.length,547);assert.equal(hash(original),'15d8025a2c160b6b7b1cd2d391ea768b4e291001b23e76656b9edb2fe3868cbe');
    assert.match(sw,/const CACHE_NAME = 'pharmagate-pwa-v2026\.3\.5'/);assert.equal(APP_CONFIG.VERSION,'2026.3.5');
});
test('service worker strips query secret from intercepted navigation and never caches it',async()=>{
    let listener,requested,puts=0,matched;let offline=false;
    const context={URL,console,self:{location:{origin:'https://example.test'},addEventListener(name,fn){if(name==='fetch')listener=fn;}},fetch:async request=>{requested=request;if(offline)throw Error('offline');return {status:200,clone(){return this;}};},caches:{open:async()=>({put(){puts++;}}),match:async request=>{matched=request;return 'cached index';}},Response};
    vm.runInNewContext(sw,context);const u=new URL(base);u.searchParams.set('mode','agent');u.searchParams.set('token',token);let promise;
    const event={request:{url:u.href,method:'GET',mode:'navigate'},respondWith(p){promise=p;}};
    listener(event);await promise;assert.equal(new URL(requested).searchParams.has('token'),false);assert.equal(puts,0);
    offline=true;listener(event);assert.equal(await promise,'cached index');assert.equal(matched,'./index.html');
});
