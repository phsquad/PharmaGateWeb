import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { APP_CONFIG } from '../js/engine/app_config.js';
import { agentStore, ScannerCatalog } from '../js/services/scanner_catalog.js';
import { nearbyNumbers } from '../js/ui/context_menu.js';
import { readGeometry } from '../js/ui/shell_geometry.js';
import { ScannerTabGuard, draftRevisionKey } from '../js/ui/scanner_tab_guard.js';
import { expiryRows, priceRows } from '../js/ui/studio_workbench.js';
import { GridController } from '../js/ui/grid_controller.js';

const root=new URL('../',import.meta.url);
const file=name=>readFileSync(new URL(name,root),'utf8');

test('2026.9.0 maintains the DOM and precaches every application script locally',()=>{
    const index=file('index.html'),sw=file('sw.js');
    const ids=[...index.matchAll(/\bid=["']([^"']+)["']/g)].map(m=>m[1]);
    const paths=[...sw.split('];',1)[0].matchAll(/'\.\/([^']*)'/g)].map(m=>m[1]);
    assert.equal(ids.length,692);
    assert.equal(new Set(ids).size,692);
    assert.equal(createHash('sha256').update(ids.join('\n')).digest('hex'),
        '27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11');
    assert.equal(paths.length,107);
    assert.equal(new Set(paths).size,paths.length);
    assert.equal(createHash('sha256').update(paths.slice(0,91).join('\n')).digest('hex'),
        '7aaabbb84355f588662b4af9b57579b0bc4069bb92a52548fd3a6d8bdc56a13b');
    for(const dir of ['js/','js/ui/','js/services/','js/engine/','js/domain/','js/workers/']){
        for(const entry of readdirSync(new URL(dir,root),{withFileTypes:true}))
            if(entry.isFile()&&entry.name.endsWith('.js')) assert.ok(paths.includes(dir+entry.name),dir+entry.name);
    }
    for(const path of paths)assert.ok(existsSync(new URL(path,root)),path);
    assert.doesNotMatch(index,/<(?:script|link)\b[^>]+(?:src|href)=["']https?:/i);
    assert.match(APP_CONFIG.version,/^2026\.9\.\d+$/);
    assert.ok(sw.includes("CACHE_NAME = 'pharmagate-pwa-v" + APP_CONFIG.version + "'"));
});

test('Одновременная запись сохраняет одну ревизию, строки и владельца вместе',async()=>{
    let notices=0;
    const tabs=[new ScannerTabGuard(()=>notices++),new ScannerTabGuard(()=>notices++)];
    try{
        const values=[['first'],['second']];
        const results=await Promise.allSettled(tabs.map((tab,i)=>tab.save('pending',values[i],{owner:i})));
        const won=results.findIndex(r=>r.status==='fulfilled'),lost=1-won;
        assert.notEqual(won,-1);
        assert.equal(results[lost].status,'rejected');
        assert.equal(results[lost].reason.code,'PG_DRAFT_CONFLICT');
        assert.equal(notices>=1,true);
        assert.equal(tabs[lost].stale,true);
        assert.deepEqual(await agentStore(['pending','owner',draftRevisionKey]),[values[won],won,1]);
        tabs[lost].configure(1);
        await tabs[lost].save('pending',['next']);
        assert.deepEqual(await agentStore(['pending',draftRevisionKey]),[['next'],2]);
    }finally{tabs.forEach(tab=>tab.close());}
});

test('Соседние номера сохраняют ведущие нули и не округляют длинный номер',()=>{
    assert.deepEqual(nearbyNumbers('0002',5,1),['0000','0001','0002','0003']);
    assert.deepEqual(nearbyNumbers('170000000000000003',1,1),
        ['170000000000000002','170000000000000003','170000000000000004']);
    assert.deepEqual(nearbyNumbers('abc',5,5),[]);
});

test('Геометрия проверяет размеры и границы обоих разделителей',()=>{
    const getItem=()=>JSON.stringify({locked:true,splits:{hub:48,'settings:hub':35,'settings:app':96,no:40},windows:{
        hub:{winScanner:{left:1,top:2,width:800,height:500},winEditor:{left:1,top:2,width:-1,height:500}},misc:{}
    }});
    assert.deepEqual(readGeometry({getItem}),{locked:true,splits:{hub:48,'settings:hub':35},
        windows:{hub:{winScanner:{left:1,top:2,width:800,height:500}}}});
});

test('Календарь учитывает просрочку, цены исключают неоднозначный заказ',()=>{
    const rows=[{NAME:'В пределах',GDATE:'2027-01-03'},{NAME:'Истёк',GDATE:'12.12.2026'},
        {NAME:'Далеко',GDATE:'2027-02-04'},{NAME:'Неизвестен',GDATE:'1900-01-01'}];
    assert.deepEqual(expiryRows(rows,'2026-12-13',30).map(({name,delta})=>[name,delta]),[['Истёк',-1],['В пределах',21]]);
    assert.deepEqual(priceRows([{CODEPST:'a',PRICE2:'101,22'},{CODEPST:'b',PRICE2:8}],
        [{CODEPST:'a',PRICE:'100'},{CODEPST:'b',PRICE:2},{CODEPST:'b',PRICE:3}]),
        [{name:'a',actual:101.22,expected:100,difference:1.22}]);
});

test('Заполнение колонки сохраняет расчёты драйвера и один обратимый пакет правок',()=>{
    const grid=Object.create(GridController.prototype);
    grid.schema={fields:[{name:'QNT'}]};
    grid.records=[{QNT:1,SUMSTR:5},{QNT:2,SUMSTR:10}];
    grid.driver={onCellEdit:(_cell,row)=>({...row,SUMSTR:row.QNT*5})};
    let patch;
    grid._replaceView=()=>{};
    grid._notifyChange=value=>{patch=value;};
    grid.applyContextEdit([1],{QNT:3,unknown:1},'Заполнение QNT');
    assert.deepEqual(grid.records,[{QNT:1,SUMSTR:5},{QNT:3,SUMSTR:15}]);
    assert.deepEqual(patch,{type:'BATCH_DIFF',label:'Заполнение QNT',
        diffs:[{index:1,oldFields:{QNT:2,SUMSTR:10},newFields:{QNT:3,SUMSTR:15}}]});
});

test('Закрытие Сканкода отменяет запрос провайдера и исключает запись в кэш',async()=>{
    let started,aborted=false;
    const ready=new Promise(resolve=>{started=resolve;});
    const catalog=new ScannerCatalog({
        store:{get:async()=>null,put:async()=>assert.fail('Отменённый ответ попал в кэш')},
        fetcher:async()=>assert.fail('Провайдер имитируется'),
        providers:[{name:'Локальный тест',lookup:(_code,_fetch,signal)=>new Promise((resolve,reject)=>{
            signal.addEventListener('abort',()=>{aborted=true;reject(signal.reason);},{once:true});
            started();
        })}]
    });
    const ctrl=new AbortController();
    const lookup=catalog.lookup({gtin:'09012345678908',key:'g:09012345678908'},{online:true,signal:ctrl.signal});
    await ready;
    ctrl.abort();
    await assert.rejects(lookup,{name:'AbortError'});
    assert.equal(aborted,true);
});
