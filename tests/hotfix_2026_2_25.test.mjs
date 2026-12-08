import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WebOSModule5, normalizeGlassOpacity, GLASS_OPACITY_MIN, GLASS_OPACITY_DEFAULT} from '../js/services/webos_module5.js';
import {APP_CONFIG} from '../js/engine/app_config.js';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');

test('safe opacity bounds and invalid values', () => {
    assert.equal(GLASS_OPACITY_MIN,.88);
    assert.equal(GLASS_OPACITY_DEFAULT,.96);
    for (const v of [.45,.72,-1,0,'0.5']) assert.equal(normalizeGlassOpacity(v),.88);
    for (const v of [1,2,'1.2']) assert.equal(normalizeGlassOpacity(v),1);
    for (const v of [undefined,null,NaN,Infinity,'NaN','',false,{}]) assert.equal(normalizeGlassOpacity(v),.96);
    for (const v of [.88,.92,.96,.97,1]) assert.equal(normalizeGlassOpacity(v),v);
});

test('restore legacy preferences, persist migration and synchronize both range outputs', () => {
    const oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
    const oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
    const storage=new Map([['pharmagate_m5_glass','0.45']]);
    const sliders=[{},{}], outputs=[{},{}], css=new Map();
    const fakeDoc={documentElement:{classList:{contains:()=>false},style:{setProperty:(k,v)=>css.set(k,v)}},body:{classList:{contains:()=>false,toggle:()=>{}}},querySelectorAll:s=>s==='[data-m5-glass]'?sliders:s==='[data-m5-glass-value]'?outputs:[]};
    try {
        Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}});
        Object.defineProperty(globalThis,'document',{configurable:true,value:fakeDoc});
        const app={crossPlatform:{},kernel:{getState:()=>({visual_fx:true,zen_focus:false})}};
        const hub=new WebOSModule5(app);
        assert.equal(hub.opacity,.88);
        hub.syncControls();
        assert.equal(storage.get('pharmagate_m5_glass'),'0.88');
        assert.equal(css.get('--m5-glass-opacity'),'0.88');
        assert.deepEqual(sliders.map(x=>x.value),['88','88']);
        assert.deepEqual(outputs.map(x=>x.textContent),['88%','88%']);
        hub.opacity=.96; hub.syncControls();
        assert.equal(storage.get('pharmagate_m5_glass'),'0.96');
        assert.deepEqual(outputs.map(x=>x.textContent),['96%','96%']);
        assert.equal(new WebOSModule5(app).opacity,.96);
        storage.delete('pharmagate_m5_glass');
        assert.equal(new WebOSModule5(app).opacity,.96);
        fakeDoc.documentElement.classList.contains=t=>t==='theme-pharma-light';
        assert.equal(new WebOSModule5(app).opacity,.97);
    } finally {
        for (const [k,d] of [['localStorage',oldStorage],['document',oldDocument]]) if(d) Object.defineProperty(globalThis,k,d); else delete globalThis[k];
    }
});

test('settings range and direct CSS alpha, solid fallback for no blur',()=>{
    const js=read('js/services/webos_module5.js'),themes=read('css/os_themes.css'),css=read('css/webos_theme.css');
    assert.match(js,/type="range" min="88" max="100" step="1" data-m5-glass/);
    assert.doesNotMatch(themes,/color-mix\([^\n]*--m5-glass-opacity/);
    assert.match(themes,/background: rgba\(var\(--os-window-rgb, 15, 23, 42\), clamp\(\.88, var\(--m5-glass-opacity/);
    assert.match(themes,/\.no-backdrop-blur, \.win-blur-none, \.kernel-visual-fx-off, \.zen-focus-mode/);
    assert.match(css,/--os-window-default-alpha: \.96/);
    assert.match(themes,/--os-window-default-alpha: \.97/);
    assert.match(css,/#desktopIconsLayer \{ z-index: 0 !important; \}/);
    assert.match(css,/#desktopGadgetsLayer, #desktopWidgetsLayer \{ z-index: 1 !important; \}/);
});

test('scanner panels, existing 377 IDs and stylesheet order preserved',()=>{
    const h=read('index.html');const ids=[...h.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert(ids.length>=377); assert.equal(new Set(ids).size,ids.length);
    for(const id of ['winScanner','m5ProductFields','m5CatalogStatus','m8CameraSelect','m8PhotoStart','m7ScannerFinance','desktopGadgetsLayer','desktopIconsLayer','winEditor']) assert(ids.includes(id),id);
    for(const c of ['m5-product-panel','m5-catalog-panel']) assert(h.includes(`class="m5-panel ${c}"`));
    assert(h.indexOf('href="./css/webos_theme.css"')<h.indexOf('href="./css/os_themes.css"'));
    assert(h.indexOf('href="./css/os_themes.css"')<h.indexOf('href="./css/tabulator_custom.css"'));
    assert.equal((h.match(/href="\.\/css\/os_themes\.css"/g)||[]).length,1);
});

test('PWA version and 69 existing resources, including local ZXing and Access',()=>{
    const sw=read('sw.js'); assert.equal(APP_CONFIG.VERSION,'2026.3.3');
    assert.match(sw,/const CACHE_NAME = 'pharmagate-pwa-v2026\.3\.3'/);
    const assets=[...sw.match(/const ASSETS_TO_CACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
    assert(assets.length>=69);assert.equal(new Set(assets).size,assets.length);
    for(const p of ['js/vendor/zxing.standalone.js','js/vendor/zxing-library.standalone.js','js/vendor/mdb-reader.standalone.js','js/vendor/buffer.standalone.js','js/services/print_forms_service.js','css/os_themes.css','css/webos_theme.css','js/services/webos_module5.js']) assert(assets.includes('./'+p),p);
});
