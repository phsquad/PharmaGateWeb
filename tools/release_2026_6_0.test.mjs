import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {APP_CONFIG} from '../js/engine/app_config.js';
import {GoogleAgentSheets,summarizeCloudRows42} from '../js/services/scanner_catalog.js';
import {ReconcilerService} from '../js/services/reconciler_service.js';
import {agentIndex,planAgentInput,dailyVisits} from '../js/domain/scanner_engine.js';
import {invoiceTables} from '../js/ui/studio_release.js';
const root=new URL('../',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');
const digest=items=>createHash('sha256').update(items.join('\n')).digest('hex');
test('6.0 | DOM and offline upgrade',()=>{
 const ids=Array.from(read('index.html').matchAll(/\sid="([^"]+)"/g),m=>m[1]);
 assert.equal(ids.length,692);
 assert.equal(digest(ids),'27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11');
 const paths=Array.from(read('sw.js').split('];')[0].matchAll(/'(\.\/[^']*)'/g),m=>m[1]);
 assert.equal(paths.length,87);
 assert.equal(digest(paths.filter(x=>x!=='./js/ui/studio_release.js')),'6033dea4a89d8f38731559731b1783c68d7a9163b2036c3319f7c673c26dd59d');
 assert.ok(paths.every(x=>existsSync(new URL(x,root))));
 assert.equal(APP_CONFIG.version,'2026.6.0');
 assert.ok(read('sw.js').includes('pharmagate-pwa-v'+APP_CONFIG.version));
});
test('6.0 | EAN conflicts require review even for the same supplier code',()=>{
 const row={NAME:'Препарат 10 мг',QNT:3,PRICE:100,CODEPST:'111',EAN13:'123'};
 for(const candidate of [{NAME:'Препарат 10 мг №5'},{NAME:'Другое',MNN:'Тест'}]){
 const r=ReconcilerService.reconcile([{...row,MNN:'Тест'}],[{...row,...candidate,EAN13:'222'}]);
 assert.equal(r.fulfilledUnits,0);
 assert.equal(r.otkazRecords[0].QNT,3);
 assert.ok(r.discrepancies.some(x=>x.badge.includes('пересорт')));
 }
});
test('6.0 | range omits registry and pending, check never writes',()=>{
 const registry=agentIndex([{Номер:'2541-2544'}]);
 const options={registry,ready:true,rows:[{Номер:'2545'}],visit:{agent:'A',doctor:'B',drug:'C',bonus:'10'}};
 assert.equal(planAgentInput('2541-2560',options).added.length,15);
 assert.equal(planAgentInput('2541-2560',{...options,action:'check'}).added.length,0);
});
test('6.0 | daily bonus is per row and excludes synced duplicates',()=>{
 const r={Агент:'А',ФИО:'Иван',Дата:'2026-12-12',Бонус:25,Номер:'11-13'};
 const day=dailyVisits([r,{...r,Агент:'Б',Номер:'14'}],[r,{...r,Дата:'2026-12-11',Номер:'15'}],'А',new Date(2026,11,12));
 assert.equal(day.doctors,1);
 assert.equal(summarizeCloudRows42(day.rows).bonus,25);
 assert.equal(summarizeCloudRows42(day.rows).unique,3);
});
test('6.0 | selected detail rows and invoice totals',()=>{
 const a={records:[{SUMSTR:'15,50'},{QNT:2,PRICE2:5}],driver:{id:'nakl'},studio:{},_collectDocumentIssues:()=>[]};
 assert.equal(invoiceTables(a,false)[0].rows[0][4],25.5);
 assert.equal(invoiceTables(a,true)[1].rows.length,2);
 a.studio.editorDemo=true;assert.throws(()=>invoiceTables(a,true));
});
test('6.0 | Sheets atomic creation, append, header guard, restore with no writes',async t=>{
 const old=globalThis.google;
 t.after(()=>{globalThis.google=old;});
 globalThis.google={accounts:{oauth2:{initTokenClient:({callback,scope})=>({requestAccessToken:()=>callback({scope,access_token:'dummy',expires_in:3600})})}}};
 const writes=[];
 const client=new GoogleAgentSheets({fetcher:async(url,init)=>{
   assert.equal(new URL(url).origin,'https://sheets.googleapis.com');
   if(init.body)writes.push(JSON.parse(init.body));
   return Response.json(url.includes('/values/')?{values:[['Дата','Данные'],['today','copy']]}:{sheets:[{properties:{title:'Копия',sheetId:0}}]});
 }});
 await client.authorize();
 const existing={title:'Копия',header:['Дата','Данные'],rows:[['now','=1']]};
 await client.studioSheets('test',[existing,{...existing,title:'Новая'}]);
 assert.equal(writes.length,1);
 const [append,add,next]=writes[0].requests;
 assert.equal(append.appendCells.rows.length,1);
 assert.equal(append.appendCells.rows[0].values[1].userEnteredValue.stringValue,'=1');
 assert.equal(add.addSheet.properties.sheetId,next.appendCells.sheetId);
 assert.equal(next.appendCells.rows.length,2);
 assert.equal(await client.studioSheets('test',[existing],true),'copy');
 await assert.rejects(client.studioSheets('test',[{...existing,header:['Другой']}]));
 assert.equal(writes.length,1);
 client.clear();
 await assert.rejects(client.studioSheets('test',[existing]));
});
