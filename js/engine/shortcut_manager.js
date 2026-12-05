const STORAGE_KEY = 'pharmagate_custom_hotkeys_v1';

const CODE_TO_KEY = {
    KeyA: 'a', KeyB: 'b', KeyC: 'c', KeyD: 'd', KeyE: 'e', KeyF: 'f', KeyG: 'g',
    KeyH: 'h', KeyI: 'i', KeyJ: 'j', KeyK: 'k', KeyL: 'l', KeyM: 'm', KeyN: 'n',
    KeyO: 'o', KeyP: 'p', KeyQ: 'q', KeyR: 'r', KeyS: 's', KeyT: 't', KeyU: 'u',
    KeyV: 'v', KeyW: 'w', KeyX: 'x', KeyY: 'y', KeyZ: 'z',
    Digit0: '0', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4',
    Digit5: '5', Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9'
};

export const DEFAULT_SHORTCUTS = [
    { id: 'undo', category: 'Редактирование', title: 'Отменить последнее действие (Undo)', why: 'Возвращает случайно удалённые строки, сбитую цену или ошибочную правку.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'z' } },
    { id: 'redo', category: 'Редактирование', title: 'Повторить отменённое действие (Redo)', why: 'Возвращает действие обратно после отмены.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'y' } },
    { id: 'auto_repair', category: 'Контроль и ФЛК', title: 'Авто-Ремонт ФЛК', why: 'Исправляет числа, НДС, артикулы, ГТД и другие проверяемые поля перед отправкой.', defaultCombo: { ctrl: false, shift: false, alt: false, key: 'f5' } },
    { id: 'open_file', category: 'Файлы', title: 'Открыть файл', why: 'Открывает выбор DBF, Excel, XML, CSV или Access.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'o' } },
    { id: 'save_file', category: 'Файлы', title: 'Сохранить DBF', why: 'Собирает и скачивает готовый документ в текущей кодировке.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 's' } },
    { id: 'new_wizard', category: 'Файлы', title: 'Создать накладную', why: 'Открывает мастер создания накладной с нуля.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'n' } },
    { id: 'create_price', category: 'Файлы', title: 'Создать прайс PRICE.DBF', why: 'Открывает пустой прайс-лист с эталонной структурой.', defaultCombo: { ctrl: true, shift: true, alt: false, key: 'p' } },
    { id: 'search_grid', category: 'Навигация', title: 'Поиск в таблице', why: 'Переводит курсор в поиск по артикулу, названию, серии и штрихкоду.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'f' } },
    { id: 'spotlight', category: 'Навигация', title: 'Командная палитра Spotlight', why: 'Быстрый поиск окон, программ и системных команд.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'k' } },
    { id: 'open_guide', category: 'Справка', title: 'Открыть Гид', why: 'Открывает пошаговую справку и обучающие песочницы.', defaultCombo: { ctrl: false, shift: false, alt: false, key: 'f1' } },
    { id: 'fullscreen', category: 'Окна', title: 'Полноэкранный режим', why: 'Убирает рамки браузера и освобождает место для таблицы.', defaultCombo: { ctrl: false, shift: false, alt: false, key: 'f11' } },
    { id: 'minimize_window', category: 'Окна', title: 'Свернуть активное окно', why: 'Скрывает текущее окно на панель задач WebOS.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'm' } },
    { id: 'close_window', category: 'Окна', title: 'Закрыть активное окно', why: 'Закрывает окно WebOS без закрытия вкладки браузера.', defaultCombo: { ctrl: true, shift: false, alt: false, key: 'w' } }
];

export class ShortcutManager {
    constructor(app) {
        this.app = app;
        this.customCombos = this._loadCustom();
        this.isCapturing = false;
        this._boundHandler = null;
    }

    _loadCustom() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
        catch (e) { return {}; }
    }

    _saveCustom() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.customCombos)); }
        catch (e) {}
    }

    static extractNormalizedKey(e) {
        const rawKey = (e.key || '').toLowerCase();
        if (/^[a-z0-9]$/.test(rawKey) || /^f\d{1,2}$/.test(rawKey) ||
            rawKey === 'escape' || rawKey === 'delete' || rawKey === 'insert') return rawKey;
        if (CODE_TO_KEY[e.code]) return CODE_TO_KEY[e.code];
        return rawKey;
    }

    static formatCombo(combo, isMac = false) {
        if (!combo?.key) return 'Не назначено';
        const parts = [];
        if (combo.ctrl) parts.push(isMac ? '⌘' : 'Ctrl');
        if (combo.alt) parts.push(isMac ? '⌥' : 'Alt');
        if (combo.shift) parts.push(isMac ? '⇧' : 'Shift');
        parts.push(combo.key.toUpperCase());
        return parts.join(isMac ? '' : '+');
    }

    getCombo(actionId) {
        const def = DEFAULT_SHORTCUTS.find(item => item.id === actionId);
        return this.customCombos[actionId] || def?.defaultCombo || null;
    }

    getAll() {
        const isMac = this.app.crossPlatform?.getEffectiveOs?.() === 'macos';
        return DEFAULT_SHORTCUTS.map(item => {
            const combo = this.getCombo(item.id);
            return {
                ...item,
                combo,
                formatted: ShortcutManager.formatCombo(combo, isMac),
                isCustom: Boolean(this.customCombos[item.id])
            };
        });
    }

    setCombo(actionId, newCombo) {
        const normalized = `${!!newCombo.ctrl}_${!!newCombo.shift}_${!!newCombo.alt}_${newCombo.key}`;
        for (const item of DEFAULT_SHORTCUTS) {
            if (item.id === actionId) continue;
            const combo = this.getCombo(item.id);
            if (combo && `${!!combo.ctrl}_${!!combo.shift}_${!!combo.alt}_${combo.key}` === normalized) {
                return { ok: false, conflictTitle: item.title };
            }
        }
        this.customCombos[actionId] = newCombo;
        this._saveCustom();
        this.syncUiBadges();
        return { ok: true };
    }

    resetCombo(actionId) {
        delete this.customCombos[actionId];
        this._saveCustom();
        this.syncUiBadges();
    }

    resetAll() {
        this.customCombos = {};
        localStorage.removeItem(STORAGE_KEY);
        this.syncUiBadges();
    }

    syncUiBadges() {
        const isMac = this.app.crossPlatform?.getEffectiveOs?.() === 'macos';
        const fmt = id => ShortcutManager.formatCombo(this.getCombo(id), isMac);
        const map = {
            kbdOpenHint: fmt('open_file'),
            kbdSaveHint: fmt('save_file'),
            kbdSpotlightHint: fmt('spotlight'),
            kbdUndoHint: fmt('undo'),
            kbdRedoHint: fmt('redo')
        };
        Object.entries(map).forEach(([id, text]) => {
            const element = document.getElementById(id);
            if (element) element.innerText = text;
        });
        if (this.app._guideRendered && this.app.guideService?.activeTab === 'cheatsheet') {
            this.app.guideService.renderCheatsheet();
        }
    }

    _matchesEvent(e, combo) {
        if (!combo?.key) return false;
        if (Boolean(combo.ctrl) !== Boolean(e.ctrlKey || e.metaKey)) return false;
        if (Boolean(combo.shift) !== Boolean(e.shiftKey)) return false;
        if (Boolean(combo.alt) !== Boolean(e.altKey)) return false;
        return ShortcutManager.extractNormalizedKey(e) === combo.key.toLowerCase();
    }

    bindGlobalListener(handlers) {
        if (this._boundHandler) window.removeEventListener('keydown', this._boundHandler, true);
        this._boundHandler = e => {
            if (this.isCapturing) return;

            const isTextField = Boolean(e.target.closest?.('input, textarea, select, [contenteditable="true"]'));
            if (e.key === 'Escape') {
                const palette = document.getElementById('commandPaletteModal');
                if (palette && !palette.classList.contains('hidden')) {
                    this.app.crossPlatform?.closeCommandPalette();
                    return;
                }
                const startMenu = document.getElementById('startMenu');
                if (startMenu?.style.display === 'flex') {
                    this.app.toggleStartMenu();
                    return;
                }
            }

            for (const item of DEFAULT_SHORTCUTS) {
                const combo = this.getCombo(item.id);
                if (!this._matchesEvent(e, combo)) continue;
                if (isTextField && (item.id === 'undo' || item.id === 'redo') &&
                    !e.target.closest?.('#tabulatorGridContainer')) return;
                e.preventDefault();
                e.stopPropagation();
                handlers[item.id]?.();
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.shiftKey &&
                ShortcutManager.extractNormalizedKey(e) === 'z' &&
                (!isTextField || e.target.closest?.('#tabulatorGridContainer'))) {
                e.preventDefault();
                e.stopPropagation();
                handlers.redo?.();
            }
        };
        window.addEventListener('keydown', this._boundHandler, true);
        this.syncUiBadges();
    }
}
