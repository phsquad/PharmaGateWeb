import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SubsystemKernel, KERNEL_STORAGE_KEY, KERNEL_PRESETS, KERNEL_PRESET_LABELS } from '../js/engine/subsystem_kernel.js';

const createStorage = (seed = {}) => {
    const data = new Map(Object.entries(seed));
    return { writes: 0, getItem: key => data.get(key) ?? null,
        setItem(key, value) { this.writes++; data.set(key, String(value)); } };
};

function loadClass(relativePath, className, globals = {}) {
    // Тестируем реальные методы файла без подключения отсутствующих vendor-зависимостей.
    let source = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
    source = source.replace(/^import [^\n]*;\n/gm, '').replace(`export class ${className}`, `class ${className}`);
    if (className === 'PharmaGateWebOS') source = source.split('// Запуск WebOS при полной загрузке DOM-дерева')[0];
    const context = vm.createContext({ console, structuredClone, ...globals });
    return vm.runInContext(`${source}\n${className}`, context);
}

const createDocument = () => {
    const classes = new Set();
    const classList = {
        toggle(name, flag) { if (flag) classes.add(name); else classes.delete(name); },
        contains(name) { return classes.has(name); }
    };
    return { body: { classList }, documentElement: { classList: { ...classList } },
        hidden: false, getElementById() { return null; }, querySelectorAll() { return []; } };
};

function timers() {
    let next = 0;
    const intervals = new Map(), timeouts = new Map();
    return { intervals, timeouts,
        setInterval(fn, delay) { intervals.set(++next, { fn, delay }); return next; },
        clearInterval(id) { intervals.delete(id); },
        setTimeout(fn, delay) { timeouts.set(++next, { fn, delay }); return next; },
        clearTimeout(id) { timeouts.delete(id); } };
}

test('kernel: миграция, whitelist, сохранение, независимость, отписка', () => {
    const storage = createStorage({ pharmagate_lite_mode: 'true', pharmagate_sound_fx: 'true', pharmagate_opt_flk_mode: 'manual' });
    const kernel = new SubsystemKernel({ storage });
    assert.equal(kernel.getState().visual_fx, false);
    assert.equal(kernel.getState().audio_synth, true);
    assert.equal(kernel.getState().flk_live, 'manual');
    assert.equal(kernel.getState().auto_save, true);
    assert.equal(Object.keys(kernel.getState()).length, 7);
    const calls = [];
    const unsubscribe = kernel.subscribe((next, prev, change) => calls.push({ next, prev, change }));
    const before = kernel.getState();
    kernel.setDriver('dock_bar', false);
    assert.deepEqual(kernel.getState(), { ...before, dock_bar: false });
    assert.deepEqual(calls[0].change.changed, ['dock_bar']);
    assert.throws(() => kernel.setDriver('flk_live', true), TypeError);
    assert.throws(() => kernel.setDriver('auto_save', 'false'), TypeError);
    assert.throws(() => kernel.setDriver('__proto__', true), RangeError);
    assert.throws(() => kernel.applyPreset('unknown'), RangeError);
    kernel.setDriver('dock_bar', false);
    assert.equal(calls.length, 1);
    unsubscribe();
    kernel.toggleDriver('dock_bar');
    assert.equal(calls.length, 1);
    assert.equal(kernel.getState().dock_bar, true);
    assert.deepEqual(new SubsystemKernel({ storage }).getState(), kernel.getState());
    assert.ok(Object.isFrozen(kernel.getState()));
});

test('kernel: четыре атомарных пресета, цикл ФЛК, сохранение за одно изменение', () => {
    const storage = createStorage();
    const kernel = new SubsystemKernel({ storage });
    const events = [];
    kernel.subscribe((next, prev, change) => {
        events.push({ next, change, persisted: JSON.parse(storage.getItem(KERNEL_STORAGE_KEY)) });
    });
    for (const [name, expected] of Object.entries(KERNEL_PRESETS)) {
        const writes = storage.writes;
        kernel.applyPreset(name);
        assert.deepEqual(kernel.getState(), expected);
        assert.equal(kernel.getPresetName(), name);
        assert.equal(storage.writes, writes + 1);
    }
    assert.equal(events.length, 4);
    for (const { next, change, persisted } of events) {
        assert.deepEqual(persisted, next);
        assert.ok(Object.isFrozen(next));
        assert.ok(Object.isFrozen(change.changed));
    }
    for (const expected of ['debounce', 'manual', 'realtime']) {
        kernel.toggleDriver('flk_live');
        assert.equal(kernel.getState().flk_live, expected);
    }
});

