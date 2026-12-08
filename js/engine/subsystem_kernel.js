/**
 * js/engine/subsystem_kernel.js — единое ядро переключаемых подсистем WebOS.
 * Vanilla ES module, без DOM, сетевых запросов и сторонних зависимостей.
 * © 2026 Alexander Talents Agency.
 */
export const KERNEL_STORAGE_KEY = 'pharmagate_kernel_drivers';

export const KERNEL_PRESETS = Object.freeze({
    zen: Object.freeze({
        visual_fx: false, desktop_shell: false, dock_bar: false,
        audio_synth: false, flk_live: 'manual', auto_save: true, zen_focus: true
    }),
    turbo: Object.freeze({
        visual_fx: false, desktop_shell: false, dock_bar: true,
        audio_synth: false, flk_live: 'manual', auto_save: false, zen_focus: false
    }),
    balance: Object.freeze({
        visual_fx: true, desktop_shell: true, dock_bar: true,
        audio_synth: false, flk_live: 'debounce', auto_save: true, zen_focus: false
    }),
    ultra: Object.freeze({
        visual_fx: true, desktop_shell: true, dock_bar: true,
        audio_synth: true, flk_live: 'realtime', auto_save: true, zen_focus: false
    })
});

export const KERNEL_PRESET_LABELS = Object.freeze({
    zen: '🎯 Дзен / Только таблица',
    turbo: '⚡ Турбо / Слабый ПК и 2G',
    balance: '⚖️ Баланс',
    ultra: '💎 Ультра 4K / Retina'
});

const DEFAULT_STATE = KERNEL_PRESETS.balance;
const DRIVER_KEYS = Object.freeze(Object.keys(DEFAULT_STATE));
const FLK_MODES = Object.freeze(['realtime', 'debounce', 'manual']);
const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function isValidValue(name, value) {
    return name === 'flk_live' ? FLK_MODES.includes(value) : typeof value === 'boolean';
}

function getBrowserStorage() {
    try { return globalThis.localStorage; }
    catch (_) { return null; }
}

export class SubsystemKernel {
    #storage;
    #state;
    #listeners = new Set();
    #queue = [];
    #notifying = false;

    /** storage можно передать явно для тестов; null — режим без persistence. */
    constructor({ storage = getBrowserStorage() } = {}) {
        this.#storage = storage;
        this.#state = this.#loadState();
        this.#persist();
    }

    #read(key) {
        try { return this.#storage?.getItem(key) ?? null; }
        catch (_) { return null; }
    }

    #loadState() {
        const state = { ...DEFAULT_STATE };
        // Одноразовая миграция настроек предыдущей версии.
        const legacyLite = this.#read('pharmagate_lite_mode');
        const legacySound = this.#read('pharmagate_sound_fx');
        const legacyFlk = this.#read('pharmagate_opt_flk_mode');
        if (legacyLite === 'true' || legacyLite === 'false') state.visual_fx = legacyLite !== 'true';
        if (legacySound === 'true' || legacySound === 'false') state.audio_synth = legacySound === 'true';
        if (FLK_MODES.includes(legacyFlk)) state.flk_live = legacyFlk;
        try {
            const stored = JSON.parse(this.#read(KERNEL_STORAGE_KEY));
            if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
                for (const key of DRIVER_KEYS) {
                    if (owns(stored, key) && isValidValue(key, stored[key])) state[key] = stored[key];
                }
            }
        } catch (_) {
            // Некорректный JSON не блокирует загрузку приложения.
        }
        return Object.freeze(state);
    }

    #persist() {
        try {
            this.#storage?.setItem(KERNEL_STORAGE_KEY, JSON.stringify(this.#state));
        } catch (error) {
            console.warn('[SubsystemKernel] Настройки действуют в памяти; запись localStorage не удалась.', error);
        }
    }

    /** Независимая неизменяемая копия состояния. */
    getState() {
        return Object.freeze({ ...this.#state });
    }

    /** Возвращает название совпадающего пресета либо null (ручная настройка). */
    getPresetName() {
        return Object.keys(KERNEL_PRESETS).find(name =>
            DRIVER_KEYS.every(key => KERNEL_PRESETS[name][key] === this.#state[key])
        ) ?? null;
    }

    /** fn(nextState, previousState, change); возвращает функцию отписки. */
    subscribe(fn) {
        if (typeof fn !== 'function') throw new TypeError('subscribe(fn): ожидается функция');
        this.#listeners.add(fn);
        return () => this.#listeners.delete(fn);
    }

    #assertDriver(name) {
        if (!owns(DEFAULT_STATE, name)) throw new RangeError(`Неизвестный драйвер: ${String(name)}`);
    }

    setDriver(name, value) {
        this.#assertDriver(name);
        if (!isValidValue(name, value)) throw new TypeError(`Недопустимое значение драйвера ${name}: ${String(value)}`);
        return this.#commit({ [name]: value }, { type: 'driver', driver: name });
    }

    /** Для flk_live цикл: realtime → debounce → manual → realtime. */
    toggleDriver(name) {
        this.#assertDriver(name);
        const value = this.#state[name];
        return this.setDriver(name, name === 'flk_live'
            ? FLK_MODES[(FLK_MODES.indexOf(value) + 1) % FLK_MODES.length]
            : !value);
    }

    /** Все семь значений меняются атомарно, с одним сохранением и уведомлением. */
    applyPreset(name) {
        if (!owns(KERNEL_PRESETS, name)) throw new RangeError(`Неизвестный пресет: ${String(name)}`);
        return this.#commit(KERNEL_PRESETS[name], { type: 'preset', preset: name });
    }

    #commit(patch, metadata) {
        const previous = this.#state;
        const next = Object.freeze({ ...previous, ...patch });
        const changed = DRIVER_KEYS.filter(key => previous[key] !== next[key]);
        // Повторный выбор пресета — явное действие пользователя даже без изменения значений.
        if (!changed.length && metadata.type !== 'preset') return this.getState();
        this.#state = next;
        this.#persist();
        const change = Object.freeze({ ...metadata, changed: Object.freeze(changed) });
        this.#queue.push({ next, previous, change });
        if (!this.#notifying) {
            this.#notifying = true;
            try {
                while (this.#queue.length) {
                    const event = this.#queue.shift();
                    for (const listener of [...this.#listeners]) {
                        if (!this.#listeners.has(listener)) continue;
                        try { listener(event.next, event.previous, event.change); }
                        catch (error) { console.error('[SubsystemKernel] Ошибка подписчика:', error); }
                    }
                }
            } finally { this.#notifying = false; }
        }
        return this.getState();
    }
}
