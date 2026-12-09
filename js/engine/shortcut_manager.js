const STORAGE_KEY = 'pharmagate_custom_hotkeys_v1';
const PROFILE_KEY='pg_shortcut_profiles_v2';
const SHELLS=['hub','app','modern-os','retro-os','tty-terminal'];
const currentShell=()=>{const v=globalThis.document?.body?.dataset.uiShell;return SHELLS.includes(v)?v:'hub';};
const comboKey=c=>`${!!c.ctrl}_${!!c.shift}_${!!c.alt}_${c.key}`;
const reserved=c=>c.ctrl&&c.key==='w'||c.ctrl&&!c.alt&&!c.shift&&c.key==='e'||c.ctrl&&c.alt&&/^[123]$/.test(c.key)||c.alt&&c.shift&&c.key==='z'||c.ctrl&&c.shift&&!c.alt&&c.key==='z';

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
    { id: 'close_window', category: 'Окна', title: 'Закрыть активное окно', why: 'Закрывает окно WebOS без закрытия вкладки браузера.', defaultCombo: { ctrl: false, shift: false, alt: true, key: 'w' } },
    ...['winScanner','winEditor','winReconcile','winFiles'].map((windowId,i)=>({id:'navigate_'+i,category:'Оболочка',title:['Сканкод','Накладная','Сверка','Файлы'][i],why:'Открывает рабочую карточку или вкладку по физической клавише.',shells:['hub','app'],windowId,defaultCombo:{ctrl:false,shift:false,alt:true,key:String(i+1)}})),
    ...['left','right','max'].map((zone,i)=>({id:'snap_'+zone,category:'Modern OS',title:['Окно слева','Окно справа','Развернуть окно'][i],why:'Aero Snap для активного рабочего окна.',shells:['modern-os'],zone,defaultCombo:{ctrl:false,shift:false,alt:true,key:['arrowleft','arrowright','arrowup'][i]}}))
];

export class ShortcutManager {
    constructor(app) {
        this.app = app;
        this.profiles = this._loadCustom();
        this.isCapturing = false;
        this._boundHandler = null;
    }

    get customCombos(){return this.profiles[currentShell()]??(this.profiles[currentShell()]={});}
    activeDefinitions(shell=currentShell()){return shell==='tty-terminal'?[]:DEFAULT_SHORTCUTS.filter(d=>!d.shells||d.shells.includes(shell));}
    _loadCustom(){let prior={},saved={};try{prior=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}')||{};saved=JSON.parse(localStorage.getItem(PROFILE_KEY)||'{}')||{};}catch{}const result={};for(const shell of SHELLS){const defs=this.activeDefinitions(shell),map=Object.create(null),raw=saved[shell]&&typeof saved[shell]==='object'?saved[shell]:prior;for(const d of defs){const c=raw?.[d.id];if(!c||typeof c.key!=='string'||!(/^[a-z0-9]$|^f(?:[1-9]|1[0-2])$|^arrow(?:left|right|up|down)$|^delete$|^insert$/.test(c.key))||reserved(c))continue;const candidate={ctrl:!!c.ctrl,alt:!!c.alt,shift:!!c.shift,key:c.key};if(!candidate.ctrl&&!candidate.alt&&!/^f\d+$/.test(candidate.key))continue;if(defs.some(other=>other.id!==d.id&&comboKey(map[other.id]||other.defaultCombo)===comboKey(candidate)))continue;map[d.id]=candidate;}result[shell]=map;}return result;}
    _saveCustom(){try{localStorage.setItem(PROFILE_KEY,JSON.stringify(this.profiles));}catch{}}

    static extractNormalizedKey(e) {
        if(CODE_TO_KEY[e.code])return CODE_TO_KEY[e.code];
        if(/^Arrow(Left|Right|Up|Down)$/.test(e.code||''))return e.code.toLowerCase();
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
        return this.activeDefinitions().map(item => {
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
        if(!this.activeDefinitions().some(d=>d.id===actionId)||!newCombo?.key||!(/^[a-z0-9]$|^f(?:[1-9]|1[0-2])$|^arrow(?:left|right|up|down)$|^delete$|^insert$/.test(newCombo.key))||(!newCombo.ctrl&&!newCombo.alt&&!/^f\d+$/.test(newCombo.key))||reserved(newCombo))return {ok:false,conflictTitle:'Системная или зарезервированная комбинация'};
        const normalized = comboKey(newCombo);
        for (const item of this.activeDefinitions()) {
            if (item.id === actionId) continue;
            const combo = this.getCombo(item.id);
            if (combo && comboKey(combo)===normalized || comboKey(item.defaultCombo)===normalized) {
                return { ok: false, conflictTitle: item.title };
            }
        }
        this.customCombos[actionId] = {ctrl:!!newCombo.ctrl,alt:!!newCombo.alt,shift:!!newCombo.shift,key:newCombo.key};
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
        this.profiles[currentShell()] = {};this._saveCustom();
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
            const shell=currentShell();const studio=this.app.studio;
            if(shell==='tty-terminal'&&e.code==='Escape'){e.preventDefault();e.stopImmediatePropagation();document.querySelector('dialog[open]')?.close();studio?.applyShell41(studio.lastGraphic41||'hub');return;}
            if (this.isCapturing||e.isComposing||e.repeat||e.getModifierState?.('AltGraph')) return;
            if(document.querySelector('dialog[open]')||document.querySelector('#columnMapperOverlay:not(.hidden)'))return;

            const isTextField = Boolean(e.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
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

            if(isTextField)return;
            if(shell==='tty-terminal'){if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&/^Digit[1-5]$/.test(e.code)){e.preventDefault();e.stopImmediatePropagation();studio?.ttySelect41(Number(e.code.slice(-1))-1);}return;}
            for (const item of this.activeDefinitions()) {
                const combo = this.getCombo(item.id);
                if (!this._matchesEvent(e, combo)) continue;
                if (isTextField && (item.id === 'undo' || item.id === 'redo') &&
                    !e.target.closest?.('#tabulatorGridContainer')) return;
                e.preventDefault();
                e.stopImmediatePropagation();
                if(item.windowId)this.app.openApp(item.windowId);else if(item.zone)this.app.windowEngine?.snapActive(item.zone);else handlers[item.id]?.();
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
