import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {APP_CONFIG} from '../js/engine/app_config.js';
import {normalizeGlassOpacity} from '../js/services/webos_module5.js';
const root=new URL('../',import.meta.url);
const read=name=>readFileSync(new URL(name,root),'utf8');
const digest=items=>createHash('sha256').update(items.join('\n')).digest('hex');
test('5.1 | DOM identity and order',()=>{
 const ids=Array.from(read('index.html').matchAll(/\sid="([^"]+)"/g),m=>m[1]);
 assert.equal(ids.length,692);
 assert.equal(new Set(ids).size,692);
 assert.equal(digest(ids),'27f23a6b0bde72458ec51663de86538f26e826e441151e2781929236e5258f11');
});
test('5.1 | release and cache name',()=>{
 assert.equal(APP_CONFIG.version,'2026.5.1');
 assert.equal(APP_CONFIG.VERSION,APP_CONFIG.version);
 assert.ok(read('sw.js').includes("CACHE_NAME = 'pharmagate-pwa-v"+APP_CONFIG.version+"'"));
});
test('5.1 | offline resources in original order',()=>{
 const paths=Array.from(read('sw.js').split('];')[0].matchAll(/'(\.\/[^']*)'/g),m=>m[1]);
 assert.equal(paths.length,86);
 assert.equal(new Set(paths).size,86);
 assert.equal(digest(paths),'6033dea4a89d8f38731559731b1783c68d7a9163b2036c3319f7c673c26dd59d');
 for(const path of paths)assert.ok(existsSync(new URL(path,root)),path);
});
test('5.1 | valid glass range',()=>{
 assert.deepEqual([.2,.88,.92,.99,1,1.3].map(normalizeGlassOpacity),[.88,.88,.92,.99,1,1]);
});
test('5.1 | six palettes and five accent colors',()=>{
 const css=read('css/os_themes.css');
 for(const name of ['pharma-light','anthropic-warm','office-classic','obsidian-dark','nebula','matrix'])assert.ok(css.includes('[data-palette='+name+']'));
 for(const name of ['blue','emerald','amber','violet','coral'])assert.ok(css.includes('[data-accent='+name+']'));
});
