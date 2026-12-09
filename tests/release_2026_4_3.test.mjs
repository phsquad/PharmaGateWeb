// 2026.4.3: isolated regression coverage, no external services or real user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {prepareAgentPaste,agentNumbers,previewAgentInput,planAgentInput,agentIndex,normalizeAgentQR} from '../js/domain/scanner_engine.js';
import {ScannerController} from '../js/ui/scanner_controller.js';
import {APP_CONFIG} from '../js/engine/app_config.js';
const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const hash=a=>createHash('sha256').update(a.join('\n')).digest('hex');
// Ordered hashes taken directly from 2026.4.2 ZIP, not derived from this release.
const idHash="27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11",pathHash="9b8be8495b9ceda546c391651de4462f093b8719e41a86f0c6c16c485d3171de";
const base='https://artromovia.ru';
const visit={agent:'Марина',doctor:'Иванов Иван',drug:'суприм',bonus:'2000',comments:''};
const row=n=>({'Дата':'2026-12-09','Препарат':'суприм','Кол-во':1,'Бонус':2000,'Номер':n,'Агент':'Марина','ФИО':'Иванов Иван','Комментарии':''});
function fixture(t,{value='',role='agent',mode='manual',action='write',terminal=null,start=value.length,end=start}={}){
    const nodes={m5ScanInput:{value,selectionStart:start,selectionEnd:end},pg39Preview:{hidden:false,dataset:{},textContent:''}};
    const old=Object.getOwnPropertyDescriptor(globalThis,'document');
    Object.defineProperty(globalThis,'document',{configurable:true,value:{getElementById:id=>nodes[id]}});
    t.after(()=>old?Object.defineProperty(globalThis,'document',old):delete globalThis.document);
    const controller=Object.create(ScannerController.prototype),calls=[];
    Object.assign(controller,{agentMode:role,agentInputMode:mode,agentAction:action,terminal,hideSuggestions(){},showAgentResult(...args){calls.push(['result',...args]);},focusAgentNumber(){calls.push(['focus']);},enqueue(...args){calls.push(['enqueue',...args]);}});
    const paste=raw=>{let prevented=false;const handled=controller.handleAgentPaste43({clipboardData:{getData:type=>type==='text/plain'?raw:''},preventDefault(){prevented=true;}});return {handled,prevented};};
    return {controller,nodes,calls,paste};
}
test('all 692 original DOM IDs and 84 ordered SW paths unchanged; version raised',()=>{
    const ids=[...file('index.html').matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map(m=>m[1]);
    assert.equal(ids.length,692);assert.equal(new Set(ids).size,692);assert.equal(hash(ids),idHash);
    const sw=file('sw.js'),paths=[...sw.match(/const ASSETS_TO_CACHE\s*=\s*\[[\s\S]*?\]/)[0].matchAll(/'([^']+)'/g)].map(m=>m[1]);
    assert.equal(paths.length,84);assert.equal(hash(paths),pathHash);assert.equal(APP_CONFIG.VERSION,'2026.4.3');assert.match(sw,/pharmagate-pwa-v2026\.4\.3/);
});
test('mixed paste excludes only homepage and keeps both valid numbers',()=>{
    const p=prepareAgentPaste(`2541\n${base}\n002542`);assert.deepEqual(p.numbers,['2541','2542']);assert.deepEqual(p.ignoredLines,[2]);assert.equal(p.blocked,false);assert.match(p.warning,/Строка 2:/);assert.deepEqual(agentNumbers(p.value),['2541','2542']);
});
test('physical line numbers survive CRLF, CR and blank lines',()=>{
    const p=prepareAgentPaste(`\r\n00234\r\n${base}\rC280826/2541\n\n${base}/catalog`);assert.deepEqual(p.ignoredLines,[3,6]);assert.match(p.warning,/Строки 3, 6:/);assert.deepEqual(agentNumbers(p.value),['234','2541']);
});
test('prefixes, ranges, separators and duplicate zero-padded numbers normalize together',()=>{
    const p=prepareAgentPaste(`C280826-02541\n2541–2543\n${base}\n№ 00254; 2543, 2544`);assert.deepEqual(p.numbers,['2541','2542','2543','254','2544']);assert.deepEqual(agentNumbers(p.value),p.numbers);
});
test('valid serial-bearing URLs are not discarded',()=>{
    const p=prepareAgentPaste(`${base}/C280826-02541\n${base}/?serial=002542\n${base}`);assert.deepEqual(p.numbers,['2541','2542']);assert.deepEqual(p.ignoredLines,[3]);
});
test('no valid number: keep the original homepage and block submission',()=>{
    const p=prepareAgentPaste(`${base}\n\n`);assert.equal(p.value,base);assert.equal(p.blocked,true);assert.deepEqual(p.ignoredLines,[]);assert.match(p.warning,/Строка 1:.*Введите номер/);
});
test('malformed explicit serial and ambiguous URL remain visible and blocked',()=>{
    const invalid=[`${base}/?id=abc`,`${base}/?id=1&serial=2`,`${base}/?id=1,2`,`${base}/1-201`];for(const u of invalid){const p=prepareAgentPaste(`2541\n${u}\n2542`);assert.equal(p.blocked,true,u);assert.deepEqual(p.invalidLines,[2]);assert.ok(p.value.includes(u));assert.deepEqual(p.numbers,['2541','2542']);}
});
test('unrelated malformed data is not silently discarded',()=>{
    const p=prepareAgentPaste(`2541\n${base}\nне номер\n2542`);assert.deepEqual(p.ignoredLines,[2]);assert.deepEqual(p.invalidLines,[3]);assert.equal(p.blocked,true);assert.ok(p.value.includes('не номер'));assert.ok(p.value.includes('2542'));
});
test('range and batch limits are maintained',()=>{
    const bad=prepareAgentPaste('1-201\n2541');assert.equal(bad.blocked,true);assert.ok(bad.value.includes('1-201'));assert.throws(()=>prepareAgentPaste('1-200\n201-400\n401-600\n601-800\n801-1000\n1001'),/максимум 1000/);assert.throws(()=>prepareAgentPaste('1'.repeat(200001)),/длинный список/);
});
test('strict registry parser remains unchanged (no silent removal of a URL)',()=>{
    assert.throws(()=>agentNumbers(`2541\n${base}\n2542`),/QR не содержит/);assert.throws(()=>normalizeAgentQR(base),e=>e.code==='AGENT_NUMBER_REQUIRED'&&e.reason==='missing');assert.throws(()=>normalizeAgentQR(`${base}/?id=1&serial=2`),e=>e.code==='AGENT_NUMBER_REQUIRED'&&e.reason==='ambiguous');
});
test('mixed clipboard input shows source line and count; explicit submit uses existing queue',t=>{
    const {controller,nodes,calls,paste}=fixture(t);assert.deepEqual(paste(`2541\n${base}\n002542`),{handled:true,prevented:true});assert.equal(calls.length,0);assert.equal(nodes.pg39Preview.dataset.state,'error');assert.match(nodes.pg39Preview.textContent,/Строка 2:.*2 шт\./);assert.deepEqual(agentNumbers(nodes.m5ScanInput.value),['2541','2542']);controller.submitScanInput();assert.deepEqual(calls,[['enqueue','2541; 2542','',false,false,true]]);assert.equal(nodes.m5ScanInput.value,'');assert.equal(nodes.pg39Preview.dataset.state,'idle');
});
test('existing text and selected replacement are preserved without concatenating serials',t=>{
    const {nodes,paste}=fixture(t,{value:'1000, 9999, 3000',start:6,end:10});paste(`2541\n${base}\n2542`);assert.deepEqual(agentNumbers(nodes.m5ScanInput.value),['1000','2541','2542','3000']);
});
test('bad URL with comma cannot slip through submit after paste',t=>{
    const {controller,nodes,calls,paste}=fixture(t);paste(`2541\n${base}/?id=1,2\n2542`);controller.submitScanInput();assert.equal(calls.some(c=>c[0]==='enqueue'),false);assert.match(calls[0][3],/Строка 2:/);assert.ok(nodes.m5ScanInput.value.includes('2542'));
});
test('notice becomes invalid on field edit and is not shown for a different list',t=>{
    const {controller,nodes,paste}=fixture(t);paste(`2541\n${base}\n2542`);nodes.m5ScanInput.value='3000';controller.renderAgentPreview();assert.equal(controller.agentPaste43,null);assert.equal(nodes.pg39Preview.dataset.state,'ok');assert.match(nodes.pg39Preview.textContent,/1 шт.*3000/);
});
test('QR input mode also exposes the multiline warning',t=>{
    const {nodes,paste}=fixture(t,{mode:'qr'});paste(`${base}\n2541`);assert.equal(nodes.pg39Preview.hidden,false);assert.match(nodes.pg39Preview.textContent,/Строка 1:/);
});
test('pharmacy and phone TSD write flow are untouched',t=>{
    const {controller,nodes,paste}=fixture(t,{role:'pharmacy',value:'old'});assert.deepEqual(paste(`2541\n${base}`),{handled:false,prevented:false});controller.agentMode='agent';controller.terminal={role:'phone'};assert.deepEqual(paste(`2541\n${base}`),{handled:false,prevented:false});assert.equal(nodes.m5ScanInput.value,'old');
});
test('QR teleport frames and ordinary single-line paste are untouched',t=>{
    const {paste}=fixture(t);assert.equal(paste('PGT1:abc\n123').handled,false);assert.equal(paste('2541').handled,false);
});
test('write and check-only use the existing registry and pending-deduplication planner',()=>{
    const p=prepareAgentPaste(`00234\n${base}\n2541\n2542`),pending=[row('2541')],registry=agentIndex([row('234')]);
    const checked=planAgentInput(p.value,{registry,rows:pending,ready:true,action:'check'});assert.equal(checked.rows,pending);assert.deepEqual(checked.added,[]);assert.equal(checked.found[0].number,'234');assert.deepEqual(checked.duplicates,['2541']);
    const write=planAgentInput(p.value,{registry,rows:pending,ready:true,action:'write',visit});assert.deepEqual(write.added,['2542']);assert.equal(pending.length,1);
    const unknown=planAgentInput(p.value,{registry:new Map(),rows:pending,ready:false,action:'write',visit});assert.deepEqual(unknown.added,[]);
});
test('large paste is rejected without replacing the existing field',t=>{
    const {nodes,paste}=fixture(t,{value:'2541'});paste('1'.repeat(200001)+'\n2');assert.equal(nodes.m5ScanInput.value,'2541');assert.match(nodes.pg39Preview.textContent,/длинный список/);
});
test('dark validation styles use requested colors and exclude light themes',()=>{
    const css=file('css/webos_theme.css');assert.match(css,/html:not\(\.theme-pharma-light\):not\(\.theme-retro-win95\) #winScanner :is\(#m5ScanStatus\.m5-expiry-critical,#pg39Preview\[data-state="error"\]\)\s*\{[^}]*background: rgba\(127, 29, 29, 0\.45\);[^}]*border: 1px solid rgba\(248, 113, 113, 0\.5\);[^}]*color: #fecaca;/s);
});
