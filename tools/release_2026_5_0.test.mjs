import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ReconcilerService as service} from '../js/services/reconciler_service.js';
import {APP_CONFIG} from '../js/engine/app_config.js';
import {effectiveDpi,resourcePolicy} from '../js/services/smart_habits_engine.js';
const root=new URL('../',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');
test('5.0 • 692 original static IDs in source order',()=>{
 const ids=Array.from(read('index.html').matchAll(/\sid="([^"]+)"/g),m=>m[1]);
 assert.equal(ids.length,692);
 assert.equal(new Set(ids).size,692);
 assert.equal(createHash('sha256').update(ids.join('\n')).digest('hex'),'27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11');
});
test('5.0 • offline package and PNG dimensions',()=>{
 const sw=read('sw.js');
 const assets=Array.from(sw.split('];')[0].matchAll(/'(\.\/[^']*)'/g),m=>m[1]);
 assert.equal(APP_CONFIG.VERSION,'2026.5.0');
 assert.ok(sw.includes("CACHE_NAME = 'pharmagate-pwa-v"+APP_CONFIG.VERSION+"'"));
 assert.equal(assets.length,86);assert.equal(new Set(assets).size,86);
 for(const path of assets)assert.ok(existsSync(new URL(path,root)),path);
 for(const size of [192,512]){
  const path='./icons/icon-'+size+'.png';
  assert.ok(assets.includes(path));
  const bytes=readFileSync(new URL(path,root));
  assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
 }
});
const row=(QNT,CODEPST='1')=>({QNT,CODEPST,PRICE:100});
for(const [name,order,delivery,positions,units] of [
 ['partial',[row(4)],[row(2)],0,50],
 ['empty',[],[],0,0],
 ['surplus and unrelated goods',[row(2),row(8,'2')],[row(9),row(12,'3')],50,20],
 ['split lots',[row(3)],[row(1),row(2)],100,100],
 ['fractional',[row(1.5)],[row(.5)],0,33.33],
 ['repeated order key',[row(1),row(3)],[row(2)],50,50]
])test('5.0 • '+name,()=>{
 const result=service.reconcile(order,delivery);
 assert.equal(result.fulfillmentRatePercent,positions);
 assert.equal(result.unitRatePercent,units);
});
test('5.0 • mobile DPI and eco profile',()=>{
 assert.equal(effectiveDpi('145',390),1);
 assert.equal(effectiveDpi('145',1440),1.45);
 assert.equal(resourcePolicy('modern-os','eco').effects,false);
});