test('kernel: повреждённый JSON и частично невалидное состояние', () => {
    const broken = new SubsystemKernel({ storage: createStorage({ [KERNEL_STORAGE_KEY]: '{oops' }) });
    assert.deepEqual(broken.getState(), KERNEL_PRESETS.balance);
    const partial = new SubsystemKernel({ storage: createStorage({ [KERNEL_STORAGE_KEY]: JSON.stringify({ flk_live: 'wrong', dock_bar: false, audio_synth: 1, extra: true }) }) });
    assert.deepEqual(partial.getState(), { ...KERNEL_PRESETS.balance, dock_bar: false });
    const volatile = new SubsystemKernel({ storage: null });
    volatile.applyPreset('zen');
    assert.deepEqual(volatile.getState(), KERNEL_PRESETS.zen);
});

test('kernel: ошибки подписчиков изолированы, вложенные изменения упорядочены', () => {
    const kernel = new SubsystemKernel({ storage: null });
    const log = [];
    const originalError = console.error;
    console.error = () => {};
    try {
        kernel.subscribe(() => { throw new Error('test'); });
        kernel.subscribe((state, _, change) => { if (change.driver === 'dock_bar') kernel.setDriver('audio_synth', true); });
        kernel.subscribe((state, _, change) => log.push(change.driver));
        kernel.setDriver('dock_bar', false);
        assert.deepEqual(log, ['dock_bar', 'audio_synth']);
        assert.equal(kernel.getState().audio_synth, true);
    } finally { console.error = originalError; }
});

test('hub: применение подсистем, совместимость с Lite Mode и аппаратными пресетами, закрытие AudioContext', async () => {
    const storage = createStorage();
    const kernel = new SubsystemKernel({ storage });
    const document = createDocument();
    const Hub = loadClass('../js/services/cross_platform_hub.js', 'CrossPlatformHub', {
        localStorage: storage, document, KERNEL_PRESETS, KERNEL_PRESET_LABELS,
        requestAnimationFrame: fn => fn(), navigator: { userAgent: 'Linux', platform: 'Linux' }
    });
    const opened = [];
    const hub = new Hub({ kernel, openApp: id => opened.push(id), _showToast() {}, _redrawWindowContents() {} });
    hub._updateClockTick = () => {};
    hub._applyKernelState(kernel.getState());
    kernel.subscribe((...args) => hub._applyKernelState(...args));
    kernel.setDriver('dock_bar', false);
    assert.ok(document.body.classList.contains('kernel-dock-bar-off'));
    assert.ok(!document.body.classList.contains('kernel-desktop-shell-off'));
    kernel.setDriver('visual_fx', false);
    assert.ok(document.body.classList.contains('no-backdrop-blur'));
    assert.ok(document.body.classList.contains('no-animations'));
    assert.ok(document.body.classList.contains('no-box-shadows'));
    hub.setLiteMode(false, false);
    assert.equal(kernel.getState().visual_fx, true);
    assert.ok(!document.body.classList.contains('no-backdrop-blur'));
    hub.setDeviceProfile('workstation', false);
    assert.deepEqual(kernel.getState(), KERNEL_PRESETS.ultra);
    let closed = 0;
    hub.audioCtx = { state: 'running', close: async () => { closed++; } };
    hub.setDeviceProfile('zen', false);
    assert.equal(closed, 1);
    assert.equal(hub.audioCtx, null);
    assert.equal(hub.audioEnabled, false);
    assert.equal(hub.optFlkAuditMode, 'manual');
    assert.ok(document.body.classList.contains('zen-focus-mode'));
    assert.deepEqual(opened, ['winEditor']);
    kernel.setDriver('zen_focus', false);
    assert.ok(!document.body.classList.contains('zen-focus-mode'));
    assert.ok(document.body.classList.contains('kernel-dock-bar-off'));
    hub.setDeviceProfile('laptop', false);
    assert.deepEqual(kernel.getState(), KERNEL_PRESETS.balance);
    assert.ok(!document.body.classList.contains('kernel-dock-bar-off'));
});

