import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_CONFIG } from '../js/engine/app_config.js';
import {
    exportPreferences, importPreferences, portablePreferences,
    readComplexity, readInclusive, readRole, writeInclusive, writeRole
} from '../js/services/smart_habits_engine.js';

const root=new URL('../',import.meta.url);
const file=name=>readFileSync(new URL(name,root),'utf8');
const sha=values=>createHash('sha256').update(values.join('\n')).digest('hex');
function storage(initial={}){
    const map=new Map(Object.entries(initial));
    return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value))};
}

test('Старые чистый и экспертный режимы открывают Обычный и Профи, Сотрудник сохраняется при перезагрузке',()=>{
    for(const [oldRole,role] of [['clean','basic'],['expert','pro']]){
        const settings=storage({pg_ui_complexity:oldRole});
        assert.equal(readRole(settings),role);
        assert.equal(settings.getItem('pg_ui_role'),null);
    }
    const settings=storage({pg_ui_complexity:'expert',pg_ui_role:'unknown'});
    assert.equal(readRole(settings),'pro');
    writeRole('staff',settings);
    assert.equal(readRole(settings),'staff');
    assert.equal(readComplexity(settings),'clean');
    writeRole('pro',settings);
    assert.equal(readComplexity(settings),'expert');
});

test('Роль и инклюзивность переносятся независимо, старый архив сохраняет локальную инклюзивность',()=>{
    const source=storage({pg_ui_complexity:'expert'});
    writeRole('staff',source);
    writeInclusive(true,source);
    const snapshot=exportPreferences(null,source);
    assert.equal(snapshot.role,'staff');
    assert.equal(snapshot.inclusive,true);
    assert.equal(snapshot.complexity,'clean');
    const target=storage();
    importPreferences(snapshot,null,target);
    assert.equal(readRole(target),'staff');
    assert.equal(readInclusive(target),true);
    importPreferences({version:1,complexity:'expert'},null,target);
    assert.equal(readRole(target),'pro');
    assert.equal(readInclusive(target),true);
    writeInclusive(false,target);
    assert.equal(readInclusive(target),false);
    assert.ok(!Object.hasOwn(portablePreferences({version:1,role:'fake',inclusive:'true'}),'inclusive'));
});

test('Порядок и значения 692 DOM ID и 91 пути кэша 2026.7.0 сохранены',()=>{
    const html=file('index.html');
    const ids=[...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match=>match[1]);
    const sw=file('sw.js');
    const urls=[...sw.split('];')[0].matchAll(/'\.\/([^']*)'/g)].map(match=>match[1]);
    assert.equal(new Set(ids).size,692);
    assert.equal(sha(ids),'27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11');
    assert.equal(new Set(urls).size,91);
    assert.equal(sha(urls),'7aaabbb84355f588662b4af9b57579b0bc4069bb92a52548fd3a6d8bdc56a13b');
    for(const name of urls.filter(Boolean)) assert.ok(readFileSync(new URL(name,root)).length);
    assert.equal(APP_CONFIG.version,'2026.8.1');
    assert.match(sw,/const CACHE_NAME = 'pharmagate-pwa-v2026\.8\.1'/);
    assert.doesNotMatch(html,/<(?:script|link)\b[^>]+(?:src|href)=["']https?:/i);
});