function makeApp({ save, audit = () => [] } = {}) {
    const t = timers();
    const document = createDocument();
    const App = loadClass('../js/app.js', 'PharmaGateWebOS', { ...t, document,
        SessionCacheManager: { saveSessionSnapshot: save ?? (async () => 'saved') },
        FLKEngine: { validateDocument: audit, getActiveRules: () => [] },
        CommercialGuard: { inspect: () => [] }, console: { ...console, warn() {} } });
    const app = Object.create(App.prototype);
    Object.assign(app, { kernel: new SubsystemKernel({ storage: null }), driver: { enableFlk: true },
        schema: {}, records: [{ QNT: 1 }], metaHeader: { DOC: 'X' }, activeFileName: 'test.dbf',
        _sessionAutoSaveTimer: null, _sessionAutoSaveInFlight: false, _kernelRuntimeUnsubscribe: null,
        _isDirtySinceSnapshot: true, _flkDebounceTimer: null, _updateDocumentSummary() {} });
    app._bindKernelRuntime();
    return { app, t, document };
}

test('app: FLK debounce → manual отменяет очередь; realtime и force работают; прайс отменяет таймер', () => {
    let audits = 0;
    const { app, t } = makeApp({ audit: () => { audits++; return []; } });
    app._revalidateDocument();
    assert.equal(t.timeouts.size, 1);
    assert.equal([...t.timeouts.values()][0].delay, 800);
    app.kernel.setDriver('flk_live', 'manual');
    assert.equal(t.timeouts.size, 0);
    assert.equal(audits, 0);
    app._revalidateDocument(true);
    assert.equal(audits, 1);
    app.kernel.setDriver('flk_live', 'realtime');
    assert.equal(audits, 2);
    app.kernel.setDriver('flk_live', 'debounce');
    assert.equal(t.timeouts.size, 1);
    app.driver.enableFlk = false;
    app._revalidateDocument();
    assert.equal(t.timeouts.size, 0);
    assert.equal(audits, 2);
});

test('app: interval один, выключение/включение, сохранение изолированной копии, повтор при ошибке', async () => {
    let resolveSave, rejectSave, received;
    const { app, t, document } = makeApp({ save: (...args) => {
        received = args;
        return new Promise((resolve, reject) => { resolveSave = resolve; rejectSave = reject; });
    } });
    const tick = () => [...t.intervals.values()][0].fn();
    assert.equal(t.intervals.size, 1);
    assert.equal([...t.intervals.values()][0].delay, 60000);
    app._startSessionAutoSaver();
    app._bindKernelRuntime();
    assert.equal(t.intervals.size, 1);
    app.kernel.setDriver('auto_save', false);
    assert.equal(t.intervals.size, 0);
    app.kernel.setDriver('auto_save', true);
    assert.equal(t.intervals.size, 1);
    document.hidden = true;
    await tick();
    assert.equal(received, undefined);
    document.hidden = false;
    const first = tick();
    assert.equal(app._sessionAutoSaveInFlight, true);
    assert.equal(app._isDirtySinceSnapshot, false);
    app.records[0].QNT = 3;
    app._isDirtySinceSnapshot = true;
    assert.equal(received[2][0].QNT, 1);
    await tick(); // не создаёт параллельную запись
    app.kernel.setDriver('auto_save', false);
    assert.equal(t.intervals.size, 0);
    resolveSave('saved');
    await first;
    assert.equal(app._isDirtySinceSnapshot, true);
    app.kernel.setDriver('auto_save', true);
    const second = tick();
    rejectSave(new Error('IndexedDB unavailable'));
    await second;
    assert.equal(app._isDirtySinceSnapshot, true);
    assert.equal(app._sessionAutoSaveInFlight, false);
    const third = tick();
    resolveSave('saved');
    await third;
    assert.equal(app._isDirtySinceSnapshot, false);
});

test('sw: версия, оба новых ресурса и отсутствие дублей в списке', () => {
    const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    const { name, assets } = vm.runInNewContext(`${source}\n({ name: CACHE_NAME, assets: ASSETS_TO_CACHE })`, { self: { addEventListener() {} } });
    assert.equal(name, 'pharmagate-pwa-v2026.2.17');
    assert.ok(assets.includes('./css/os_themes.css'));
    assert.ok(assets.includes('./js/engine/subsystem_kernel.js'));
    assert.equal(new Set(assets).size, assets.length);
});
