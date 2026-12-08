/**
 * js/app.js - Главный координатор и оконный менеджер PharmaGate AccessForge WebOS 2026.
 * 
 * ПОЛНОЦЕННЫЙ ЭНТЕРПРАЙЗ-РЕЛИЗ v2026.2.15 (Enterprise Core):
 * - Strategy / Plugin Registry: Накладные, Прайсы (PRICE.DBF), Отказы с полуавтоматическим переключением;
 * - 100% Client-Side WebAssembly / PWA Offline-First архитектура без внешних бэкендов;
 * - W3C Pointer Capture оконный менеджер: 8-позиционный ресайзинг, Aero Snap, 5 стратегий окон;
 * - Рабочий стол Fluent / Sonoma: перетаскивание ярлыков с сохранением координат в localStorage;
 * - Меню «Пуск» и macOS Finder с живым поиском и управлением DPI;
 * - EDI Grid View: виртуальная таблица Tabulator, O(1) аудит ФЛК, пакетный НДС и расчет ЖНВЛП;
 * - СУБД Mini-ERP на базе SQLite WASM и Студия каскадной сверки заказов;
 * - Инспектор изменений (Undo/Redo на разреженных дельта-патчах) и автосохранение IndexedDB (Gzip).
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { APP_CONFIG } from './engine/app_config.js';
import { SubsystemKernel } from './engine/subsystem_kernel.js';
import { schemaTemplate, byteMeter, enrichEanRow, parseWizardScan, wizardPrice } from './domain/editor_tools.js';
import { JNVLP_REGIONAL_REGISTRY } from './domain/jnvlp_regions.js';
import { getNaklSchema, FieldRule, ValidationIssue } from './domain/models.js';
import { FormatRegistry } from './domain/formats/format_registry.js';
import { ProfileManager } from './domain/network_profiles.js';
import { FLKEngine } from './domain/flk_engine.js';
import { CommercialGuard } from './domain/commercial_guard.js';
import { ActionInspectorEngine, ProposedAction } from './domain/action_inspector_engine.js';
import { AccessWasmDriver, AccessDatabaseError } from './services/access_wasm_driver.js';
import { accessFileName, accessText, selectAccessFormat, makeAccessDbf, makeAccessWorkbook } from './services/access_transfer.js';
import { UniversalImporter } from './services/universal_importer.js';
import { WebDBFEngine, DBFFieldDescriptor } from './engine/dbf_engine.js';
import { HistoryManager } from './engine/history_manager.js';
import { Torg12ExcelGenerator, UpdFns970Generator } from './services/export_service.js';
import { ReconcilerService } from './services/reconciler_service.js';
import { SQLiteWasmService, classifyConsoleSql } from './services/sqlite_wasm_service.js';
import { SessionCacheManager } from './services/session_cache.js';
import { DbfDoctorEngine } from './engine/dbf_doctor_engine.js';
import { EncodingGuard } from './engine/text_engine.js';
import { DateEngine } from './engine/date_engine.js';
import { PharmaMath, GS1BarcodeValidator } from './engine/pharma_math.js';
import { PharmaVocabulary, PharmacyBranch } from './domain/pharma_vocab.js';
import { KB_ARTICLES, KB_CATEGORIES } from './domain/knowledge_base_data.js';
import { GridController } from './ui/grid_controller.js';
import { CrossPlatformHub } from './services/cross_platform_hub.js';
import { GuideService } from './services/guide_service.js';
import { ContextMenuEngine } from './ui/context_menu.js';
import { ColumnMapperModal } from './ui/column_mapper_modal.js';
import { ShortcutManager } from './engine/shortcut_manager.js';

export class PharmaGateWebOS {
    constructor() {
        // Активный драйвер формата (Strategy Pattern)
        this.driver = FormatRegistry.getById('nakl');
        this.schema = this.driver.getSchema();
        this.records = [];
        this.issues = [];
        this.activeProfileKey = "neofarm";
        this.activeFileName = this.driver.defaultFileName || "Накладная_№407.dbf";
        this.metaHeader = {};
        this.activeEncoding = this.driver.defaultEncoding || "cp866";
        
        // Кроссплатформенный концентратор (macOS / Windows / Linux)
        this.crossPlatform = null;
        
        // Данные сверки заказа
        this.orderRecords = [];
        this.currentReconciliation = null;

        // Машина времени на разреженных патчах
        this.maxStackDepth = 50;
        this.history = new HistoryManager(this.maxStackDepth);
        this.importWorker = null;

        // Интерактивный гид и управление шорткатами
        this.guideService = new GuideService(this);
        this.shortcuts = new ShortcutManager(this);

        // Оконный менеджер и слои z-index
        this.topZIndex = 30;
        this.activeWindowStrategy = "cascade";
        this.windowStates = new Map();

        // База знаний
        this.kbArticles = Array.isArray(KB_ARTICLES) ? KB_ARTICLES : [];
        this.kbCategories = Array.isArray(KB_CATEGORIES) ? KB_CATEGORIES : ["Все категории"];
        this.activeKbCategory = "Все категории";

        // Виртуальные контроллеры Tabulator
        this.mainGrid = null;
        this.erpGrid = null;
        this.reconcilerGrid = null;

        // Настройки и аудит ФЛК ('realtime' | 'debounce' | 'manual')
        this.currentTheme = "dark";
        this.kernel = new SubsystemKernel();
        this.flkAuditMode = this.kernel.getState().flk_live;
        this._flkDebounceTimer = null;
        this._isDirtySinceSnapshot = false;
        this._sessionAutoSaveTimer = null;
        this._sessionAutoSaveInFlight = false;
        this._kernelRuntimeUnsubscribe = null;
        this._erpInitialized = false;
        this._kbRendered = false;
        this._guideRendered = false;
        this._resizeDebounceTimer = null;
    }

    /**
     * Главная точка инициализации WebOS
     */
    async init() {
        console.log(`%c[PharmaGate WebOS 2026] Запуск ${APP_CONFIG.DISPLAY_NAME} v${APP_CONFIG.VERSION}`, "color: #38bdf8; font-weight: bold; font-size: 14px;");

        // 1. Инициализация Service Worker (PWA Offline-First)
        this._initServiceWorker();

        // 2. Инициализация часов и системного трея
        this._initClock();

        // 3. Интерактивный рабочий стол: перетаскивание ярлыков с сохранением позиций
        this._initDraggableDesktopIcons();

        // 4. Оконный менеджер: W3C Pointer Capture, 8-позиционный ресайзер, Aero Snap
        this._initWindowManager();
        this._initAdaptiveViewportWatcher();

        // 5. Инициализация меню «Пуск»
        this._bindStartMenu();

        // 6. Инициализация основной таблицы Tabulator с текущим драйвером
        this.mainGrid = new GridController("#tabulatorGridContainer", {
            driver: this.driver,
            onEanLookup: (row, schema) => enrichEanRow(row, ean => SQLiteWasmService.lookupByEan13(ean), schema),
            onDataChanged: (updatedRecords, patch = null) => {
                if (patch) {
                    this.history.pushPatch(patch);
                    this._updateUndoCounter?.();
                }
                this.records = updatedRecords;
                this._isDirtySinceSnapshot = true;
                this._revalidateDocument();
                const schemaWindow = document.getElementById('winSchema');
                if (schemaWindow && !schemaWindow.classList.contains('minimized')) this._renderSchemaDesigner();
            },
            onSelectionChanged: (selectedRows) => {
                this._updateSelectionStatus(selectedRows);
            }
        });
        this.mainGrid.initGrid(this.schema, this.records, this.issues, this.driver);

        // 7. Инициализация СУБД Mini-ERP на базе SQLite WASM
        await this._initErpDatabase(false);

        // 8. Кроссплатформенный концентратор (Стили / DPI / Звук)
        this._applyLiquidGlassLayout();
        this.crossPlatform = new CrossPlatformHub(this);
        this.crossPlatform.init();

        // 9. Привязка рабочих окон и диалоговых модулей
        this._bindEditorActions();
        this._bindPriceMode();
        this._bindSchemaDesigner();
        this._bindReconciliation();
        this._bindKnowledgeBase();
        this._bindGuideWindow();
        this._bindCreateWizard();
        this._bindActionInspector();
        this._bindSettingsCenter();
        this._bindWindowStrategySelectors();

        // 10. Глобальные слушатели горячих клавиш, Drag & Drop и таймер автосохранения
        this._bindKeyboardShortcuts();
        this._bindDragAndDrop();
        this._bindKernelRuntime();

        // 11. Загрузка демонстрационного набора данных (Москва, чистый EAN-13)
        this._loadDemoData();

        // 12. Инициализация универсальных подсказок и контекстных меню
        this._initGlobalTooltips();
        this.contextMenu = new ContextMenuEngine(this);
        this.contextMenu.init();

        // 13. Проверка сохраненных аварийных снимков IndexedDB
        this._checkCrashRecoveryBanner();
    }

    _applyLiquidGlassLayout() {
        const tray = document.getElementById('systemTrayFlyout');
        if (tray && tray.parentElement !== document.body) document.body.appendChild(tray);
        if (!tray) {
            const newTray = document.createElement('div');
            newTray.id = 'systemTrayFlyout';
            newTray.className = 'hidden w-80 p-3.5 text-xs space-y-3 text-white shadow-2xl backdrop-blur-2xl bg-slate-900/90 rounded-2xl border border-white/10';
            newTray.innerHTML = `
                <div class="flex items-center justify-between pb-2 border-b border-white/10">
                    <span class="font-bold text-white flex items-center gap-1.5">🎛️ Среда и Шлюз</span>
                    <span class="text-[10px] text-slate-400 font-mono">PharmaGate OS</span>
                </div>
                <div class="flex items-center justify-between bg-slate-950/60 px-2.5 py-1.5 rounded-xl border border-white/10">
                    <span class="text-slate-300 text-[11px]">🎯 Аптечная сеть:</span>
                    <select id="profileSelect" class="bg-transparent text-emerald-400 font-bold text-xs focus:outline-none cursor-pointer">
                        <option value="neofarm">НЕО-ФАРМ</option>
                        <option value="rigla">Ригла</option>
                        <option value="katren">Катрен</option>
                        <option value="pharm366">36.6</option>
                        <option value="april">Апрель</option>
                        <option value="stolichki">АС «Столички»</option>
                        <option value="doctor_stoletov">Доктор Столетов / Самсон-Фарма</option>
                        <option value="universal_1251">Win-1251</option>
                    </select>
                </div>
                <div class="grid grid-cols-3 gap-1.5 text-[11px]">
                    <button id="hudOsBadge" class="py-1.5 px-2 rounded-lg bg-slate-950/60 text-blue-300 border border-white/10 font-semibold">🪟 Win</button>
                    <button id="hudLineEndingBadge" class="py-1.5 px-2 rounded-lg bg-slate-950/60 text-amber-300 border border-white/10 font-mono">CRLF</button>
                    <button id="hudEncBadge" class="py-1.5 px-2 rounded-lg bg-slate-950/60 text-emerald-300 border border-white/10 font-mono">CP866</button>
                </div>
                <div class="relative flex items-center justify-between bg-slate-950/60 px-2.5 py-1.5 rounded-xl border border-white/10">
                    <span class="text-slate-300 text-[11px]">🔍 Масштаб:</span>
                    <div class="flex items-center gap-1">
                        <button id="btnZoomMinus" class="w-6 h-6 rounded bg-slate-800 text-slate-200 hover:bg-slate-700">-</button>
                        <button id="btnScaleMenuTrigger" class="px-2 py-0.5 text-blue-400 font-mono text-xs"><span id="hudZoomVal">100%</span></button>
                        <button id="btnZoomPlus" class="w-6 h-6 rounded bg-slate-800 text-slate-200 hover:bg-slate-700">+</button>
                    </div>
                </div>
                <div class="grid grid-cols-4 gap-1.5 text-[11px]">
                    <button id="btnTaskbarLiteMode" class="py-1.5 rounded-lg bg-slate-950/60 text-slate-300 border border-white/10 hover:text-white"><span id="taskbarLiteIcon">💎</span></button>
                    <button id="btnToggleFullscreen" class="py-1.5 rounded-lg bg-slate-950/60 text-slate-300 border border-white/10 hover:text-white">⛶</button>
                    <button id="btnToggleSound" class="py-1.5 rounded-lg bg-slate-950/60 text-slate-300 border border-white/10 hover:text-white">🔔</button>
                    <button id="btnTaskbarGuide" class="py-1.5 rounded-lg bg-slate-950/60 text-slate-300 border border-white/10 hover:text-white">📖</button>
                </div>`;
            document.body.appendChild(newTray);
        }

        const quickWidget = document.getElementById('desktopQuickWidget');
        if (quickWidget && quickWidget.parentElement !== document.body) document.body.appendChild(quickWidget);

        const footer = document.getElementById('taskbar');
        if (footer) {
            footer.innerHTML = `
                <button id="btnStartMenu" onclick="window.PharmaGate.toggleStartMenu()" class="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 text-white flex items-center justify-center text-base shadow-lg cursor-pointer shrink-0 hover:brightness-110 active:scale-95 transition-all">🪟</button>
                <button id="btnOpenSpotlight" class="h-9 px-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 flex items-center gap-1.5 text-xs cursor-pointer transition-all shrink-0">
                    <span>🔍</span><span id="kbdSpotlightHint" class="text-[10px] font-mono text-blue-300 hidden md:inline">⌘K</span>
                </button>
                <div class="h-6 w-px bg-white/10 mx-0.5 shrink-0"></div>
                <div id="taskbarAppsContainer" class="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-[68vw]"></div>
                <div class="h-6 w-px bg-white/10 mx-0.5 shrink-0"></div>
                <select id="strategySelect" class="h-9 bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 rounded-xl px-2 text-xs font-semibold focus:outline-none cursor-pointer shrink-0 hidden sm:block">
                    <option value="cascade" class="bg-slate-900">🪟 Каскад</option>
                    <option value="split_lr" class="bg-slate-900">◫ 50/50</option>
                    <option value="grid_2x2" class="bg-slate-900">⊞ 2×2</option>
                    <option value="focus" class="bg-slate-900">⛶ Фокус</option>
                </select>
                <div id="hudFinancialSummary" class="hidden lg:flex items-center gap-2 bg-[#090d16] px-2.5 py-1 rounded-lg border border-slate-800 font-mono text-[11px] whitespace-nowrap">
                    <b id="hudTotalSum" class="text-emerald-400">0.00 ₽</b><span class="text-slate-600">·</span>
                    <span class="text-slate-300"><b id="hudItemsCount">0</b> поз.</span><span class="text-slate-600">·</span>
                    <span id="hudReadinessBadge" class="text-emerald-400 font-bold">100%</span>
                </div>
                <button onclick="document.querySelectorAll('.os-window:not(.minimized)').forEach(w => window.PharmaGate.minimizeApp(w.id))" class="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/12 border border-white/10 flex items-center justify-center text-sm text-slate-300 hover:text-white cursor-pointer transition-all shrink-0" title="Свернуть все окна">🖥️</button>`;
        }
    }

    _initServiceWorker() {
        if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
            navigator.serviceWorker.register('./sw.js')
                .then(reg => console.log("[PWA] Service Worker активен. Область:", reg.scope))
                .catch(err => console.warn("[PWA] Регистрация Service Worker отклонена:", err));
        }
    }

    _initClock() {
        if (this.crossPlatform?._updateClockTick) {
            this.crossPlatform._updateClockTick();
        }
    }

    toggleTimeFlyout(show) {
        if (this.crossPlatform?.toggleTimeFlyout) {
            this.crossPlatform.toggleTimeFlyout(show);
        }
    }

    _initGlobalTooltips() {
        const tooltipEl = document.getElementById('osGlobalTooltip');
        if (!tooltipEl) return;

        const titleEl = tooltipEl.querySelector('.os-tt-title');
        const badgeEl = tooltipEl.querySelector('.os-tt-badge');
        const descEl = tooltipEl.querySelector('.os-tt-desc');
        const shortcutEl = tooltipEl.querySelector('.os-tt-shortcut');
        const hintEl = tooltipEl.querySelector('.os-tt-hint');
        const arrowEl = tooltipEl.querySelector('.os-tooltip-arrow');

        let activeTarget = null;
        let showTimer = null;
        let hideTimer = null;
        let lastCloseTime = 0;

        const hideTooltip = () => {
            if (showTimer) {
                clearTimeout(showTimer);
                showTimer = null;
            }
            tooltipEl.classList.remove('os-tooltip-visible');
            tooltipEl.style.opacity = '0';
            tooltipEl.style.pointerEvents = 'none';
            tooltipEl.setAttribute('aria-hidden', 'true');
            if (activeTarget) {
                activeTarget = null;
                lastCloseTime = Date.now();
            }
        };

        this.hideTooltip = hideTooltip;

        const updatePosition = (target, preferredPos = 'auto') => {
            if (!target || !tooltipEl) return;
            const rect = target.getBoundingClientRect();
            const tipRect = tooltipEl.getBoundingClientRect();
            const tipW = tipRect.width || 280;
            const tipH = tipRect.height || 85;
            const margin = 10;
            const winW = window.innerWidth;
            const winH = window.innerHeight;

            let pos = preferredPos;
            if (pos === 'auto') {
                if (rect.bottom > winH - 75) pos = 'top';
                else if (rect.left < 160) pos = 'right';
                else if (rect.right > winW - 160) pos = 'left';
                else if (rect.top < 120) pos = 'bottom';
                else pos = 'top';
            }

            tooltipEl.setAttribute('data-pos', pos);

            let left = 0;
            let top = 0;
            let arrowLeft = '50%';
            let arrowTop = '50%';

            if (pos === 'top') {
                top = rect.top - tipH - margin;
                left = rect.left + rect.width / 2 - tipW / 2;
                if (top < 8) {
                    top = rect.bottom + margin;
                    pos = 'bottom';
                    tooltipEl.setAttribute('data-pos', 'bottom');
                }
                left = Math.max(8, Math.min(winW - tipW - 8, left));
                const diffX = (rect.left + rect.width / 2) - left;
                arrowLeft = `${Math.max(14, Math.min(tipW - 14, diffX))}px`;
                if (arrowEl) { arrowEl.style.left = arrowLeft; arrowEl.style.top = ''; }
            } else if (pos === 'bottom') {
                top = rect.bottom + margin;
                left = rect.left + rect.width / 2 - tipW / 2;
                if (top + tipH > winH - 8) {
                    top = rect.top - tipH - margin;
                    pos = 'top';
                    tooltipEl.setAttribute('data-pos', 'top');
                }
                left = Math.max(8, Math.min(winW - tipW - 8, left));
                const diffX = (rect.left + rect.width / 2) - left;
                arrowLeft = `${Math.max(14, Math.min(tipW - 14, diffX))}px`;
                if (arrowEl) { arrowEl.style.left = arrowLeft; arrowEl.style.top = ''; }
            } else if (pos === 'right') {
                left = rect.right + margin;
                top = rect.top + rect.height / 2 - tipH / 2;
                if (left + tipW > winW - 8) {
                    left = rect.left - tipW - margin;
                    pos = 'left';
                    tooltipEl.setAttribute('data-pos', 'left');
                }
                top = Math.max(8, Math.min(winH - tipH - 8, top));
                const diffY = (rect.top + rect.height / 2) - top;
                arrowTop = `${Math.max(14, Math.min(tipH - 14, diffY))}px`;
                if (arrowEl) { arrowEl.style.top = arrowTop; arrowEl.style.left = ''; }
            } else if (pos === 'left') {
                left = rect.left - tipW - margin;
                top = rect.top + rect.height / 2 - tipH / 2;
                if (left < 8) {
                    left = rect.right + margin;
                    pos = 'right';
                    tooltipEl.setAttribute('data-pos', 'right');
                }
                top = Math.max(8, Math.min(winH - tipH - 8, top));
                const diffY = (rect.top + rect.height / 2) - top;
                arrowTop = `${Math.max(14, Math.min(tipH - 14, diffY))}px`;
                if (arrowEl) { arrowEl.style.top = arrowTop; arrowEl.style.left = ''; }
            }

            tooltipEl.style.left = `${Math.round(left)}px`;
            tooltipEl.style.top = `${Math.round(top)}px`;
        };

        const showTooltip = (target) => {
            if (!target) return;
            const title = target.getAttribute('data-tooltip-title') || target.getAttribute('title') || target.getAttribute('aria-label');
            if (!title) return;

            const desc = target.getAttribute('data-tooltip-desc') || '';
            const badge = target.getAttribute('data-tooltip-badge') || '';
            const shortcut = target.getAttribute('data-tooltip-shortcut') || '';
            const hint = target.getAttribute('data-tooltip-hint') || '';
            const preferredPos = target.getAttribute('data-tooltip-pos') || 'auto';

            if (titleEl) titleEl.textContent = title;
            if (descEl) {
                descEl.textContent = desc;
                descEl.classList.toggle('hidden', !desc);
            }
            if (badgeEl) {
                badgeEl.textContent = badge;
                badgeEl.classList.toggle('hidden', !badge);
            }
            if (shortcutEl) {
                shortcutEl.textContent = shortcut;
                shortcutEl.classList.toggle('hidden', !shortcut);
            }
            if (hintEl) {
                hintEl.textContent = hint;
                hintEl.classList.toggle('hidden', !hint);
            }

            activeTarget = target;
            updatePosition(target, preferredPos);

            tooltipEl.classList.add('os-tooltip-visible');
            tooltipEl.style.opacity = '1';
            tooltipEl.setAttribute('aria-hidden', 'false');
        };

        const findTarget = (node) => {
            if (!node || node === document || node === window || !node.closest) return null;
            return node.closest('[data-tooltip-title], .desktop-icon, #taskbar button, #taskbar select, #taskbar [data-tooltip], #desktopQuickWidget button');
        };

        document.addEventListener('pointerover', (e) => {
            const target = findTarget(e.target);
            if (!target || target === activeTarget) return;

            if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }

            if (target.hasAttribute('title')) {
                const nativeTitle = target.getAttribute('title');
                target.setAttribute('data-stored-title', nativeTitle);
                if (!target.hasAttribute('data-tooltip-title')) {
                    target.setAttribute('data-tooltip-title', nativeTitle);
                }
                target.removeAttribute('title');
            }

            const isRecent = (Date.now() - lastCloseTime) < 300;
            const delay = isRecent ? 0 : 120;

            if (showTimer) clearTimeout(showTimer);
            showTimer = setTimeout(() => showTooltip(target), delay);
        });

        document.addEventListener('pointerout', (e) => {
            const target = findTarget(e.target);
            if (!target) return;
            if (e.relatedTarget && target.contains(e.relatedTarget)) return;

            if (target.hasAttribute('data-stored-title')) {
                target.setAttribute('title', target.getAttribute('data-stored-title'));
                target.removeAttribute('data-stored-title');
            }

            if (showTimer) { clearTimeout(showTimer); showTimer = null; }
            hideTimer = setTimeout(() => hideTooltip(), 60);
        });

        ['pointerdown', 'click', 'scroll', 'keydown'].forEach(evt => {
            window.addEventListener(evt, () => hideTooltip(), { passive: true });
        });
    }
    // =========================================================================
    // 2. ИНТЕРАКТИВНЫЙ РАБОЧИЙ СТОЛ: ЯРЛЫКИ И ПЕРЕТАСКИВАНИЕ
    // =========================================================================

    _initDraggableDesktopIcons() {
        const desktop = document.getElementById('desktopArea');
        if (!desktop) return;

        const icons = document.querySelectorAll('.desktop-icon');
        const savedPositions = JSON.parse(localStorage.getItem('pharmagate_icons_pos_v2') || '{}');

        // Фиксированные координаты сетки по умолчанию (2 колонки)
        const defaultPositions = {
            winEditor: { x: 20, y: 20 },
            winPrice: { x: 20, y: 118 },
            winWizard: { x: 20, y: 216 },
            winReconcile: { x: 20, y: 314 },
            winDb: { x: 20, y: 412 },
            winSchema: { x: 20, y: 510 },
            winInspector: { x: 120, y: 20 },
            winKb: { x: 120, y: 118 },
            winGuide: { x: 120, y: 216 },
            winSettings: { x: 120, y: 314 },
            winPersonalization: { x: 120, y: 412 },
            winLiteMode: { x: 120, y: 510 },
            winScale: { x: 220, y: 20 }
        };

        icons.forEach((icon) => {
            const appTarget = icon.getAttribute('data-app');
            const pos = savedPositions[appTarget] || defaultPositions[appTarget];
            if (pos) {
                icon.style.left = `${pos.x}px`;
                icon.style.top = `${pos.y}px`;
            }

            let isDrag = false;
            let startX = 0, startY = 0, initL = 0, initT = 0, moved = false;

            const onPointerDown = (e) => {
                isDrag = true;
                moved = false;
                this.hideTooltip?.();
                try { icon.setPointerCapture(e.pointerId); } catch (_) {}
                startX = e.clientX;
                startY = e.clientY;
                initL = icon.offsetLeft;
                initT = icon.offsetTop;
            };

            const onPointerMove = (e) => {
                if (!isDrag || !icon || !desktop) return;
                const zoom = this.crossPlatform?.zoomFactor || 1;
                const dx = (e.clientX - startX) / zoom;
                const dy = (e.clientY - startY) / zoom;

                if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
                    moved = true;
                    this.hideTooltip?.();
                }

                const iconW = icon.offsetWidth || 84;
                const iconH = icon.offsetHeight || 80;
                const maxLeft = desktop.clientWidth - iconW - 10;
                const maxTop = desktop.clientHeight - iconH - 10;

                icon.style.left = `${Math.max(10, Math.min(maxLeft, initL + dx))}px`;
                icon.style.top = `${Math.max(10, Math.min(maxTop, initT + dy))}px`;
            };

            const onPointerUp = (e) => {
                if (!isDrag) return;
                isDrag = false;
                this.hideTooltip?.();
                try { icon.releasePointerCapture(e.pointerId); } catch (_) {}

                if (!moved) {
                    this.openApp(appTarget);
                } else {
                    savedPositions[appTarget] = { x: icon.offsetLeft, y: icon.offsetTop };
                    localStorage.setItem('pharmagate_icons_custom', 'true');
                    localStorage.setItem('pharmagate_icons_pos_v2', JSON.stringify(savedPositions));
                }
            };

            icon.addEventListener('pointerdown', onPointerDown);
            icon.addEventListener('pointermove', onPointerMove);
            icon.addEventListener('pointerup', onPointerUp);
            icon.addEventListener('pointercancel', onPointerUp);
        });

        if (!localStorage.getItem('pharmagate_icons_pos_v2') &&
            localStorage.getItem('pharmagate_icons_custom') !== 'true') {
            requestAnimationFrame(() => this.crossPlatform?.arrangeIconsGrid?.(false));
        }
    }

    // =========================================================================
    // 3. ОКОННЫЙ МЕНЕДЖЕР (W3C POINTER CAPTURE + 8-WAY RESIZE + AERO SNAP)
    // =========================================================================

    _initWindowManager() {
        const snapGhost = document.getElementById('snapGhost');

        document.querySelectorAll('.os-window').forEach(win => {
            this._injectResizeHandles(win);

            win.querySelector('.win-btn-min')?.addEventListener('click', (e) => { 
                e.stopPropagation(); 
                this.minimizeApp(win.id); 
            });
            win.querySelector('.win-btn-max')?.addEventListener('click', (e) => { 
                e.stopPropagation(); 
                this.maximizeApp(win.id); 
            });
            win.querySelector('.win-btn-close')?.addEventListener('click', (e) => { 
                e.stopPropagation(); 
                this.closeApp(win.id); 
            });

            // Захват заголовка окна с компенсацией системного масштабирования
            const header = win.querySelector('.win-header');
            if (header) {
                let isDragging = false;
                let startX = 0, startY = 0;
                let initLeft = 0, initTop = 0;
                let snapAction = null; // 'max' | 'left' | 'right'

                header.addEventListener('pointerdown', (e) => {
                    if (win.id === 'winEditor' && this.kernel.getState().zen_focus) return;
                    if (e.target.closest('button, input, select, textarea')) return;
                    isDragging = true;
                    try { header.setPointerCapture(e.pointerId); } catch (_) {}
                    this.focusWindow(win.id);

                    startX = e.clientX;
                    startY = e.clientY;
                    initLeft = win.offsetLeft;
                    initTop = win.offsetTop;
                });

                header.addEventListener('pointermove', (e) => {
                    if (!isDragging || win.classList.contains('maximized') ||
                        (win.id === 'winEditor' && this.kernel.getState().zen_focus)) return;

                    const zoom = this.crossPlatform?.zoomFactor || 1;
                    const deltaX = (e.clientX - startX) / zoom;
                    const deltaY = (e.clientY - startY) / zoom;

                    const maxLeft = (window.innerWidth / zoom) - 120;
                    const maxTop = ((window.innerHeight - 50) / zoom) - 80;

                    const newLeft = Math.max(0, Math.min(maxLeft, initLeft + deltaX));
                    const newTop = Math.max(0, Math.min(maxTop, initTop + deltaY));

                    win.style.left = `${newLeft}px`;
                    win.style.top = `${newTop}px`;

                    // Детекция зон Aero Snap
                    if (snapGhost) {
                        if (e.clientY <= 10) {
                            snapAction = 'max';
                            snapGhost.style.display = 'block';
                            snapGhost.style.top = '6px';
                            snapGhost.style.left = '6px';
                            snapGhost.style.width = 'calc(100% - 12px)';
                            snapGhost.style.height = 'calc(100% - 12px)';
                        } else if (e.clientX <= 10) {
                            snapAction = 'left';
                            snapGhost.style.display = 'block';
                            snapGhost.style.top = '6px';
                            snapGhost.style.left = '6px';
                            snapGhost.style.width = 'calc(50% - 8px)';
                            snapGhost.style.height = 'calc(100% - 12px)';
                        } else if (e.clientX >= window.innerWidth - 10) {
                            snapAction = 'right';
                            snapGhost.style.display = 'block';
                            snapGhost.style.top = '6px';
                            snapGhost.style.left = 'calc(50% + 2px)';
                            snapGhost.style.width = 'calc(50% - 8px)';
                            snapGhost.style.height = 'calc(100% - 12px)';
                        } else {
                            snapAction = null;
                            snapGhost.style.display = 'none';
                        }
                    }
                });

                const onDragEnd = (e) => {
                    if (!isDragging) return;
                    isDragging = false;
                    try { header.releasePointerCapture(e.pointerId); } catch (_) {}

                    if (snapGhost) snapGhost.style.display = 'none';
                    if (win.id === 'winEditor' && this.kernel.getState().zen_focus) {
                        snapAction = null;
                        return;
                    }

                    if (snapAction === 'max') {
                        this.maximizeApp(win.id);
                    } else if (snapAction === 'left') {
                        win.classList.remove('maximized');
                        win.style.left = '6px';
                        win.style.top = '6px';
                        win.style.width = 'calc(50% - 8px)';
                        win.style.height = 'calc(100% - 12px)';
                        this._redrawWindowContents(win.id);
                    } else if (snapAction === 'right') {
                        win.classList.remove('maximized');
                        win.style.left = 'calc(50% + 2px)';
                        win.style.top = '6px';
                        win.style.width = 'calc(50% - 8px)';
                        win.style.height = 'calc(100% - 12px)';
                        this._redrawWindowContents(win.id);
                    }
                    snapAction = null;
                };

                header.addEventListener('pointerup', onDragEnd);
                header.addEventListener('pointercancel', onDragEnd);
                header.addEventListener('dblclick', () => this.maximizeApp(win.id));
            }

            win.addEventListener('pointerdown', () => this.focusWindow(win.id));
        });

        this._updateTaskbar();
    }

    _injectResizeHandles(win) {
        const directions = [
            { dir: 't', cls: 'resizer-t' },
            { dir: 'b', cls: 'resizer-b' },
            { dir: 'l', cls: 'resizer-l' },
            { dir: 'r', cls: 'resizer-r' },
            { dir: 'lt', cls: 'resizer-lt' },
            { dir: 'rt', cls: 'resizer-rt' },
            { dir: 'lb', cls: 'resizer-lb' },
            { dir: 'rb', cls: 'resizer-rb' }
        ];

        directions.forEach(({ dir, cls }) => {
            const handle = document.createElement('div');
            handle.className = `win-resizer ${cls}`;
            win.appendChild(handle);

            let isResizing = false;
            let startX = 0, startY = 0;
            let startW = 0, startH = 0;
            let startL = 0, startT = 0;

            handle.addEventListener('pointerdown', (e) => {
                if (!win || (win.id === 'winEditor' && this.kernel.getState().zen_focus)) return;
                isResizing = true;
                try { handle.setPointerCapture(e.pointerId); } catch (_) {}
                this.focusWindow(win.id);

                startX = e.clientX;
                startY = e.clientY;
                startW = win.offsetWidth || 340;
                startH = win.offsetHeight || 220;
                startL = win.offsetLeft || 10;
                startT = win.offsetTop || 10;
                e.stopPropagation();
            });

            handle.addEventListener('pointermove', (e) => {
                if (!isResizing || !win || win.classList.contains('maximized') ||
                    (win.id === 'winEditor' && this.kernel.getState().zen_focus)) return;

                const zoom = this.crossPlatform?.zoomFactor || 1;
                const dx = (e.clientX - startX) / zoom;
                const dy = (e.clientY - startY) / zoom;

                if (dir.includes('r')) {
                    win.style.width = `${Math.max(340, startW + dx)}px`;
                }
                if (dir.includes('l')) {
                    const newW = Math.max(340, startW - dx);
                    if (newW > 340) {
                        win.style.width = `${newW}px`;
                        win.style.left = `${startL + dx}px`;
                    }
                }
                if (dir.includes('b')) {
                    win.style.height = `${Math.max(220, startH + dy)}px`;
                }
                if (dir.includes('t')) {
                    const newH = Math.max(220, startH - dy);
                    if (newH > 220) {
                        win.style.height = `${newH}px`;
                        win.style.top = `${startT + dy}px`;
                    }
                }
            });

            const onEnd = (e) => {
                if (!isResizing) return;
                isResizing = false;
                try { handle.releasePointerCapture(e.pointerId); } catch (_) {}
                if (win) this._redrawWindowContents(win.id);
            };

            handle.addEventListener('pointerup', onEnd);
            handle.addEventListener('pointercancel', onEnd);
        });
    }

    _initAdaptiveViewportWatcher() {
        window.addEventListener('resize', () => {
            if (this._resizeDebounceTimer) clearTimeout(this._resizeDebounceTimer);
            this._resizeDebounceTimer = setTimeout(() => {
                if (localStorage.getItem('pharmagate_icons_custom') !== 'true') {
                    this.crossPlatform?.arrangeIconsGrid?.(false);
                }
                const isMobile = window.innerWidth < 768;
                document.querySelectorAll('.os-window:not(.minimized)').forEach(win => {
                    if (!win || (win.id === 'winEditor' && this.kernel.getState().zen_focus)) return;
                    if (isMobile) {
                        win.classList.add('maximized');
                    } else if (!win.classList.contains('maximized')) {
                        const winW = win.offsetWidth || 800;
                        const winH = win.offsetHeight || 500;
                        const maxL = window.innerWidth - winW - 20;
                        const maxT = window.innerHeight - winH - 80;
                        if (win.offsetLeft > maxL && maxL > 0) win.style.left = `${maxL}px`;
                        if (win.offsetTop > maxT && maxT > 0) win.style.top = `${Math.max(10, maxT)}px`;
                    }
                });

                if (!document.getElementById('winEditor')?.classList.contains('minimized') && this.mainGrid?.isBuilt) {
                    try { this.mainGrid.tabulator?.redraw(); } catch (_) {}
                }
                if (!document.getElementById('winDb')?.classList.contains('minimized') && this.erpGrid) {
                    try { this.erpGrid.redraw(); } catch (_) {}
                }
                if (!document.getElementById('winReconcile')?.classList.contains('minimized') && this.reconcilerGrid) {
                    try { this.reconcilerGrid.redraw(); } catch (_) {}
                }
            }, 150);
        });
    }

    _bindWindowStrategySelectors() {
        document.getElementById('strategySelect')?.addEventListener('change', (e) => {
            this.applyWindowStrategy(e.target.value);
        });
    }

    /**
     * Компоновка окон по выбранной стратегии (Каскад / Сплит / Сетка / Фокус)
     * @param {'cascade'|'split_lr'|'grid_2x2'|'focus'} strategy 
     */
    applyWindowStrategy(strategy) {
        this.activeWindowStrategy = strategy;
        const openWins = Array.from(document.querySelectorAll('.os-window:not(.minimized)'));
        if (openWins.length === 0) return;

        const deskW = window.innerWidth;
        const deskH = window.innerHeight - 56;

        openWins.forEach(w => w.classList.remove('maximized'));

        if (strategy === 'cascade') {
            openWins.forEach((w, idx) => {
                const off = 28 * (idx % 6);
                w.style.left = `${140 + off}px`;
                w.style.top = `${20 + off}px`;
                w.style.width = `${Math.min(deskW - 160, 1100)}px`;
                w.style.height = `${Math.min(deskH - 40, 640)}px`;
                this.focusWindow(w.id);
            });
            this._showToast("🪟 Стратегия: Каскад");
        } else if (strategy === 'split_lr') {
            if (openWins.length >= 2) {
                const halfW = Math.floor((deskW - 16) / 2);
                openWins[0].style.left = '6px';
                openWins[0].style.top = '6px';
                openWins[0].style.width = `${halfW}px`;
                openWins[0].style.height = `${deskH - 12}px`;

                openWins[1].style.left = `${halfW + 10}px`;
                openWins[1].style.top = '6px';
                openWins[1].style.width = `${halfW}px`;
                openWins[1].style.height = `${deskH - 12}px`;
            } else if (openWins.length === 1) {
                openWins[0].classList.add('maximized');
            }
            this._showToast("🪟 Стратегия: Сплит 50/50");
        } else if (strategy === 'grid_2x2') {
            const halfW = Math.floor((deskW - 16) / 2);
            const halfH = Math.floor((deskH - 16) / 2);
            openWins.slice(0, 4).forEach((w, idx) => {
                const c = idx % 2;
                const r = Math.floor(idx / 2);
                w.style.left = `${6 + c * (halfW + 6)}px`;
                w.style.top = `${6 + r * (halfH + 6)}px`;
                w.style.width = `${halfW}px`;
                w.style.height = `${halfH}px`;
            });
            this._showToast("🪟 Стратегия: Сетка 2x2");
        } else if (strategy === 'focus') {
            openWins[openWins.length - 1].classList.add('maximized');
            this._showToast("🪟 Стратегия: Полноэкранный фокус");
        }

        openWins.forEach(w => this._redrawWindowContents(w.id));
    }

    focusWindow(winId) {
        document.querySelectorAll('.os-window').forEach(w => w.classList.remove('active-window'));
        const win = document.getElementById(winId);
        if (win) {
            this.topZIndex++;
            win.style.zIndex = String(this.topZIndex);
            win.classList.add('active-window');
        }
    }

    openApp(winId) {
        // Открытие другого инструмента является явным выходом из режима «Только таблица».
        if (winId !== 'winEditor' && winId !== 'winPrice' && this.kernel.getState().zen_focus) {
            this.kernel.setDriver('zen_focus', false);
        }
        if (winId === 'winPrice') {
            if (this.driver?.id !== 'price') this.createPriceList();
            else this.openApp('winEditor');
            return;
        }
        if (winId === 'winPersonalization' || winId === 'winScale') {
            this.openSettingsTab('tabPersonalization');
            return;
        }
        if (winId === 'winLiteMode') {
            this.toggleLiteMode();
            return;
        }
        const win = document.getElementById(winId);
        if (win) {
            win.classList.remove('minimized');
            this.focusWindow(winId);
            this._updateTaskbar();
            this._redrawWindowContents(winId);
        }
    }

    toggleLiteMode() {
        if (this.crossPlatform) {
            this.crossPlatform.setLiteMode(!this.crossPlatform.liteModeEnabled, true);
        }
    }

    toggleFullscreen() {
        if (this.crossPlatform) {
            this.crossPlatform.toggleFullscreen();
        }
    }

    closeApp(winId) {
        if (winId === 'winEditor' && this.kernel.getState().zen_focus) return;
        const win = document.getElementById(winId);
        if (win) {
            win.classList.add('minimized');
            this._updateTaskbar();
        }
    }

    minimizeApp(winId) { this.closeApp(winId); }

    maximizeApp(winId) {
        if (winId === 'winEditor' && this.kernel.getState().zen_focus) return;
        const win = document.getElementById(winId);
        if (win) {
            win.classList.toggle('maximized');
            this._redrawWindowContents(winId);
        }
    }

    toggleApp(winId) {
        const win = document.getElementById(winId);
        if (win) {
            if (win.classList.contains('minimized')) this.openApp(winId);
            else this.closeApp(winId);
        }
    }

    async _redrawWindowContents(winId) {
        if (winId === 'winEditor' && this.mainGrid?.isBuilt) {
            try { this.mainGrid.tabulator?.redraw(); } catch (_) {}
        }
        if (winId === 'winDb') {
            await this._ensureErpReady();
            this._refreshErpTable(document.getElementById('erpSearchInput')?.value || '');
        }
        if (winId === 'winSchema') this._renderSchemaDesigner();
        if (winId === 'winWizard') {
            const region = document.getElementById('wzRegion');
            if (region) region.value = this.metaHeader?.REGION_CODE || '';
            this._updateWizardPrice();
        }
        if (winId === 'winKb') {
            if (!this._kbRendered) {
                this._kbRendered = true;
                this._renderKbCategoryChips();
            }
            this._renderKbCards(document.getElementById('kbSearchInput')?.value || '');
        }
        if (winId === 'winGuide') {
            if (!this._guideRendered) {
                this._guideRendered = true;
                this.guideService?.render();
            }
        }
        if (winId === 'winInspector') this._renderActionInspector();
        if (winId === 'winReconcile') {
            await this._ensureErpReady();
            if (this.orderRecords?.length) { try { this._runReconciliation(false); } catch (error) { this._showToast(`❌ Сверка: ${error.message}`); } }
            if (this.reconcilerGrid) {
                try { this.reconcilerGrid.redraw(); } catch (_) {}
            }
        }
    }

    _updateTaskbar() {
        const state = this.kernel.getState();
        if (!state.dock_bar || state.zen_focus) return;
        const container = document.getElementById('taskbarAppsContainer');
        if (!container) return;

        const apps = [
            { 
                id: 'winEditor', 
                title: 'Накладная', 
                icon: '📄',
                badge: 'EDI Grid',
                desc: 'Редактор документов: чтение/запись DBF (CP866/1251), аудит ФЛК и надбавки ЖНВЛП.'
            },
            { 
                id: 'winSchema', 
                title: 'Конструктор', 
                icon: '📐',
                badge: 'DBF & Access',
                desc: 'Визуальный конструктор схем и полей баз данных с настройкой типов и правил валидации.'
            },
            { 
                id: 'winDb', 
                title: 'СУБД ERP', 
                icon: '🗄️',
                badge: 'SQLite WASM',
                desc: 'Встроенная база данных с каталогом ГРЛС (12 000+ лекарств) и остатками аптек без сервера.'
            },
            { 
                id: 'winReconcile', 
                title: 'Сверка', 
                icon: '⚖️',
                badge: 'Smart Match',
                desc: 'Каскадная сверка номенклатуры поставщика с базой сети и выявление ценовых расхождений.'
            },
            { 
                id: 'winKb', 
                title: 'База Знаний', 
                icon: '📚',
                badge: '25+ регламентов',
                desc: 'Фармацевтическая библиотека: приказы Минздрава, форматы УПД ФНС и правила МДЛП.'
            },
            { 
                id: 'winWizard', 
                title: 'Мастер 2.0', 
                icon: '🚀',
                badge: 'Конвертация',
                desc: 'Пошаговый ассистент создания накладных, исправления ошибок и пакетного экспорта.'
            },
            { 
                id: 'winInspector', 
                title: 'Инспектор', 
                icon: '🛠️',
                badge: 'Аудит и ФЛК',
                desc: 'Журнал операций, аудит правок ячеек, трассировка цен и детализация предупреждений ФЛК.'
            },
            { 
                id: 'winGuide', 
                title: 'Гид / Справка', 
                icon: '📖',
                badge: 'Обучение RU/EN',
                desc: 'Интерактивный пошаговый гид по системе, песочница симуляторов ФЛК и шпаргалка оператора.'
            },
            { 
                id: 'winSettings', 
                title: 'Настройки', 
                icon: '⚙️',
                badge: 'Параметры',
                desc: 'Профили сетей (НЕО-ФАРМ, Ригла, Катрен), автосохранение, кодировки и системные опции.'
            }
        ];

        container.innerHTML = apps.map(app => {
            const win = document.getElementById(app.id);
            const isOpen = win && !win.classList.contains('minimized');
            const isFront = isOpen && (parseInt(win.style.zIndex || '10', 10) >= (this.topZIndex - 1));
            const statusHint = isOpen ? (isFront ? '● Активно' : '○ Открыто') : '— Запустить';
            const stateCls = isOpen
                ? (isFront ? 'dock-open dock-focused text-white' : 'dock-open text-slate-200')
                : 'dock-minimized text-slate-300';
            const activeDot = isOpen
                ? `<span class="absolute bottom-0.5 left-1/2 -translate-x-1/2 ${isFront ? 'w-3.5 bg-blue-400' : 'w-1.5 bg-slate-400'} h-0.5 rounded-full"></span>`
                : '';

            return `
                <button onclick="window.PharmaGate.toggleApp('${app.id}')" 
                        class="dock-app-btn ${stateCls} text-xs font-semibold"
                        data-tooltip-title="${app.icon} ${app.title}"
                        data-tooltip-desc="${app.desc}"
                        data-tooltip-badge="${app.badge}"
                        data-tooltip-hint="${statusHint}"
                        data-tooltip-pos="top"
                        aria-label="${app.title}">
                    <span class="text-base leading-none">${app.icon}</span>
                    ${isOpen ? `<span class="hidden md:inline text-[11px] whitespace-nowrap">${app.title}</span>` : ''}
                    ${activeDot}
                </button>
            `;
        }).join('');
    }
    // =========================================================================
    // 3.1. МЕНЮ «ПУСК» И СИСТЕМНЫЙ ПОИСК SPOTLIGHT
    // =========================================================================

    _bindStartMenu() {
        const btnStart = document.getElementById('btnStartMenu');
        const startMenu = document.getElementById('startMenu');
        const searchInput = document.getElementById('startSearchInput');
        const clearBtn = document.getElementById('btnStartSearchClear');
        const startMenuHeader = document.getElementById('startMenuHeader');

        const btnClose = document.getElementById('btnStartMenuClose');
        const btnMin = document.getElementById('btnStartMenuMinimize');
        const btnMax = document.getElementById('btnStartMenuMaximize');

        const syncStartMenuState = () => {
            const currentTheme = localStorage.getItem('pharmagate_theme') || 'fluent-dark';
            const themeNames = {
                'fluent-dark': 'Fluent Dark',
                'macos': 'macOS Glass',
                'pharma-light': 'Pharma Light',
                'cyber-matrix': 'Cyber Matrix',
                'retro-win95': 'Win95 / 2000',
                'midnight-nebula': 'Midnight Nebula'
            };
            const themeBadge = document.getElementById('startMenuThemeCurrentBadge');
            if (themeBadge) themeBadge.textContent = themeNames[currentTheme] || currentTheme;

            // Синхронизация масштаба
            const currentZoom = Math.round((parseFloat(localStorage.getItem('pharmagate_zoom_level') || localStorage.getItem('pharmagate_zoom') || '1.0')) * 100);
            const scaleBadge = document.getElementById('startMenuScaleValueBadge');
            if (scaleBadge) scaleBadge.textContent = `${currentZoom}%`;
            const scaleSlider = document.getElementById('startScaleSlider');
            if (scaleSlider) scaleSlider.value = currentZoom;

            // Lite режим
            const isLite = localStorage.getItem('pharmagate_lite_mode') === 'true';
            const liteBadge = document.getElementById('startMenuLiteBadge');
            const liteBtn = document.getElementById('btnStartToggleLite');
            if (liteBadge) {
                liteBadge.textContent = isLite ? 'Lite: Вкл ⚡' : 'Lite: Выкл';
                liteBadge.className = isLite 
                    ? 'px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono text-[10px]'
                    : 'px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono text-[10px]';
            }
            if (liteBtn) {
                liteBtn.textContent = isLite ? 'Выключить Lite Режим' : 'Включить Lite Режим';
                liteBtn.className = isLite
                    ? 'px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-colors shadow'
                    : 'px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors shadow';
            }

            // Auto-DPI
            const autoDpi = localStorage.getItem('pharmagate_auto_dpi') === 'true';
            const autoDpiBadge = document.getElementById('startMenuAutoDpiBadge');
            const autoDpiChk = document.getElementById('chkStartAutoDpi');
            if (autoDpiBadge) {
                autoDpiBadge.textContent = autoDpi ? 'Auto-DPI: Вкл' : 'Auto-DPI: Выкл';
                autoDpiBadge.className = autoDpi
                    ? 'px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 font-mono text-[10px]'
                    : 'px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono text-[10px]';
            }
            if (autoDpiChk) autoDpiChk.checked = autoDpi;

            this.crossPlatform?._syncDensityUi?.();
            this.crossPlatform?._syncStartMenuCompactUi?.(this.crossPlatform.startMenuCompact);
        };

        this.toggleStartMenu = () => {
            if (!startMenu) return;
            const isVisible = startMenu.style.display === 'flex';
            if (isVisible) {
                startMenu.style.display = 'none';
            } else {
                startMenu.style.display = 'flex';
                syncStartMenuState();
                this.crossPlatform?.playSound?.('click');
                setTimeout(() => searchInput?.focus(), 50);
            }
        };

        btnStart?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleStartMenu();
        });

        btnClose?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (startMenu) startMenu.style.display = 'none';
        });

        btnMin?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (startMenu) startMenu.style.display = 'none';
        });

        btnMax?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!startMenu) return;
            const isMax = startMenu.classList.toggle('start-menu-fullscreen');
            btnMax.title = isMax ? 'Восстановить размер' : 'Развернуть на весь экран';
            btnMax.textContent = isMax ? '❐' : '⛶';
        });

        document.getElementById('btnStartMenuCompact')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.crossPlatform?.toggleStartMenuCompact?.();
            syncStartMenuState();
        });

        document.getElementById('btnStartMenuDensityToggle')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.crossPlatform?.toggleUiDensity?.(true);
            syncStartMenuState();
        });

        // Перетаскивание мини-окна меню Пуск
        if (startMenuHeader && startMenu) {
            let isDraggingMenu = false;
            let startX = 0, startY = 0, initLeft = 0, initTop = 0;

            startMenuHeader.addEventListener('pointerdown', (e) => {
                if (e.target.closest('button') || startMenu.classList.contains('start-menu-fullscreen')) return;
                isDraggingMenu = true;
                startX = e.clientX;
                startY = e.clientY;
                const rect = startMenu.getBoundingClientRect();
                initLeft = rect.left;
                initTop = rect.top;
                startMenu.style.bottom = 'auto';
                startMenu.style.left = `${initLeft}px`;
                startMenu.style.top = `${initTop}px`;
                try { startMenuHeader.setPointerCapture(e.pointerId); } catch (_) {}
            });

            startMenuHeader.addEventListener('pointermove', (e) => {
                if (!isDraggingMenu) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                startMenu.style.left = `${Math.max(8, Math.min(window.innerWidth - 300, initLeft + dx))}px`;
                startMenu.style.top = `${Math.max(8, Math.min(window.innerHeight - 150, initTop + dy))}px`;
            });

            const stopDrag = (e) => {
                if (!isDraggingMenu) return;
                isDraggingMenu = false;
                try { startMenuHeader.releasePointerCapture(e.pointerId); } catch (_) {}
            };
            startMenuHeader.addEventListener('pointerup', stopDrag);
            startMenuHeader.addEventListener('pointercancel', stopDrag);
        }

        document.addEventListener('click', (e) => {
            if (startMenu && !startMenu.contains(e.target) && e.target !== btnStart && !btnStart?.contains(e.target)) {
                startMenu.style.display = 'none';
            }
        });

        // Вкладки бокового меню Finder
        const tabPinned = document.getElementById('startTabPinned');
        const tabFinder = document.getElementById('startTabFinder');
        const tabThemes = document.getElementById('startTabThemes');
        const tabScale = document.getElementById('startTabScale');
        const tabLite = document.getElementById('startTabLite');
        const tabActions = document.getElementById('startTabActions');

        const viewPinned = document.getElementById('startViewPinned');
        const viewFinder = document.getElementById('startViewFinder');
        const viewThemes = document.getElementById('startViewThemes');
        const viewScale = document.getElementById('startViewScale');
        const viewLite = document.getElementById('startViewLite');
        const viewActions = document.getElementById('startViewActions');

        const allTabs = [
            { btn: tabPinned, view: viewPinned },
            { btn: tabFinder, view: viewFinder },
            { btn: tabThemes, view: viewThemes },
            { btn: tabScale, view: viewScale },
            { btn: tabLite, view: viewLite },
            { btn: tabActions, view: viewActions }
        ];

        const switchStartTab = (targetBtn, targetView) => {
            allTabs.forEach(item => {
                if (!item.btn || !item.view) return;
                const isActive = item.btn === targetBtn;
                item.btn.className = isActive
                    ? 'start-sidebar-btn active w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-blue-600 text-white font-medium transition-all text-left shadow-sm'
                    : 'start-sidebar-btn w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition-all text-left';
                item.view.classList.toggle('hidden', !isActive);
            });
            this.crossPlatform?.playSound?.('click');
        };

        allTabs.forEach(item => {
            item.btn?.addEventListener('click', () => switchStartTab(item.btn, item.view));
        });

        // Загрузка через Finder
        const finderFileInput = document.getElementById('startFinderFileInput');
        finderFileInput?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            startMenu.style.display = 'none';
            this.openApp('winEditor');
            await this.loadFile(file);
            finderFileInput.value = '';
        });

        // Персонализация и темы
        document.querySelectorAll('.btn-start-theme').forEach(btn => {
            btn.addEventListener('click', () => {
                const theme = btn.getAttribute('data-theme');
                if (theme && this.crossPlatform) {
                    this.crossPlatform.setTheme(theme, true);
                    syncStartMenuState();
                }
            });
        });

        document.querySelectorAll('.btn-start-accent').forEach(btn => {
            btn.addEventListener('click', () => {
                const accent = btn.getAttribute('data-accent');
                if (accent && this.crossPlatform) {
                    this.crossPlatform.setAccentColor(accent, true);
                    syncStartMenuState();
                }
            });
        });

        // Масштабирование
        const startScaleSlider = document.getElementById('startScaleSlider');
        startScaleSlider?.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value) / 100;
            this.crossPlatform?.applyZoom?.(val, false);
            syncStartMenuState();
        });
        startScaleSlider?.addEventListener('change', (e) => {
            const val = parseFloat(e.target.value) / 100;
            this.crossPlatform?.applyZoom?.(val, true);
            syncStartMenuState();
        });

        document.getElementById('btnStartScaleMinus')?.addEventListener('click', () => {
            this.crossPlatform?.zoomOut?.();
            syncStartMenuState();
        });

        document.getElementById('btnStartScalePlus')?.addEventListener('click', () => {
            this.crossPlatform?.zoomIn?.();
            syncStartMenuState();
        });

        document.querySelectorAll('.btn-start-scale-preset').forEach(btn => {
            btn.addEventListener('click', () => {
                const scale = parseFloat(btn.getAttribute('data-scale'));
                if (scale && this.crossPlatform) {
                    this.crossPlatform.applyZoom(scale, true);
                    syncStartMenuState();
                }
            });
        });

        document.getElementById('btnStartResetZoom')?.addEventListener('click', () => {
            this.crossPlatform?.applyZoom?.(1.0, true);
            syncStartMenuState();
        });

        const chkStartAutoDpi = document.getElementById('chkStartAutoDpi');
        chkStartAutoDpi?.addEventListener('change', (e) => {
            this.crossPlatform?.setAutoDpi?.(e.target.checked);
            syncStartMenuState();
        });

        document.getElementById('btnStartToggleLite')?.addEventListener('click', () => {
            const currentLite = this.crossPlatform?.liteModeEnabled || false;
            this.crossPlatform?.setLiteMode?.(!currentLite, true);
            syncStartMenuState();
        });

        // Живой поиск
        searchInput?.addEventListener('input', (e) => {
            const query = e.target.value.trim().toLowerCase();
            if (clearBtn) clearBtn.classList.toggle('hidden', query.length === 0);

            if (query.length > 0 && viewPinned?.classList.contains('hidden') && viewFinder?.classList.contains('hidden')) {
                switchStartTab(tabPinned, viewPinned);
            }

            document.querySelectorAll('#startAppsGrid .start-app-item').forEach(item => {
                const text = item.innerText.toLowerCase();
                item.style.display = (!query || text.includes(query)) ? 'flex' : 'none';
            });

            document.querySelectorAll('#startRecentList > div').forEach(item => {
                const text = item.innerText.toLowerCase();
                item.style.display = (!query || text.includes(query)) ? 'flex' : 'none';
            });
        });

        clearBtn?.addEventListener('click', () => {
            if (searchInput) {
                searchInput.value = '';
                searchInput.focus();
                clearBtn.classList.add('hidden');
                document.querySelectorAll('#startAppsGrid .start-app-item, #startRecentList > div').forEach(item => {
                    item.style.display = 'flex';
                });
            }
        });
    }

    // =========================================================================
    // 4. УПРАВЛЕНИЕ ФОРМАТАМИ (STRATEGY DISPATCHER & ПОЛУАВТОМАТ)
    // =========================================================================

    static MODE_BTN_ACTIVE_CLS =
        'format-mode-btn px-2 py-1 rounded-md text-[11px] font-bold bg-blue-600 text-white cursor-pointer transition-colors';
    static MODE_BTN_IDLE_CLS =
        'format-mode-btn px-2 py-1 rounded-md text-[11px] font-semibold text-slate-400 hover:text-white cursor-pointer transition-colors';

    /**
     * Переключение активного драйвера формата (Накладная, Прайс-лист, Отказы)
     * @param {Object|string} driverOrId - Драйвер или строковый ID ('nakl', 'price', 'otkaz')
     * @param {Object|null} [customSchema=null] - Пользовательская схема колонок
     */
    setFormatDriver(driverOrId, customSchema = null) {
        const nextDriver = typeof driverOrId === 'string'
            ? FormatRegistry.getById(driverOrId)
            : (driverOrId || FormatRegistry.getById('nakl'));

        this._schemaTemplateDraft = null;
        const templateSelector = document.getElementById('schemaTemplateSelect');
        if (templateSelector) templateSelector.value = '';
        this.driver = nextDriver;
        this.schema = customSchema || this.driver.getSchema();
        this.activeEncoding = this.driver.defaultEncoding || 'cp866';

        if (!this.driver.enableFlk) {
            this.issues = [];
        }

        this._applyDriverUi();

        if (this.mainGrid) {
            this.mainGrid.initGrid(this.schema, this.records, this.issues, this.driver);
        }

        this._revalidateDocument(true);
    }

    /**
     * Безопасное переключение режима уже открытого документа без потери строк и данных
     * @param {'nakl'|'price'|'otkaz'} targetDriverId
     */
    switchFormatMode(targetDriverId) {
        const prevDriverId = this.driver?.id;
        if (!targetDriverId || prevDriverId === targetDriverId) return;

        const targetDriver = FormatRegistry.getById(targetDriverId);
        const targetSchema = targetDriver.getSchema();
        const todayIso = new Date().toISOString().split('T')[0];

        if (Array.isArray(this.records) && this.records.length > 0) {
            this.records = this.records.map(rec => {
                const draft = { ...rec };

                if (targetDriverId === 'price' || targetDriverId === 'otkaz') {
                    if (prevDriverId === 'nakl' && draft.PRICE2 !== undefined && draft.PRICE2 !== '') {
                        draft.PRICE = targetDriverId === 'price'
                            ? String(draft.PRICE2)
                            : PharmaMath.cleanDecimal(draft.PRICE2, 0);
                    }
                    const normalized = targetDriver.normalizeRecord(draft, targetSchema);
                    return { ...draft, ...normalized };
                }

                // Переход в 'nakl': восстанавливаем цену, суммы и обязательные реквизиты шапки
                const sourcePrice = prevDriverId === 'price' || prevDriverId === 'otkaz'
                    ? (draft.PRICE ?? draft.PRICE2)
                    : (draft.PRICE2 ?? draft.PRICE);
                const priceNum = PharmaMath.cleanDecimal(sourcePrice, 0);
                const qntNum = PharmaMath.cleanDecimal(draft.QNT, 1);

                if (priceNum > 0 && (prevDriverId === 'price' || !draft.PRICE2)) {
                    draft.PRICE2 = priceNum;
                }
                if (draft.QNT === undefined || draft.QNT === '') {
                    draft.QNT = qntNum;
                }
                if (priceNum > 0 && qntNum > 0 && (prevDriverId === 'price' || !draft.SUMSTR)) {
                    const nds = parseInt(draft.NDS, 10);
                    const fin = PharmaMath.calculateLine(qntNum, priceNum, Number.isInteger(nds) ? nds : 10);
                    draft.PRICE2N = fin.price2n;
                    draft.SUMSTR = fin.sumstr;
                    draft.SUMSNDS = fin.sumsnds;
                    if (draft.NDS === undefined || draft.NDS === '') draft.NDS = 10;
                }

                if (!draft.NDOC) draft.NDOC = String(this.metaHeader?.NDOC || '1');
                if (!draft.DATEDOC) draft.DATEDOC = this.metaHeader?.DATEDOC || todayIso;
                if (!draft.PODRCD) draft.PODRCD = String(this.metaHeader?.PODRCD || '001');
                if (!draft.BILLNUM) draft.BILLNUM = draft.NDOC;
                if (!draft.BILLDT) draft.BILLDT = draft.DATEDOC;

                return draft;
            });
        }

        this._hideFormatHint();
        this.setFormatDriver(targetDriver);
        this.crossPlatform?.playSound?.('click');
        this._showToast(`🔄 Режим документа: ${targetDriver.badgeText}`);
    }

    _showFormatHint(suggestedDriverId, reason = '') {
        const banner = document.getElementById('formatHintBanner');
        const textEl = document.getElementById('formatHintText');
        const btnAccept = document.getElementById('btnFormatHintAccept');
        if (!banner || !textEl || !btnAccept) return;

        const targetDriver = FormatRegistry.getById(suggestedDriverId);
        const modeTitles = { price: 'Прайс', otkaz: 'Отказы', nakl: 'Накладную' };
        const label = modeTitles[targetDriver.id] || targetDriver.badgeText;

        textEl.innerText = reason
            ? `Похоже, это ${targetDriver.badgeText} (${reason}). Переключить режим?`
            : `Похоже, это ${targetDriver.badgeText}. Переключить режим?`;
        btnAccept.innerText = `Переключить в ${label}`;
        btnAccept.onclick = () => this.switchFormatMode(suggestedDriverId);
        banner.classList.remove('hidden');
    }

    _hideFormatHint() {
        document.getElementById('formatHintBanner')?.classList.add('hidden');
    }

    _applyDriverUi() {
        const driverId = this.driver.id;
        const isNakl = driverId === 'nakl';
        const isPrice = driverId === 'price';

        const title = document.getElementById('winEditorTitle');
        if (title) title.innerText = this.driver.title;

        document.querySelectorAll('.nakl-only').forEach(el => el.classList.toggle('hidden', !isNakl));
        document.querySelectorAll('.price-only').forEach(el => el.classList.toggle('hidden', !isPrice));
        document.querySelectorAll('.dbf-save-only').forEach(el => el.classList.toggle('hidden', isPrice));

        const advisor = document.getElementById('advisorSidebar');
        if (advisor) advisor.classList.toggle('hidden', !this.driver.enableFlk);

        document.querySelectorAll('#formatModeSwitcher .format-mode-btn').forEach(btn => {
            const isActive = btn.dataset.format === driverId;
            btn.className = isActive
                ? PharmaGateWebOS.MODE_BTN_ACTIVE_CLS
                : PharmaGateWebOS.MODE_BTN_IDLE_CLS;
            btn.setAttribute('aria-pressed', String(isActive));
        });

        const badge = document.getElementById('winEditorFileBadge');
        if (badge) {
            const displayName = this.activeFileName || this.driver.defaultFileName;
            badge.innerText = isNakl
                ? displayName
                : `${displayName} · (${this.activeEncoding.toUpperCase()})`;
        }
    }

    runAutoRepair() {
        if (!this.driver?.enableFlk) {
            this._showToast(`ℹ️ Режим «${this.driver?.badgeText || 'Текущий'}» работает без правил ФЛК.`);
            return;
        }
        if (!Array.isArray(this.records) || this.records.length === 0) {
            this._showToast('⚠️ Документ пуст: нечего исправлять.');
            return;
        }

        const oldRecords = this.records.map(record => ({ ...record }));
        const { repairedRecords, fixedCount } = FLKEngine.autoRepairRecords(
            this.schema,
            this.records,
            this.activeProfileKey
        );

        if (fixedCount === 0) {
            this._revalidateDocument(true);
            this._showToast('✅ Ошибок для авто-ремонта не обнаружено.');
            return;
        }

        this._saveBatchDiff(oldRecords, repairedRecords, `Авто-Ремонт (${fixedCount})`);
        this.records = repairedRecords;
        this._isDirtySinceSnapshot = true;
        this.mainGrid?.updateData(this.records, this.schema, []);
        this._revalidateDocument(true);
        this.crossPlatform?.playSound?.('success');
        this._showToast(`🎉 Супер Авто-Ремонт 99% завершён: устранено ${fixedCount} замечаний!`);
    }

    _revalidateDocument(force = false) {
        if (this._flkDebounceTimer !== null) {
            clearTimeout(this._flkDebounceTimer);
            this._flkDebounceTimer = null;
        }
        if (!this.driver.enableFlk) {
            this.issues = [];
            if (this.mainGrid) this.mainGrid.updateIssues([]);
            this._renderIssueJournal();
            this._updateDocumentSummary();
            return;
        }

        const runFullAudit = () => {
            const allIssues = this._collectDocumentIssues();
            const severityWeights = { CRITICAL: 3, WARNING: 2, INFO: 1 };
            const merged = new Map();
            allIssues.forEach(issue => {
                const key = `${issue.rowIndex || 0}_${String(issue.field || '').trim().toUpperCase()}`;
                const current = merged.get(key);
                if (!current || (severityWeights[issue.severity] || 0) > (severityWeights[current.severity] || 0)) {
                    merged.set(key, issue);
                }
            });
            this.issues = Array.from(merged.values());
            if (this.mainGrid) this.mainGrid.updateIssues(allIssues);
            this._updateDocumentSummary();

            this._renderIssueJournal();
        };

        if (force || this.flkAuditMode === 'realtime') {
            runFullAudit();
            return;
        }

        // До следующего аудита не показываем устаревшие индексы/кнопки ремонта.
        this.issues = [];
        this.mainGrid?.updateIssues([], true);
        this._renderIssueJournal(true);
        this._updateDocumentSummary();

        if (this.flkAuditMode === 'manual' || this.flkAuditMode === 'debounce') {
            const pendingText = this.flkAuditMode === 'manual' ? '⏸️ Ждёт проверки (F5)' : '⏳ Проверка ФЛК…';
            for (const id of ['hudReadinessBadge', 'gadgetDocFlkStatus']) {
                const badge = document.getElementById(id);
                if (badge) { badge.innerText = pendingText; badge.className = 'text-amber-300 font-bold'; }
            }
            const progress = document.getElementById('readinessProgressBar');
            const percent = document.getElementById('readinessProgressPercent');
            if (progress) progress.style.width = '0%';
            if (percent) percent.innerText = '—';
            if (this.flkAuditMode === 'manual') return;
        }

        this._flkDebounceTimer = setTimeout(() => {
            this._flkDebounceTimer = null;
            if (this.flkAuditMode === 'debounce' && this.driver.enableFlk) runFullAudit();
        }, 800);
    }

    _collectDocumentIssues(records = this.records) {
        return [
            ...FLKEngine.validateDocument(this.schema, records, this.activeProfileKey),
            ...CommercialGuard.inspect(records, FLKEngine.getActiveRules(), this.metaHeader)
        ];
    }

    _renderIssueJournal(pending = false) {
        const list = document.getElementById('issuesListContainer');
        if (!list) return;
        list.replaceChildren();
        const note = text => {
            const element = document.createElement('div');
            element.className = 'grid-issue-note';
            element.textContent = text;
            list.append(element);
        };
        if (pending) { note('Замечания будут обновлены после проверки ФЛК.'); return; }
        if (!this.issues.length) { if (this.driver.enableFlk) note('Замечаний нет.'); return; }
        const MAX_VISIBLE_ISSUES = 100;
        for (const issue of this.issues.slice(0, MAX_VISIBLE_ISSUES)) {
            const card = document.createElement('div');
            card.className = `grid-issue-card grid-issue-${String(issue.severity).toLowerCase()}`;
            const validRow = Number.isInteger(issue.rowIndex) && issue.rowIndex > 0 && issue.rowIndex <= this.records.length;
            const go = document.createElement(validRow ? 'button' : 'div');
            go.className = 'grid-issue-go';
            if (validRow) {
                go.type = 'button';
                go.title = 'Перейти к строке и ячейке';
                const navigate = async () => {
                    if (!this.issues.includes(issue)) return;
                    if (!await this.mainGrid?.teleportToIssue(issue)) this._showToast('⚠️ Строка недоступна. Повторите проверку ФЛК.');
                };
                card.addEventListener('click', navigate);
            }
            const heading = document.createElement('b');
            heading.textContent = `${issue.severity === 'CRITICAL' ? '🔴' : issue.severity === 'WARNING' ? '🟡' : 'ℹ️'} Стр. ${issue.rowIndex || 'Шапка'} [${issue.field}]: `;
            go.append(heading, document.createTextNode(String(issue.userText ?? '')));
            card.append(go);
            if (validRow && FLKEngine.getSafeIssueRepair(issue, this.records, this.schema)) {
                const fix = document.createElement('button');
                fix.type = 'button';
                fix.className = 'grid-issue-fix';
                fix.textContent = 'Починить';
                fix.title = 'Исправить только эту запись; доступна отмена Ctrl+Z';
                fix.addEventListener('click', event => {
                    event.stopPropagation();
                    this._repairSingleIssue(issue);
                });
                card.append(fix);
            }
            list.append(card);
        }
        if (this.issues.length > MAX_VISIBLE_ISSUES) note(`Показаны первые ${MAX_VISIBLE_ISSUES} из ${this.issues.length} замечаний.`);
    }

    _repairSingleIssue(issue) {
        if (!this.driver.enableFlk || !this.issues.includes(issue)) return false;
        const index = issue.rowIndex - 1;
        const key = item => JSON.stringify([item.rowIndex, item.field, item.code, item.techText]);
        const currentIssues = this._collectDocumentIssues();
        const fresh = currentIssues.find(item => key(item) === key(issue) && item.fixable === true);
        const changes = FLKEngine.getSafeIssueRepair(fresh, this.records, this.schema);
        if (!changes) {
            this._revalidateDocument(true);
            this._showToast('⚠️ Требуются исходные данные или повторная проверка.');
            return false;
        }
        const before = { ...this.records[index] };
        const after = { ...before, ...changes };
        const candidate = this.records.slice();
        candidate[index] = after;
        const nextIssues = this._collectDocumentIssues(candidate);
        const existingCritical = new Set(currentIssues.filter(item => item.severity === 'CRITICAL').map(key));
        if (nextIssues.some(item => key(item) === key(fresh) || (item.severity === 'CRITICAL' && !existingCritical.has(key(item))))) {
            this._showToast('⚠️ Исправление не устраняет замечание или создаёт новую критическую ошибку. Нужна ручная проверка.');
            return false;
        }
        const patch = { type: 'ROW_PATCH', index, before, after, label: `ФЛК: строка ${index + 1}, ${issue.field}` };
        this.records[index] = after;
        this.history.pushPatch(patch);
        this._isDirtySinceSnapshot = true;
        this.mainGrid?.applyHistoryPatchToView(patch, this.records);
        this._updateUndoCounter?.();
        this._revalidateDocument(true);
        this._showToast(`✅ Строка ${index + 1}: исправление применено (Ctrl+Z — отмена).`);
        return true;
    }

    _updateDocumentSummary() {
        const summary = this.driver.computeSummary(this.records, this.issues);
        const topBarDoc = document.getElementById('topBarDocName');
        if (topBarDoc) topBarDoc.innerText = this.activeFileName || this.driver.defaultFileName;

        const hudSum = document.getElementById('hudTotalSum');
        const hudCount = document.getElementById('hudItemsCount');
        const hudBadge = document.getElementById('hudReadinessBadge');
        const bar = document.getElementById('readinessProgressBar');
        const pct = document.getElementById('readinessProgressPercent');

        if (hudSum) hudSum.innerText = `${summary.totalSum.toFixed(2)} ₽`;
        if (hudCount) hudCount.innerText = `${summary.count}`;
        if (hudBadge) {
            hudBadge.innerText = summary.hudBadgeText;
            hudBadge.className = summary.hudBadgeClass;
        }
        if (bar) {
            bar.style.width = summary.progressBarWidth;
            bar.className = `${summary.progressColorClass} h-full w-full transition-all`;
        }
        if (pct) pct.innerText = summary.readinessPercent;

        // Синхронизация с виджетом рабочего стола
        const gDocName = document.getElementById('gadgetDocName');
        const gDocCount = document.getElementById('gadgetDocCount');
        const gDocSum = document.getElementById('gadgetDocSum');
        const gDocFlk = document.getElementById('gadgetDocFlkStatus');

        if (gDocName) gDocName.innerText = this.activeFileName || this.driver.defaultFileName;
        if (gDocCount) gDocCount.innerText = String(summary.count);
        if (gDocSum) gDocSum.innerText = `${summary.totalSum.toFixed(2)} ₽`;
        if (gDocFlk) {
            gDocFlk.innerText = summary.hudBadgeText;
            gDocFlk.className = summary.gadgetStatusClass;
        }
    }

    // =========================================================================
    // 4.1. ОПЕРАЦИИ С ПРАЙС-ЛИСТАМИ (PRICE.DBF)
    // =========================================================================

    createPriceList() {
        this.history.clear();
        this._updateUndoCounter?.();
        this.records = [];
        this.metaHeader = {};
        this.activeFileName = "PRICE.DBF";
        this.setFormatDriver(FormatRegistry.getById('price'));

        if (this.mainGrid) {
            this.mainGrid.addRow();
            this.records = this.mainGrid.getRecords();
        }

        this._updateDocumentSummary();
        this.openApp('winEditor');

        const badge = document.getElementById('winEditorFileBadge');
        if (badge) badge.innerText = "PRICE.DBF · новый прайс (CP866)";

        this._showToast("🏷️ Создан новый прайс-лист PRICE.DBF (11 полей, CP866). Добавьте позиции и сохраните.");
    }

    addPriceRow() {
        if (this.driver.id !== 'price' || !this.mainGrid) return;
        this.mainGrid.addRow();
        this.records = this.mainGrid.getRecords();
        this._updateDocumentSummary();
    }

    deletePriceRows() {
        if (this.driver.id !== 'price' || !this.mainGrid) return;
        const removed = this.mainGrid.deleteSelectedRows();
        if (removed === 0) return this._showToast("⚠️ Выделите строки прайса для удаления (клик по номеру строки).");
        this.records = this.mainGrid.getRecords();
        this._updateDocumentSummary();
        this._showToast(`🗑️ Удалено строк прайса: ${removed}`);
    }

    exportPriceToExcel() {
        if (!this.records.length) return this._showToast("⚠️ Прайс-лист пуст!");
        if (!window.XLSX) return this._showToast("❌ Библиотека SheetJS не подключена.");

        const headers = this.schema.fields.map(f => f.userName || f.name);
        const rows = this.records.map(r => this.schema.fields.map(f => r[f.name.toUpperCase()] ?? r[f.name] ?? ""));
        const ws = window.XLSX.utils.aoa_to_sheet([headers, ...rows]);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, "PRICE");
        window.XLSX.writeFile(wb, (this.activeFileName || "PRICE.DBF").replace(/\.dbf$/i, "") + ".xlsx");
        this._showToast("📄 Прайс-лист экспортирован в Excel!");
    }

    _bindPriceMode() {
        document.getElementById('btnCreatePriceDbf')?.addEventListener('click', () => this.createPriceList());
        document.getElementById('btnPriceAddRow')?.addEventListener('click', () => this.addPriceRow());
        document.getElementById('btnPriceDeleteRows')?.addEventListener('click', () => this.deletePriceRows());
        document.getElementById('btnPriceSaveDbf')?.addEventListener('click', () => this.saveDocumentFile());
        document.getElementById('btnPriceExportXlsx')?.addEventListener('click', () => this.exportPriceToExcel());
    }
    // =========================================================================
    // 4.2. ПРИВЯЗКА ДЕЙСТВИЙ РЕДАКТОРА И ТУЛБАРА
    // =========================================================================

    _bindEditorActions() {
        // 1. Переключатель форматов на лету (Накладная / Прайс / Отказы)
        document.querySelectorAll('#formatModeSwitcher .format-mode-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetFormat = btn.dataset.format;
                if (targetFormat) this.switchFormatMode(targetFormat);
            });
        });

        document.getElementById('btnFormatHintDismiss')?.addEventListener('click', () => {
            this._hideFormatHint();
        });

        // 2. Управление историей и профилями сетей
        document.getElementById('btnEditorUndo')?.addEventListener('click', () => this.undo());
        document.getElementById('btnEditorRedo')?.addEventListener('click', () => this.redo());

        document.getElementById('profileSelect')?.addEventListener('change', (e) => {
            this.activeProfileKey = e.target.value;
            this._revalidateDocument();
            const trayNet = document.getElementById('traySummaryNet');
            if (trayNet) {
                const names = {
                    neofarm: 'НЕО-ФАРМ',
                    rigla: 'Ригла',
                    katren: 'Катрен',
                    pharm366: '36.6',
                    april: 'Апрель',
                    stolichki: 'Столички',
                    doctor_stoletov: 'Доктор Столетов / Самсон-Фарма',
                    universal_1251: 'Win-1251'
                };
                trayNet.innerText = names[this.activeProfileKey] || this.activeProfileKey;
            }
            this._showToast(`🎯 Шлюз сети: ${ProfileManager.getProfile(this.activeProfileKey).title}`);
        });

        // 3. Открытие файлов
        const fileInput = document.getElementById('fileInput');
        document.getElementById('btnOpenFile')?.addEventListener('click', () => {
            if (this.crossPlatform) {
                this.crossPlatform.openNativeFileDialog();
            } else {
                fileInput?.click();
            }
        });

        fileInput?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (file) {
                await this.loadFile(file);
                fileInput.value = '';
            }
        });

        // 4. Мастера, Демо и Авто-Ремонт
        document.getElementById('btnOpenCreateWizard')?.addEventListener('click', () => {
            this.openApp('winWizard');
        });

        document.getElementById('btnLoadDemoInvoice')?.addEventListener('click', () => {
            this.crossPlatform?.generateDemoPharmaInvoice?.(50);
        });

        document.getElementById('btnAutoRepair')?.addEventListener('click', () => {
            this.runAutoRepair();
        });

        // 5. Сохранение и юридический экспорт
        document.getElementById('btnSaveDbf')?.addEventListener('click', () => {
            this.saveDocumentFile();
        });

        document.getElementById('btnExportTorg12')?.addEventListener('click', () => {
            if (!this.records.length) return this._showToast("⚠️ Документ пуст!");
            Torg12ExcelGenerator.generate(this.records, {
                ndoc: this.records[0]?.NDOC,
                datedoc: this.records[0]?.DATEDOC
            });
            this._showToast("📄 Накладная ТОРГ-12 выгружена в Excel!");
        });

        document.getElementById('btnExportUpd')?.addEventListener('click', () => {
            if (!this.records.length) return this._showToast("⚠️ Документ пуст!");
            UpdFns970Generator.downloadXml(this.records, this.metaHeader);
            this._showToast("📑 Титул продавца XML УПД 970@ (Windows-1251) сформирован!");
        });

        // 6. Быстрый поиск по сетке
        document.getElementById('gridSearchInput')?.addEventListener('input', (e) => {
            this.mainGrid?.searchAndSelect(e.target.value);
        });

        document.getElementById('gridFontSizeSwitcher')?.querySelectorAll('[data-grid-font]').forEach(button => {
            button.addEventListener('click', () => this.mainGrid?.setFontSize(button.dataset.gridFont));
        });
        document.getElementById('gridQuickFilters')?.querySelectorAll('[data-grid-filter]').forEach(button => {
            button.addEventListener('click', () => this.mainGrid?.applyQuickFilter(button.dataset.gridFilter));
        });

        // 7. Пакетная работа с НДС
        document.getElementById('btnVat10')?.addEventListener('click', () => {
            this.mainGrid?.applyVatToSelection(10);
            this._showToast("🏷️ НДС 10% применен к выделенным строкам!");
        });

        document.getElementById('btnVat0')?.addEventListener('click', () => {
            this.mainGrid?.applyVatToSelection(0);
            this._showToast("🏷️ 0% НДС (Медизделия) применен к выделенным строкам!");
        });

        document.getElementById('btnCopyTsv')?.addEventListener('click', async () => {
            const ok = await this.mainGrid?.copySelectionToClipboard();
            if (ok) this._showToast("📋 Таблица скопирована в буфер для Excel (TSV)!");
        });
    }

    // =========================================================================
    // 4.3. АСИНХРОННЫЙ ИМПОРТ И ЭКСПОРТ (WEB WORKER PIPELINE)
    // =========================================================================

    _getImportWorker() {
        if (!this.importWorker && typeof Worker !== 'undefined') {
            try {
                this.importWorker = new Worker('./js/workers/import_worker.js', { type: 'module' });
            } catch (error) {
                console.warn('[PharmaGate] Ошибка создания модуля Worker импорта:', error);
            }
        }
        return this.importWorker;
    }

    async _parseFileInWorker(file) {
        const worker = this._getImportWorker();
        if (!worker) throw new Error('FALLBACK');

        const taskId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const buffer = await file.arrayBuffer();

        const progressToast = document.createElement('div');
        progressToast.className = 'fixed bottom-16 right-8 z-50 bg-[#0e1422] text-white border border-blue-500/60 px-4 py-3 rounded-xl shadow-2xl text-xs font-semibold w-72 space-y-1.5';

        const header = document.createElement('div');
        header.className = 'flex justify-between items-center';
        const title = document.createElement('span');
        title.className = 'truncate pr-2';
        title.textContent = `⏳ Импорт: ${file.name}`;
        const percent = document.createElement('span');
        percent.className = 'font-mono text-blue-400';
        percent.id = `impPct_${taskId}`;
        percent.textContent = '10%';
        header.append(title, percent);

        const track = document.createElement('div');
        track.className = 'w-full h-1.5 bg-slate-800 rounded-full overflow-hidden';
        const bar = document.createElement('div');
        bar.className = 'h-full bg-blue-500 transition-all duration-150';
        bar.id = `impBar_${taskId}`;
        bar.style.width = '10%';
        track.appendChild(bar);

        const stage = document.createElement('div');
        stage.className = 'text-[10px] text-slate-400 truncate';
        stage.id = `impStage_${taskId}`;
        stage.textContent = 'Подготовка потока...';
        progressToast.append(header, track, stage);
        document.body.appendChild(progressToast);

        return new Promise((resolve, reject) => {
            const cleanup = () => {
                worker.removeEventListener('message', onMessage);
                worker.removeEventListener('error', onError);
                worker.removeEventListener('messageerror', onMessageError);
                setTimeout(() => progressToast.remove(), 250);
            };

            const onMessage = event => {
                const message = event.data;
                if (!message || message.taskId !== taskId) return;

                if (message.type === 'progress') {
                    const pct = document.getElementById(`impPct_${taskId}`);
                    const progressBar = document.getElementById(`impBar_${taskId}`);
                    const stageText = document.getElementById(`impStage_${taskId}`);
                    if (pct) pct.textContent = `${message.percent}%`;
                    if (progressBar) progressBar.style.width = `${message.percent}%`;
                    if (stageText) stageText.textContent = message.stage;
                } else if (message.type === 'done') {
                    cleanup();
                    resolve(message.result);
                } else if (message.type === 'needs_mapping') {
                    cleanup();
                    resolve({ needsMapping: true, ...message.result });
                } else if (message.type === 'fallback') {
                    cleanup();
                    reject(new Error('FALLBACK'));
                } else if (message.type === 'error') {
                    cleanup();
                    reject(new Error(message.message || 'Ошибка парсинга в Worker'));
                }
            };

            const resetWorker = event => {
                console.warn('[PharmaGate] Ошибка потока Worker импорта, откат на основной поток:', event?.message || event);
                cleanup();
                worker.terminate();
                if (this.importWorker === worker) this.importWorker = null;
                reject(new Error('FALLBACK'));
            };
            const onError = resetWorker;
            const onMessageError = resetWorker;

            worker.addEventListener('message', onMessage);
            worker.addEventListener('error', onError);
            worker.addEventListener('messageerror', onMessageError);

            const naklSchema = FormatRegistry.getById('nakl').getSchema();
            const learnedSynonyms = JSON.parse(localStorage.getItem('pharmagate_custom_column_synonyms') || '{}');
            try {
                worker.postMessage({
                    taskId,
                    action: 'IMPORT_FILE',
                    payload: {
                        buffer,
                        fileName: file.name,
                        defaultNaklSchema: { fields: naklSchema.fields },
                        learnedSynonyms
                    }
                }, [buffer]);
            } catch (error) {
                console.warn('[PharmaGate] Ошибка передачи буфера Worker импорта:', error);
                cleanup();
                reject(new Error('FALLBACK'));
            }
        });
    }

    async _importFileFallback(file) {
        const naklSchema = FormatRegistry.getById('nakl').getSchema();
        const ext = (file.name || '').split('.').pop().toLowerCase();

        if (/\.dbf$/i.test(file.name || '')) {
            const buffer = await file.arrayBuffer();
            let parsed = WebDBFEngine.readDBF(buffer);
            const detectedDriver = FormatRegistry.detectByFields(parsed.fields);

            if (detectedDriver.id !== 'nakl') {
                const encoding = (parsed.languageByte === 0x00 || parsed.languageByte === undefined)
                    ? detectedDriver.defaultEncoding
                    : parsed.activeEncoding;
                if (encoding === 'cp866' && parsed.activeEncoding !== 'cp866') {
                    try { parsed = WebDBFEngine.readDBF(buffer, 'cp866'); } catch (_) {}
                }

                const schema = detectedDriver.getSchema(parsed.fields);
                return {
                    driverId: detectedDriver.id,
                    customSchemaFields: parsed.fields.map(field => ({
                        name: field.name,
                        type: field.type,
                        length: field.length,
                        decimal: field.decimal
                    })),
                    encoding,
                    records: parsed.records.map(record => detectedDriver.normalizeRecord(record, schema)),
                    metaHeader: {},
                    canonicalHeaders: schema.fields.map(field => field.name)
                };
            }

            const report = await UniversalImporter.importFile(buffer, file.name, naklSchema);
            const analysis = FormatRegistry.scoreFormat?.(parsed.fields.map(f => f.name), file.name, report.mappedRecords);

            return {
                driverId: 'nakl',
                suggestedDriverId: analysis?.driverId !== 'nakl' ? analysis?.driverId : null,
                suggestionReason: analysis?.driverId !== 'nakl' ? analysis?.reason : '',
                encoding: parsed.activeEncoding,
                records: report.mappedRecords,
                metaHeader: report.metaHeader || {},
                canonicalHeaders: report.canonicalHeaders
            };
        }

        const report = await UniversalImporter.importFile(file, file.name, naklSchema);
        const analysis = FormatRegistry.scoreFormat?.(report.rawHeaders || [], file.name, report.mappedRecords);

        return {
            driverId: 'nakl',
            suggestedDriverId: analysis?.driverId !== 'nakl' ? analysis?.driverId : null,
            suggestionReason: analysis?.driverId !== 'nakl' ? analysis?.reason : '',
            encoding: ext === 'xml' ? 'cp866' : (ext === 'accdb' || ext === 'mdb' ? 'cp1251' : 'cp866'),
            records: report.mappedRecords,
            metaHeader: report.metaHeader || {},
            canonicalHeaders: report.canonicalHeaders
        };
    }

    /**
     * Универсальная загрузка любого файла (DBF, Excel, XML, JSON, CSV)
     * с авто-определением драйвера формата и показом подсказки при сомнениях
     * @param {File|Blob} file 
     */
    async loadFile(file) {
        if (this._accessBusy) { this._showToast('Операция Access ещё выполняется.'); return; }
        if (AccessWasmDriver.isAccessFile(file?.name)) {
            try { await this._openAccessExplorer(file); }
            catch (e) { console.error(e); this._showToast(`❌ Access: ${e.message}`); }
            return;
        }
        this._closeAccessExplorer();
        try {
            let result;
            try {
                result = await this._parseFileInWorker(file);
            } catch (workerError) {
                if (workerError.message !== 'FALLBACK') throw workerError;
                result = await this._importFileFallback(file);
            }

            if (result.needsMapping) {
                const naklSchema = FormatRegistry.getById('nakl').getSchema();
                const mapped = await ColumnMapperModal.open({
                    rawHeaders: result.rawHeaders,
                    rawRecords: result.rawRecords,
                    schema: naklSchema,
                    fileName: file.name
                });
                if (!mapped) {
                    this._showToast('Импорт отменён пользователем.');
                    return;
                }
                result = {
                    driverId: 'nakl',
                    encoding: 'cp866',
                    records: mapped,
                    metaHeader: result.metaHeader || {},
                    canonicalHeaders: naklSchema.fields.map(field => field.name)
                };
            }

            this.history.clear();
            this._updateUndoCounter?.();

            const targetDriver = FormatRegistry.getById(result.driverId);
            const customSchema = result.customSchemaFields
                ? targetDriver.getSchema(result.customSchemaFields)
                : null;

            this.records = result.records || [];
            this._isDirtySinceSnapshot = true;
            this.metaHeader = result.metaHeader || {};
            this.activeFileName = file.name;
            this.setFormatDriver(targetDriver, customSchema);
            this.activeEncoding = result.encoding || targetDriver.defaultEncoding;

            if (targetDriver.id === 'nakl') {
                const detected = ProfileManager.detectBestProfile(
                    result.canonicalHeaders || [],
                    this.records,
                    this.metaHeader
                );
                if (detected) {
                    this.activeProfileKey = detected;
                    const sel = document.getElementById('profileSelect');
                    if (sel) sel.value = detected;
                }
            }

            this._revalidateDocument(true);

            // Обработка подсказки полуавтомата
            if (result.suggestedDriverId && result.suggestedDriverId !== targetDriver.id) {
                this._showFormatHint(result.suggestedDriverId, result.suggestionReason || '');
            } else {
                this._hideFormatHint();
            }

            const badge = document.getElementById('winEditorFileBadge');
            if (badge) {
                badge.innerText = targetDriver.id === 'nakl'
                    ? file.name
                    : `${file.name} · (${this.activeEncoding.toUpperCase()})`;
            }

            this._showToast(`✅ '${file.name}' загружен (${this.records.length} строк).`);
        } catch (e) {
            console.error(e);
            this._showToast(`❌ Ошибка чтения файла: ${e.message}`);
        }
    }

    // Access operations run in an isolated JS worker; no backend or WASM reader.
    _runAccessWorker(action, buffer, tableName = null) {
        return new Promise((resolve, reject) => {
            let worker;
            try { worker = new Worker(new URL('./workers/access_worker.js', import.meta.url), { type: 'module' }); }
            catch (error) { reject(new Error('Браузер не поддерживает локальные ES-модули Worker.', { cause: error })); return; }
            let finished = false;
            const finish = (error, value) => {
                if (finished) return;
                finished = true; clearTimeout(timer); worker.terminate();
                if (error) reject(error); else resolve(value);
            };
            const timer = setTimeout(() => finish(new Error('Превышено время чтения Access (120 с). Возможно, база слишком велика или повреждена.')), 120000);
            worker.onmessage = ({ data }) => data?.ok ? finish(null, data.value) : finish(new AccessDatabaseError(data?.code || 'READ', data?.message || 'Ошибка чтения Access'));
            worker.onerror = () => finish(new Error('Не удалось запустить локальный Access Worker. Проверьте установку модуля.'));
            worker.onmessageerror = () => finish(new Error('Ошибка передачи результата Access.'));
            // Do not transfer the session buffer: all four actions need the original bytes.
            try { worker.postMessage({ action, buffer, tableName }); }
            catch (error) { finish(error); }
        });
    }

    _closeAccessExplorer() {
        const modal = document.getElementById('accessExplorerModal');
        if (modal?.open) modal.close();
        this._accessSession = null;
        document.getElementById('accessExplorerTables')?.replaceChildren();
    }

    async _openAccessExplorer(file) {
        if (this._accessBusy) return;
        this._closeAccessExplorer();
        const modal = document.getElementById('accessExplorerModal');
        const list = document.getElementById('accessExplorerTables');
        const status = document.getElementById('accessExplorerStatus');
        const close = document.getElementById('accessExplorerClose');
        if (!modal || !list || !status || !close) throw new Error('Не установлена разметка Access Explorer.');
        this._accessBusy = true; close.disabled = true;
        document.getElementById('accessExplorerFile').textContent = file.name;
        status.textContent = 'Чтение каталога и подсчёт записей…';
        close.onclick = () => { if (!this._accessBusy) this._closeAccessExplorer(); };
        modal.oncancel = event => { event.preventDefault(); if (!this._accessBusy) this._closeAccessExplorer(); };
        try {
            modal.showModal();
            const buffer = await file.arrayBuffer();
            const info = await this._runAccessWorker('inspect', buffer);
            this._accessSession = { buffer, fileName: file.name, info };
            status.textContent = `${info.format} · ${info.tables.length} локальных таблиц${info.linkedTables?.length ? ` · ${info.linkedTables.length} связанных таблиц пропущено (данные вне файла)` : ''}`;
            if (!info.tables.length) status.textContent += ' · Пользовательских таблиц нет.';
            for (const table of info.tables) {
                const card = document.createElement('article'); card.className = 'access-explorer-table';
                const title = document.createElement('h3'); title.textContent = table.name;
                const count = document.createElement('p'); count.textContent = table.rowCount == null ? 'Число строк неизвестно' : `${table.rowCount.toLocaleString('ru-RU')} строк · ${table.columns.length} полей`;
                const details = document.createElement('details');
                const summary = document.createElement('summary'); summary.textContent = 'Схема колонок';
                const schema = document.createElement('div'); schema.className = 'access-explorer-schema';
                schema.textContent = table.columns.map(c => `${c.name} — ${c.type}${c.size ? ` (${c.size})` : ''}`).join('\n');
                details.append(summary, schema); card.append(title, count, details);
                if (table.error) { const error = document.createElement('p'); error.textContent = table.error; card.append(error); }
                const actions = document.createElement('div'); actions.className = 'access-explorer-actions';
                for (const [action, label] of [['edi','Открыть в EDI-редакторе'], ['sqlite','Загрузить в SQLite Mini-ERP'], ['dbf','Экспорт в DBF'], ['xlsx','Экспорт в XLSX']]) {
                    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
                    button.disabled = Boolean(table.error || !table.columns.length); button.dataset.unavailable = button.disabled ? '1' : '0';
                    button.onclick = () => this._accessTableAction(table, action); actions.append(button);
                }
                card.append(actions); list.append(card);
            }
        } catch (error) { status.textContent = error.message; throw error; }
        finally { this._accessBusy = false; close.disabled = false; }
    }

    async _accessTableAction(table, action) {
        const session = this._accessSession;
        if (!session || this._accessBusy || table.error || !session.info.tables.includes(table)) return;
        const modal = document.getElementById('accessExplorerModal');
        const status = document.getElementById('accessExplorerStatus');
        const buttons = Array.from(modal.querySelectorAll('button'));
        this._accessBusy = true; buttons.forEach(b => b.disabled = true);
        status.textContent = `Чтение таблицы «${table.name}»…`;
        let completed = false;
        try {
            const records = await this._runAccessWorker('read', session.buffer, table.name);
            if (records.length !== table.rowCount) throw new Error('Число записей не совпало с результатом инспекции. Импорт остановлен.');
            const stem = `${accessFileName(session.fileName.replace(/\.(mdb|accdb)$/i, ''))}_${accessFileName(table.name)}`;
            if (action === 'edi') {
                const driver = selectAccessFormat(table, records, session.fileName);
                const schema = driver.getSchema();
                // A native dialog is in the top layer; hide it before displaying the existing mapper.
                modal.close();
                const mapped = await ColumnMapperModal.open({ rawHeaders: table.columns.map(c => c.name), rawRecords: records.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array || typeof v === 'bigint' ? accessText(v) : v]))), schema, fileName: `${session.fileName} / ${table.name}`, preserveMissing: true });
                if (!mapped) { status.textContent = 'Импорт отменён. Исходный документ не изменён.'; return; }
                this.history.clear(); this._updateUndoCounter?.();
                this.records = mapped.map(r => driver.normalizeRecord(r, schema)); this.metaHeader = {};
                this._isDirtySinceSnapshot = true; this.activeFileName = `${stem}.dbf`;
                if (driver.id === 'nakl') {
                    const detected = ProfileManager.detectBestProfile(schema.fields.map(f => f.name), this.records, this.metaHeader);
                    if (detected) { this.activeProfileKey = detected; const select = document.getElementById('profileSelect'); if (select) select.value = detected; }
                }
                this.setFormatDriver(driver, schema); this.activeEncoding = 'cp1251';
                this._hideFormatHint();
                const badge = document.getElementById('winEditorFileBadge'); if (badge) badge.textContent = `${session.fileName} / ${table.name}`;
                this.openApp('winEditor'); this._revalidateDocument(true);
                this._showToast(`✅ Access → EDI: ${mapped.length} строк (${driver.title}).`); completed = true;
            } else if (action === 'sqlite') {
                const result = await SQLiteWasmService.importAccessTable(session.fileName, table, records);
                this._erpSqlResult = null; this._erpAccessId = result.id; this._erpAccessOffset = 0;
                const search = document.getElementById('erpSearchInput'); if (search) search.value = '';
                this.openApp('winDb');
                this._showToast(`✅ SQLite: ${result.rowCount} строк.${result.persisted ? '' : ' ⚠️ Снимок IndexedDB не сохранён.'}`); completed = true;
            } else if (action === 'dbf') {
                const { buffer, aliases } = makeAccessDbf(table.columns, records);
                WebDBFEngine.downloadAsFile(buffer, `${stem}.dbf`);
                const renamed = aliases.filter(a => a.source !== a.dbf);
                status.textContent = `DBF CP1251: ${records.length} строк. ${renamed.length ? 'Имена полей: ' + renamed.map(a => `${a.source} → ${a.dbf}`).join('; ') + '. ' : ''}NULL и пустые текстовые значения неразличимы в DBF.`;
            } else if (action === 'xlsx') {
                const workbook = makeAccessWorkbook(window.XLSX, table.name, table.columns, records);
                window.XLSX.writeFile(workbook, `${stem}.xlsx`); status.textContent = `XLSX: ${records.length} строк.`;
            } else throw new Error('Неизвестное действие Access');
        } catch (error) { console.error(error); status.textContent = error.message; this._showToast(`❌ Access: ${error.message}`); }
        finally {
            this._accessBusy = false;
            if (completed) this._closeAccessExplorer();
            else {
                buttons.forEach(b => b.disabled = b.dataset.unavailable === '1');
                if (!modal.open && this._accessSession === session) modal.showModal();
            }
        }
    }

    _exportDbfInWorker(fieldsMeta, records, encoding, languageByte = null) {
        return new Promise((resolve, reject) => {
            const worker = this._getImportWorker();
            if (!worker) return reject(new Error('FALLBACK'));

            const taskId = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const onMsg = event => {
                const msg = event.data;
                if (!msg || msg.taskId !== taskId) return;
                worker.removeEventListener('message', onMsg);
                worker.removeEventListener('error', onErr);
                if (msg.type === 'done') resolve(msg.result.buffer);
                else reject(new Error(msg.message || 'FALLBACK'));
            };
            const onErr = () => {
                worker.removeEventListener('message', onMsg);
                worker.removeEventListener('error', onErr);
                reject(new Error('FALLBACK'));
            };
            worker.addEventListener('message', onMsg);
            worker.addEventListener('error', onErr);
            worker.postMessage({
                taskId,
                action: 'EXPORT_DBF',
                payload: { fieldsMeta, records, encoding, languageByte }
            });
        });
    }

    async saveDocumentFile() {
        const prof = ProfileManager.getProfile(this.activeProfileKey);
        const hasNetworkExportSchema = Boolean(prof.dbfFields);
        const encoding = hasNetworkExportSchema
            ? prof.targetEncoding
            : this.crossPlatform?.activeEncoding || this.driver.defaultEncoding || prof.targetEncoding || 'cp866';
        const sourceFileName = this.activeFileName || this.driver.defaultFileName;
        const defaultFileName = /\.dbf$/i.test(sourceFileName)
            ? sourceFileName
            : `${sourceFileName.replace(/\.[^.]*$/, '')}.dbf`;
        const fileName = ProfileManager.getOutputFileName(this.activeProfileKey, defaultFileName, this.records);

        const normalizedRecords = ProfileManager.serializeRecords(
            this.activeProfileKey,
            this.driver.serializeForDbf(this.records, this.schema)
        );
        const fieldsMeta = ProfileManager.getDbfFields(this.activeProfileKey, this.schema);
        const languageByte = hasNetworkExportSchema ? prof.langByte : null;

        if (normalizedRecords.length > 3000) {
            this._showToast(`⏳ Сборка DBF (${normalizedRecords.length} строк) в фоне...`);
        }

        let buf;
        try {
            buf = await this._exportDbfInWorker(fieldsMeta, normalizedRecords, encoding, languageByte);
        } catch (_) {
            const fields = fieldsMeta.map(f => new DBFFieldDescriptor(f.name, f.type, f.length, f.decimal));
            buf = WebDBFEngine.writeDBF(fields, normalizedRecords, encoding, languageByte);
        }
        const blob = new Blob([buf], { type: 'application/x-dbf' });

        if (this.crossPlatform) {
            const saved = await this.crossPlatform.saveNativeFileDialog(fileName, blob);
            if (!saved) return;
        } else {
            WebDBFEngine.downloadAsFile(buf, fileName);
        }
        this._isDirtySinceSnapshot = false;
        this._showToast(`💾 Файл DBF '${fileName}' сохранен (${encoding.toUpperCase()})!`);
    }

    downloadDbf() {
        this.saveDocumentFile();
    }

    _updateSelectionStatus(selectedRows) {
        const count = selectedRows ? selectedRows.length : 0;
        const badge = document.getElementById('winEditorFileBadge');
        if (badge && count > 0) {
            badge.innerText = `Выделено: ${count} из ${this.records.length}`;
        }
    }

    // =========================================================================
    // 4.4. МАШИНА ВРЕМЕНИ (UNDO / REDO)
    // =========================================================================

    _saveBatchDiff(oldRecords, newRecords, label = 'Массовое изменение') {
        this.history.pushBatchDiff(oldRecords, newRecords, label);
        this._updateUndoCounter?.();
    }

    undo() {
        const result = this.history.undo(this.records);
        if (!result) {
            this._showToast('↩️ Нет действий для отмены');
            return;
        }
        this.records = result.records;
        this._isDirtySinceSnapshot = true;
        this.mainGrid?.applyHistoryPatchToView(result.patch, this.records);
        this._revalidateDocument(true);
        this._updateUndoCounter?.();
        this._showToast(`⏪ Отмена: ${result.patch?.label || 'действие'}`);
    }

    redo() {
        const result = this.history.redo(this.records);
        if (!result) {
            this._showToast('↪️ Нет отменённых действий для повтора');
            return;
        }
        this.records = result.records;
        this._isDirtySinceSnapshot = true;
        this.mainGrid?.applyHistoryPatchToView(result.patch, this.records);
        this._revalidateDocument(true);
        this._updateUndoCounter?.();
        this._showToast(`⏩ Повтор: ${result.patch?.label || 'действие'}`);
    }
    // =========================================================================
    // 5. КОНСТРУКТОР СХЕМЫ (ACCESS & DBASE TABLE DESIGNER)
    // =========================================================================

    _designerSchema() { return this._schemaTemplateDraft?.schema || this.schema; }
    _designerEncoding() {
        const profile = ProfileManager.getProfile(this._schemaTemplateDraft?.profileKey || this.activeProfileKey);
        return profile.dbfFields ? profile.targetEncoding : this.crossPlatform?.activeEncoding || (this._schemaTemplateDraft ? FormatRegistry.getById(this._schemaTemplateDraft.driverId).defaultEncoding : this.driver?.defaultEncoding) || 'cp866';
    }

    _loadSchemaTemplate(key) {
        if (!key) { this._schemaTemplateDraft = null; this._renderSchemaDesigner(); return true; }
        if (this._designerSchema().fields.length && !confirm('Заменить текущую структуру в конструкторе? Данные документа останутся без изменений до применения.')) return false;
        this._schemaTemplateDraft = { ...schemaTemplate(key), key };
        this._renderSchemaDesigner();
        return true;
    }

    _bindSchemaDesigner() {
        document.getElementById('schemaTemplateSelect')?.addEventListener('change', e => {
            try {
                if (!this._loadSchemaTemplate(e.target.value)) e.target.value = this._schemaTemplateDraft?.key || '';
            } catch (error) { e.target.value = this._schemaTemplateDraft?.key || ''; this._showToast(`❌ ${error.message}`); }
        });
        document.getElementById('btnSchemaAddRow')?.addEventListener('click', () => {
            const name = prompt("Имя поля dBase (до 10 знаков ASCII):", "NEW_FIELD");
            if (name && name.trim()) {
                const clean = name.trim().toUpperCase().slice(0, 10);
                this._designerSchema().fields.push(new FieldRule(clean, "C", 50, 0, false, clean));
                this._renderSchemaDesigner();
                this._showToast(`➕ Поле '${clean}' добавлено в спецификацию!`);
            }
        });

        document.getElementById('btnSchemaApplyToDoc')?.addEventListener('click', () => {
            const draft = this._schemaTemplateDraft;
            if (draft) {
                if (this.records.length && !confirm('Применить шаблон к существующим строкам? Значения сохранятся, но некоторые колонки могут скрыться или потребовать заполнения.')) return;
                this.activeProfileKey = draft.profileKey;
                const profile = document.getElementById('profileSelect');
                if (profile) profile.value = draft.profileKey;
                const tray = document.getElementById('traySummaryNet');
                if (tray) tray.textContent = ProfileManager.getProfile(draft.profileKey).title;
                this.setFormatDriver(draft.driverId, draft.schema);
                this._renderSchemaDesigner();
            } else {
                this.mainGrid?.initGrid(this.schema, this.records, this.issues, this.driver);
                this._revalidateDocument(true);
            }
            this._isDirtySinceSnapshot = true;
            this._showToast("✅ Структура полей применена к активному документу!");
        });

        document.getElementById('btnDbfDoctorAutoFix')?.addEventListener('click', () => {
            const audit = DbfDoctorEngine.analyzeSchemaVsData(this._designerSchema(), this.records, this._designerEncoding());
            let fixed = 0;
            audit.forEach(item => {
                if (item.status === 'OVERFLOW' || item.status === 'CRITICAL_TIGHT') {
                    const f = this._designerSchema().fields.find(field => field.name === item.fieldName);
                    if (f) { f.length = item.recommendedLength; fixed++; }
                }
            });
            this._renderSchemaDesigner();
            this._showToast(`🚑 DBF Doctor: расширено ${fixed} переполненных полей!`);
        });

        document.getElementById('btnDbfDoctorCompact')?.addEventListener('click', () => {
            const audit = DbfDoctorEngine.analyzeSchemaVsData(this._designerSchema(), this.records, this._designerEncoding());
            let comp = 0;
            audit.forEach(item => {
                if (item.status === 'WASTE' && item.type === 'C') {
                    const f = this._designerSchema().fields.find(field => field.name === item.fieldName);
                    if (f) { f.length = item.recommendedLength; comp++; }
                }
            });
            this._renderSchemaDesigner();
            this._showToast(`✂️ DBF Doctor: сжато ${comp} полей (-50% размера)!`);
        });
    }

    _renderSchemaDesigner() {
        const tbody = document.getElementById('schemaDesignerTableBody');
        if (!tbody) return;

        const audit = DbfDoctorEngine.analyzeSchemaVsData(this._designerSchema(), this.records, this._designerEncoding());
        const auditMap = new Map(audit.map(a => [a.fieldName, a]));

        const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
        tbody.innerHTML = this._designerSchema().fields.map((f, idx) => {
            const a = auditMap.get(f.name) || { maxActualLength: 0, status: "OPTIMAL" };
            const meter = byteMeter(a, f.length);
            const meterText = `${meter.used}/${meter.capacity} б · ${Number(meter.percent.toFixed(2))}%`;
            const isOverflow = a.status === 'OVERFLOW';
            const colorClass = isOverflow ? 'text-red-400 font-bold' : (a.status === 'WASTE' ? 'text-amber-400' : 'text-slate-300');
            const badge = isOverflow ? '🔴 OVERFLOW' : (a.status === 'WASTE' ? '🟡 WASTE' : '🟢 OPTIMAL');

            return `
                <tr class="hover:bg-slate-800/60 transition-colors">
                    <td class="p-2 font-bold ${colorClass} flex items-center gap-1.5">
                        <span>${escape(f.name)}</span>
                        <span class="text-[9px] px-1 py-0.2 rounded bg-slate-900 border border-slate-700 font-mono">${badge}</span>
                    </td>
                    <td class="p-2">
                        <select onchange="window.PharmaGate._updateFieldType(${idx}, this.value)" class="bg-[#030712] border border-slate-700 rounded px-1.5 py-0.5 text-xs text-white cursor-pointer">
                            <option value="C" ${f.type === 'C' ? 'selected' : ''}>Текст (C)</option>
                            <option value="N" ${f.type === 'N' ? 'selected' : ''}>Число (N)</option>
                            <option value="D" ${f.type === 'D' ? 'selected' : ''}>Дата (D)</option>
                            <option value="L" ${f.type === 'L' ? 'selected' : ''}>Логический (L)</option>
                        </select>
                    </td>
                    <td class="p-2">
                        <input type="number" min="1" max="254" value="${f.length}" onchange="window.PharmaGate._updateFieldLen(${idx}, this.value)" class="w-16 bg-[#030712] border border-slate-700 rounded px-1 text-right text-xs text-white font-mono">
                        <span class="text-[10px] text-slate-500 ml-1 font-mono">(${a.maxActualLength}б)</span>
                    </td>
                    <td class="m4-meter-cell">
                        <div class="m4-meter" data-tone="${meter.tone}" role="meter" aria-label="Заполненность поля" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${meter.width}" aria-valuetext="${meterText}"><span style="width:${meter.width}%"></span></div>
                        <div class="m4-meter-label">${meterText}</div>
                    </td>
                    <td class="p-2">
                        <input type="number" min="0" max="6" value="${f.decimal}" onchange="window.PharmaGate._updateFieldDec(${idx}, this.value)" class="w-12 bg-[#030712] border border-slate-700 rounded px-1 text-right text-xs text-white font-mono">
                    </td>
                    <td class="p-2 text-center">
                        <input type="checkbox" ${f.required ? 'checked' : ''} onchange="window.PharmaGate._updateFieldReq(${idx}, this.checked)" class="rounded text-blue-600 cursor-pointer">
                    </td>
                    <td class="p-2">
                        <input type="text" value="${escape(f.userName || f.name)}" onchange="window.PharmaGate._updateFieldUser(${idx}, this.value)" class="bg-[#030712] border border-slate-700 rounded px-1.5 py-0.5 text-xs text-slate-200 w-44">
                    </td>
                    <td class="p-2 text-center">
                        <button onclick="window.PharmaGate._deleteField(${idx})" class="text-red-400 hover:text-red-300 font-bold text-xs p-1 rounded hover:bg-red-950/40 cursor-pointer">✕</button>
                    </td>
                </tr>
            `;
        }).join('');

        const impact = DbfDoctorEngine.calculateSizeImpact(this._designerSchema(), {}, this.records.length);
        const calcEl = document.getElementById('dbfDoctorSizeCalc');
        if (calcEl) calcEl.innerText = `Размер: ~${impact.newKb} КБ (Полей: ${this._designerSchema().fields.length})`;
    }

    _updateFieldType(idx, val) { this._designerSchema().fields[idx].type = val; this._renderSchemaDesigner(); }
    _updateFieldLen(idx, val) { this._designerSchema().fields[idx].length = Math.min(254, Math.max(1, parseInt(val, 10) || 1)); this._renderSchemaDesigner(); }
    _updateFieldDec(idx, val) { this._designerSchema().fields[idx].decimal = Math.min(6, Math.max(0, parseInt(val, 10) || 0)); this._renderSchemaDesigner(); }
    _updateFieldReq(idx, val) { this._designerSchema().fields[idx].required = val; }
    _updateFieldUser(idx, val) { this._designerSchema().fields[idx].userName = val; }
    _deleteField(idx) {
        if (this._designerSchema().fields.length <= 1) return this._showToast("⚠️ Схема обязана содержать хотя бы одно поле!");
        this._designerSchema().fields.splice(idx, 1);
        this._renderSchemaDesigner();
    }

    // =========================================================================
    // 6. СУБД MINI-ERP (SQLITE WASM EXPLORER)
    // =========================================================================

    async _ensureErpReady() {
        if (this._erpInitialized && SQLiteWasmService.isInitialized) return;
        try {
            await SQLiteWasmService.initDatabase();
            this._erpInitialized = true;
        } catch (err) {
            this._erpInitialized = false;
            console.warn("[SQLite ERP] Ошибка ленивой инициализации:", err);
        }
    }

    async _initErpDatabase(lazy = true) {
        document.getElementById('btnExecuteErpSql')?.addEventListener('click', () => this._executeErpSql());
        document.getElementById('btnExitErpSql')?.addEventListener('click', () => {
            this._erpSqlResult = null;
            this._refreshErpTable(document.getElementById('erpSearchInput')?.value || '');
        });
        document.getElementById('erpSqlPanel')?.addEventListener('toggle', () => { try { this.erpGrid?.redraw(); } catch (_) {} });
        document.getElementById('erpSearchInput')?.addEventListener('input', e => { this._erpSqlResult = null; this._erpAccessOffset = 0; this._refreshErpTable(e.target.value); });
        document.getElementById('erpAccessTableSelect')?.addEventListener('change', e => { this._erpSqlResult = null; this._erpAccessId = Number(e.target.value) || null; this._erpAccessOffset = 0; this._refreshErpTable(document.getElementById('erpSearchInput').value); });
        for (const [id, delta] of [['erpAccessPrev', -250], ['erpAccessNext', 250]]) {
            document.getElementById(id)?.addEventListener('click', () => { this._erpAccessOffset = Math.max(0, (this._erpAccessOffset || 0) + delta); this._refreshErpTable(document.getElementById('erpSearchInput').value); });
        }

        document.getElementById('btnSyncDbWithInvoice')?.addEventListener('click', async () => {
            await this._ensureErpReady();
            if (!this.records || this.records.length === 0) return this._showToast("⚠️ Накладная пуста: откройте файл перед синхронизацией!");
            const count = SQLiteWasmService.bulkInsertProducts(this.records);
            this._erpSqlResult = null;
            this._erpAccessId = null; this._erpAccessOffset = 0;
            this._refreshErpTable();
            this._showToast(`✅ СУБД Mini-ERP пополнена на ${count} номенклатурных позиций!`);
        });

        document.getElementById('btnExportDbExcel')?.addEventListener('click', async () => {
            await this._ensureErpReady();
            if (this._erpSqlResult) {
                try {
                    const result = this._erpSqlResult;
                    const ws = window.XLSX.utils.aoa_to_sheet([result.columns, ...result.rows.map(row => row.map(accessText))]);
                    const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, 'SQL'); window.XLSX.writeFile(wb, 'MiniERP_SQL.xlsx');
                } catch (error) { this._showToast(`❌ ${error.message}`); }
                return;
            }
            if (this._erpAccessId) {
                try {
                    const rows = []; let offset = 0; let page;
                    do { page = SQLiteWasmService.readImportedAccessTable(this._erpAccessId, { limit: 10000, offset }); rows.push(...page.records); offset += page.records.length; } while (offset < page.totalCount && page.records.length);
                    const wb = makeAccessWorkbook(window.XLSX, page.table.name, page.table.columns, rows);
                    window.XLSX.writeFile(wb, `${accessFileName(page.table.name)}.xlsx`);
                } catch (error) { this._showToast(`❌ ${error.message}`); }
                return;
            }
            const { records } = SQLiteWasmService.searchProductsPaginated("", 5000);
            if (!records || records.length === 0) return this._showToast("⚠️ Справочник номенклатуры пуст!");
            const ws = window.XLSX.utils.json_to_sheet(records);
            const wb = window.XLSX.utils.book_new();
            window.XLSX.utils.book_append_sheet(wb, ws, "Номенклатура");
            window.XLSX.writeFile(wb, "MiniERP_Номенклатура.xlsx");
            this._showToast("📄 Справочник номенклатуры экспортирован в Excel!");
        });
    }

    async _executeErpSql() {
        const input = document.getElementById('erpSqlInput');
        const status = document.getElementById('erpSqlStatus');
        const button = document.getElementById('btnExecuteErpSql');
        if (!input || this._erpSqlBusy) return;
        this._erpSqlBusy = true; if (button) button.disabled = true;
        try {
            const { sql, readOnly } = classifyConsoleSql(input.value);
            if (!readOnly && !confirm('Внимание: SQL изменит локальную БД. Ctrl+Z редактора не отменяет SQL. Продолжить?\n\n' + sql)) {
                if (status) status.textContent = 'Отменено. База не изменена.'; return;
            }
            await this._ensureErpReady();
            const result = await SQLiteWasmService.executeConsoleSql(sql, {confirmed:!readOnly});
            this._erpSqlResult = result.readOnly ? result : null;
            this._erpAccessOffset = 0;
            this._refreshErpTable();
            if (status) status.textContent = result.readOnly ? `Получено ${result.rows.length}${result.truncated ? '+' : ''} строк${result.truncated ? ' (показаны первые 10000)' : ''}` : `SQL выполнен. Изменено строк: ${result.changed}${result.persisted ? '' : ' · снимок IndexedDB не сохранён!'}`;
        } catch (error) { if (status) status.textContent = `Ошибка: ${error.message}`; this._showToast(`❌ SQL: ${error.message}`); }
        finally { this._erpSqlBusy = false; if (button) button.disabled = false; }
    }

    _renderErpSqlResult() {
        const result = this._erpSqlResult;
        if (!result || !this.erpGrid || !this._erpGridBuilt) return;
        const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
        this.erpGrid.setColumns(result.columns.map((name,i) => ({title:escape(name),field:`c${i}`,formatter:'plaintext',width:160})));
        this._erpGridTable = 'sql';
        this.erpGrid.setData(result.rows.map(row => Object.fromEntries(row.map((v,i) => [`c${i}`, v === null ? 'NULL' : accessText(v)]))));
        const badge = document.getElementById('erpRecordsCountBadge'); if (badge) badge.textContent = `SQL · ${result.rows.length}${result.truncated ? '+' : ''} строк`;
        for (const id of ['erpAccessPrev','erpAccessNext']) { const el = document.getElementById(id); if (el) el.hidden = true; }
    }

    _initErpTableIfNeeded() {
        if (this.erpGrid || !document.getElementById('erpGridContainer')) return;
        const cols = [
            { title: "Артикул", field: "codepst", formatter: "plaintext", width: 110, hozAlign: "center" },
            { title: "Наименование препарата", field: "name", formatter: "plaintext", width: 280 },
            { title: "Штрихкод EAN-13", field: "ean13", formatter: "plaintext", width: 130, hozAlign: "center" },
            { title: "GTIN-14", field: "gtin", formatter: "plaintext", width: 140, hozAlign: "center" },
            { title: "Производитель", field: "firm", formatter: "plaintext", width: 180 },
            { title: "Страна", field: "cntr", formatter: "plaintext", width: 110, hozAlign: "center" },
            { title: "НДС %", field: "nds", formatter: "plaintext", width: 80, hozAlign: "right" },
            { title: "Реестр ЖНВЛП", field: "regprc", width: 120, hozAlign: "right", formatter: (c) => parseFloat(c.getValue() || 0).toFixed(2) }
        ];
        this._erpProductColumns = cols;
        try {
            this._erpGridBuilt = false;
            this.erpGrid = new window.Tabulator("#erpGridContainer", {
                data: [],
                columns: cols,
                layout: "fitDataFill",
                height: "100%",
                placeholder: "<div class='text-slate-400 py-8 text-center text-xs'>Таблица пуста.</div>"
            });
            this.erpGrid.on('tableBuilt', () => { this._erpGridBuilt = true; this._refreshErpTable(document.getElementById('erpSearchInput')?.value || ''); });
        } catch (e) {
            console.warn("[ERP Grid] Init error:", e);
        }
    }

    _refreshErpTable(query = "") {
        if (!SQLiteWasmService.db) return;
        this._initErpTableIfNeeded();
        if (!this.erpGrid || !this._erpGridBuilt) return;
        if (this._erpSqlResult) { this._renderErpSqlResult(); return; }
        try {
            const tables = SQLiteWasmService.listAccessTables();
            const selector = document.getElementById('erpAccessTableSelect');
            if (!tables.some(t => t.id === this._erpAccessId)) this._erpAccessId = null;
            if (selector) {
                const option = (value, label) => { const el = document.createElement('option'); el.value = value; el.textContent = label; return el; };
                selector.replaceChildren(option('', 'Номенклатура'), ...tables.map(t => option(String(t.id), `${t.name} · ${t.sourceFile}`)));
                selector.value = this._erpAccessId ? String(this._erpAccessId) : '';
            }
            const search = document.getElementById('erpSearchInput');
            if (search) search.placeholder = this._erpAccessId ? 'Поиск по таблице Access…' : '🔍 Поиск номенклатуры...';
            const prev = document.getElementById('erpAccessPrev'), next = document.getElementById('erpAccessNext');
            const badge = document.getElementById('erpRecordsCountBadge');
            if (prev) prev.hidden = !this._erpAccessId; if (next) next.hidden = !this._erpAccessId;
            if (this._erpAccessId) {
                const offset = this._erpAccessOffset || 0;
                const { table, records, totalCount } = SQLiteWasmService.readImportedAccessTable(this._erpAccessId, { query, offset });
                if (this._erpGridTable !== table.id) {
                    this.erpGrid.setColumns(table.columns.map((c, i) => ({ title: c.name.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])), field: `c${i}`, formatter: 'plaintext', width: 180 })));
                    this._erpGridTable = table.id;
                }
                this.erpGrid.setData(records.map(r => Object.fromEntries(table.columns.map((c, i) => [`c${i}`, accessText(r[c.name])]))));
                if (badge) badge.textContent = `${totalCount} записей · ${totalCount ? offset + 1 : 0}–${Math.min(offset + records.length, totalCount)}`;
                if (prev) prev.disabled = offset === 0; if (next) next.disabled = offset + 250 >= totalCount;
            } else {
                if (this._erpGridTable != null) { this.erpGrid.setColumns(this._erpProductColumns); this._erpGridTable = null; }
                const { records, totalCount } = SQLiteWasmService.searchProductsPaginated(query, 250);
                if (badge) badge.textContent = `${totalCount} записей`;
                this.erpGrid.setData(records);
            }
        } catch (e) { console.warn('[ERP Grid] Access:', e); this._showToast(`❌ SQLite: ${e.message}`); }
    }

    // =========================================================================
    // 7. СТУДИЯ КАСКАДНОЙ СВЕРКИ (RECONCILER STUDIO)
    // =========================================================================

    _bindReconciliation() {
        const input = document.getElementById('orderFileInput');
        document.getElementById('btnLoadOrderFile')?.addEventListener('click', () => input?.click());
        input?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                try {
                    const rep = await UniversalImporter.importFile(file, file.name, null, { order:true });
                    ReconcilerService.reconcile(rep.mappedRecords, this.records);
                    this.orderRecords = rep.mappedRecords;
                    this._runReconciliation();
                } catch (error) { this._showToast(`❌ Заказ: ${error.message}`); }
                finally { input.value = ''; }
            }
        });

        document.getElementById('btnRefreshReconcile')?.addEventListener('click', () => { try { this._runReconciliation(false); } catch (error) { this._showToast(`❌ Сверка: ${error.message}`); } });
        document.getElementById('btnSaveOtkazDbf')?.addEventListener('click', () => {
            try {
                if (!this.orderRecords?.length) return;
                const report = this._runReconciliation(false);
                if (!report?.otkazRecords.length) return this._showToast('Нет недопоставок для выгрузки');
                const buf = ReconcilerService.saveOtkazDBF(report.otkazRecords);
                WebDBFEngine.downloadAsFile(buf, "otkaz.dbf");
                this._showToast("💾 Файл дефектуры otkaz.dbf успешно скачан!");
            } catch (error) { this._showToast(`❌ Дефектура: ${error.message}`); }
        });

        document.getElementById('btnSaveReconcileActExcel')?.addEventListener('click', () => {
            try { if (this.orderRecords?.length) this._runReconciliation(false); }
            catch (error) { this._showToast(`❌ Сверка: ${error.message}`); return; }
            if (this.currentReconciliation?.discrepancies?.length > 0) {
                const wsData = [
                    ["АКТ РАСХОЖДЕНИЙ И ДЕФЕКТУРНАЯ ВЕДОМОСТЬ"],
                    [`Дата формирования: ${new Date().toLocaleDateString('ru-RU')}`],
                    [`Процент исполнения заказа: ${this.currentReconciliation.fulfillmentRatePercent}%`],
                    [],
                    ["№", "Статус", "Артикул", "Наименование", "Заказано", "Привезено", "Разница", "Описание инцидента"]
                ];

                this.currentReconciliation.discrepancies.forEach((d, idx) => {
                    wsData.push([idx + 1, d.badge, d.code, d.name, d.ordered, d.delivered, d.difference, d.message]);
                });

                const ws = window.XLSX.utils.aoa_to_sheet(wsData);
                const wb = window.XLSX.utils.book_new();
                window.XLSX.utils.book_append_sheet(wb, ws, "Акт расхождений");
                window.XLSX.writeFile(wb, "Акт_расхождений_поставки.xlsx");
                this._showToast("📄 Акт расхождений сохранен в Excel!");
            }
        });
    }

    _runReconciliation(log = true) {
        if (!this.orderRecords || this.orderRecords.length === 0) return this._showToast("⚠️ Загрузите файл заказа!");

        const rep = ReconcilerService.reconcile(this.orderRecords, this.records);
        this.currentReconciliation = rep;

        const rateEl = document.getElementById('recFulfillmentRate');
        const refusedEl = document.getElementById('recTotalRefusedSum');
        if (rateEl) rateEl.innerText = `${rep.fulfillmentRatePercent}%`;
        if (refusedEl) refusedEl.innerText = `${rep.totalRefusedSum.toFixed(2)} ₽`;

        const btnOtkaz = document.getElementById('btnSaveOtkazDbf');
        const btnAct = document.getElementById('btnSaveReconcileActExcel');

        if (btnOtkaz) btnOtkaz.disabled = rep.otkazRecords.length === 0;
        if (btnAct) btnAct.disabled = rep.discrepancies.length === 0;

        const cols = [
            { title: "Статус", field: "badge", width: 145, formatter: c => {
                const label = c.getValue(); const badge = document.createElement('span'); badge.className = 'm4-badge';
                badge.dataset.tone = label === 'Недостача' ? 'red' : label === 'Излишек' ? 'blue' : 'yellow'; badge.textContent = label; return badge;
            } },
            { title: "Артикул", field: "code", width: 110, hozAlign: "center", formatter: 'plaintext' },
            { title: "Наименование", field: "name", width: 220, formatter: 'plaintext' },
            { title: "Заказано", field: "ordered", width: 100, hozAlign: 'right', sorter:'number' },
            { title: "Привезено", field: "delivered", width: 100, hozAlign: 'right', sorter:'number' },
            { title: "Разница", field: "difference", width: 100, hozAlign: 'right', sorter:'number', formatter: c => {
                const value = Number(c.getValue()); const badge = document.createElement('span'); badge.className = 'm4-badge'; badge.dataset.tone = value < 0 ? 'red' : value > 0 ? 'blue' : 'green'; badge.textContent = (value > 0 ? '+' : '') + value; return badge;
            } },
            { title: "Описание расхождения", field: "message", width: 450, formatter: 'plaintext' }
        ];

        if (!this.reconcilerGrid) {
            this.reconcilerGrid = new window.Tabulator("#reconcilerGridContainer", { data: rep.discrepancies, columns: cols, layout: "fitDataFill", height: "100%" });
        } else {
            this.reconcilerGrid.setColumns(cols);
            this.reconcilerGrid.setData(rep.discrepancies);
        }

        if (log && rep.otkazRecords.length > 0) {
            try { SQLiteWasmService.logDefectura(rep.otkazRecords, this.records[0]?.NDOC || "1"); }
            catch (error) { console.warn('[Сверка] Журнал SQLite:', error); }
        }
        if (log) this._showToast(`⚖️ Сверка завершена: ${rep.fulfillmentRatePercent}% исполнение, ${rep.discrepancies.length} расхождений`);
        return rep;
    }

    // =========================================================================
    // 8. ИНСПЕКТОР ПРАВОЧНЫХ ДЕЙСТВИЙ (ACTION INSPECTOR DIFF STUDIO)
    // =========================================================================

    _bindActionInspector() {
        document.getElementById('btnInspectorApplyChecked')?.addEventListener('click', () => {
            const oldRecords = this.records.map(record => ({ ...record }));
            const actions = ActionInspectorEngine.generateActionPlan(this.schema, this.records, this.activeProfileKey);
            const selectedIds = new Set(actions.map(a => a.actionId));
            const { repairedRecords, appliedCount } = ActionInspectorEngine.applySelectedActions(this.schema, this.records, selectedIds, this.activeProfileKey);

            this._saveBatchDiff(oldRecords, repairedRecords, `Инспектор (${appliedCount})`);
            this.records = repairedRecords;
            this.mainGrid?.updateData(this.records, this.schema, []);
            this._revalidateDocument(true);
            this.closeApp('winInspector');
            this._showToast(`🛠️ Инспектор применил ${appliedCount} правок с живым аудитом!`);
        });
    }

    _renderActionInspector() {
        const actions = ActionInspectorEngine.generateActionPlan(this.schema, this.records, this.activeProfileKey);
        const list = document.getElementById('inspectorActionsList');
        const diffBody = document.getElementById('inspectorDiffTableBody');

        if (list) {
            list.innerHTML = actions.map(act => `
                <div class="p-2 rounded bg-[#030712] border border-slate-800 text-[11px]">
                    <div class="font-bold text-slate-200 flex justify-between">
                        <span>${act.title}</span>
                        <span class="text-[9px] px-1 rounded bg-blue-950 text-blue-300 font-mono">${act.affectedRowsCount} стр.</span>
                    </div>
                </div>
            `).join('') || '<div class="text-slate-500 italic">Замечаний не обнаружено.</div>';
        }

        if (diffBody) {
            const allDiffs = actions.flatMap(a => a.diffSamples);
            diffBody.innerHTML = allDiffs.map(d => `
                <tr class="hover:bg-slate-800/40">
                    <td class="p-2 font-bold">${d.rowIndex}</td>
                    <td class="p-2 text-blue-400 font-bold">${d.fieldName}</td>
                    <td class="p-2 text-red-400 bg-red-950/20">${d.oldValue}</td>
                    <td class="p-2 text-emerald-400 bg-emerald-950/20 font-bold">${d.newValue}</td>
                    <td class="p-2 text-slate-400 font-sans">${d.description}</td>
                </tr>
            `).join('') || '<tr><td colspan="5" class="p-4 text-center text-slate-500">Нет изменений.</td></tr>';
        }
    }

    // =========================================================================
    // 9. БАЗА ЗНАНИЙ И ИНТЕРАКТИВНЫЙ ГИД
    // =========================================================================

    _bindGuideWindow() {
        if (!this.guideService) return;

        const searchInput = document.getElementById('guideSearchInput');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.guideService.searchQuery = e.target.value;
                this.guideService.renderTutorialList();
            });
        }

        const catContainer = document.getElementById('guideCategoryFilterContainer');
        if (catContainer) {
            catContainer.querySelectorAll('.guide-cat-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const cat = btn.getAttribute('data-cat') || 'all';
                    this.guideService.activeCategory = cat;
                    catContainer.querySelectorAll('.guide-cat-btn').forEach(b => {
                        b.className = b === btn 
                            ? 'guide-cat-btn px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-600 text-white shrink-0 cursor-pointer'
                            : 'guide-cat-btn px-2 py-0.5 rounded text-[10px] font-semibold text-slate-400 hover:text-white bg-slate-800 shrink-0 cursor-pointer';
                    });
                    this.guideService.renderTutorialList();
                });
            });
        }
    }

    _bindKnowledgeBase() {
        document.getElementById('kbSearchInput')?.addEventListener('input', (e) => {
            this._renderKbCards(e.target.value);
        });
    }

    _renderKbCategoryChips() {
        const container = document.querySelector('.kb-category-chips');
        if (!container) return;

        container.innerHTML = this.kbCategories.map(cat => `
            <button onclick="window.PharmaGate._setKbCategory('${cat}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap border ${this.activeKbCategory === cat ? 'bg-blue-600 text-white border-blue-500 shadow-sm' : 'bg-[#030712] text-slate-400 border-slate-800 hover:text-white'}">
                ${cat}
            </button>
        `).join('');
    }

    _setKbCategory(cat) {
        this.activeKbCategory = cat;
        this._renderKbCategoryChips();
        this._renderKbCards(document.getElementById('kbSearchInput')?.value || '');
    }

    _renderKbCards(query = "") {
        const container = document.getElementById('kbCardsGrid');
        if (!container || !this.kbArticles) return;

        const q = query.trim().toLowerCase();
        const filtered = this.kbArticles.filter(a => {
            const matchCat = (this.activeKbCategory === "Все категории") || (a.category === this.activeKbCategory);
            if (!matchCat) return false;
            if (!q) return true;
            return `${a.code} ${a.title} ${a.symptoms} ${a.cause} ${a.solution} ${a.legal} ${(a.tags || []).join(' ')}`.toLowerCase().includes(q);
        });

        if (filtered.length === 0) {
            container.innerHTML = `
                <div class="col-span-2 p-8 text-center bg-[#090d16] rounded-xl border border-slate-800 text-slate-400">
                    <div class="text-2xl mb-2">🔍</div>
                    <div class="font-bold text-sm text-slate-300">Ничего не найдено по запросу "${query}"</div>
                    <div class="text-xs text-slate-500 mt-1">Попробуйте ключевые слова: subjid, гтд, 1990, катрен, ндс.</div>
                </div>
            `;
            return;
        }

        container.innerHTML = filtered.map(art => `
            <div class="p-3.5 rounded-xl bg-[#090d16] border border-slate-800 space-y-2.5 flex flex-col justify-between shadow-lg hover:border-slate-700 transition-colors">
                <div>
                    <div class="flex justify-between text-[10px] font-mono">
                        <span class="px-1.5 py-0.5 rounded font-bold border ${art.severity === 'CRITICAL' ? 'bg-red-950 text-red-300 border-red-800' : 'bg-amber-950 text-amber-300 border-amber-800'}">${art.code}</span>
                        <span class="text-slate-400">${(art.networks || []).join(', ')}</span>
                    </div>
                    <h4 class="text-xs font-bold text-white mt-1.5">${art.title}</h4>
                    <div class="space-y-1 text-[11px] mt-1.5">
                        <div class="p-1.5 rounded bg-red-950/20 text-red-300 border border-red-900/40"><b>Симптом:</b> ${art.symptoms}</div>
                        <div class="p-1.5 rounded bg-slate-900 text-slate-300"><b>Причина:</b> ${art.cause}</div>
                        <div class="p-1.5 rounded bg-emerald-950/20 text-emerald-300 border border-emerald-900/40"><b>Решение:</b> ${art.solution}</div>
                    </div>
                    <div class="text-[10px] text-slate-400 mt-2">⚖️ <b>НПА:</b> ${art.legal}</div>
                </div>
                <div class="pt-2 border-t border-slate-800 flex justify-end">
                    <button onclick="window.PharmaGate._executeKbAction('${art.fixActionType}', '${art.title}')" class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition-all cursor-pointer">
                        🚀 1-Click Fix
                    </button>
                </div>
            </div>
        `).join('');
    }

    _executeKbAction(actionType, title) {
        if (!this.records || this.records.length === 0) return this._showToast("⚠️ Документ пуст!");

        const oldRecords = this.records.map(record => ({ ...record }));
        let fixed = 0;

        if (actionType === 'CLEAR_SUBJID') {
            this.records.forEach(r => { if (String(r.SUBJID || '').includes('00000000')) { r.SUBJID = ""; fixed++; } });
        } else if (actionType === 'RECALC_MATH') {
            this.records.forEach(r => {
                const q = PharmaMath.cleanDecimal(r.QNT, 1.0);
                const p2 = PharmaMath.cleanDecimal(r.PRICE2, 0.0);
                if (q > 0 && p2 > 0) { r.SUMSTR = PharmaMath.roundMoney(q * p2); fixed++; }
            });
        } else if (actionType === 'RECLASSIFY_GTD') {
            this.records.forEach(r => {
                if (PharmaVocabulary.normalizeCountry(r.CNTR) === 'Россия' && /рзн|ру|фср/i.test(r.NUMGTD)) {
                    r.SERTIF = r.NUMGTD; r.NUMGTD = 'б/гтд'; fixed++;
                }
            });
        } else if (actionType === 'PAD_ZEROS') {
            this.records.forEach(r => {
                const code = String(r.CODEPST || '').trim();
                if (/^\d+$/.test(code) && code.length < 6) { r.CODEPST = code.padStart(6, '0'); fixed++; }
            });
        } else if (actionType === 'ZERO_VAT') {
            this.records.forEach(r => {
                const p2 = PharmaMath.cleanDecimal(r.PRICE2, 0.0);
                const p2n = PharmaMath.cleanDecimal(r.PRICE2N, 0.0);
                if (p2 > 0 && Math.abs(p2 - p2n) < 0.01) {
                    r.NDS = 0; r.PRICE2N = p2; r.SUMSNDS = 0.0; fixed++;
                }
            });
        } else if (actionType === 'DUMMY_DATES') {
            this.records.forEach(r => {
                ['GDATE', 'DATEMADE', 'BILLDT', 'DATEZ'].forEach(dKey => {
                    if (r[dKey] && (String(r[dKey]).startsWith('1990') || String(r[dKey]).startsWith('1900'))) {
                        r[dKey] = null; fixed++;
                    }
                });
            });
        } else if (actionType === 'KATREN_TRIAD') {
            this.records.forEach(r => {
                if (!r.SER || /^(000000|тест|null)$/i.test(r.SER)) { r.SER = "б/с"; fixed++; }
                const p2 = PharmaMath.cleanDecimal(r.PRICE2, 0.0);
                const p1 = PharmaMath.cleanDecimal(r.PRICE1, 0.0);
                if (p1 <= 0 && p2 > 0) { r.PRICE1 = PharmaMath.roundMoney(p2 / 1.10); fixed++; }
            });
        } else if (actionType === 'SANITIZE_TYPO') {
            this.records.forEach(r => {
                if (r.NAME) { r.NAME = EncodingGuard.sanitizeText366(r.NAME); fixed++; }
            });
        }

        this._saveBatchDiff(oldRecords, this.records, title || actionType);
        this._isDirtySinceSnapshot = true;
        this.mainGrid?.updateData(this.records, this.schema);
        this._revalidateDocument(true);
        this._showToast(`🚀 1-Click Fix: исправлено ${fixed} записей!`);
    }

    // =========================================================================
    // 10. МАСТЕР СОЗДАНИЯ НАКЛАДНОЙ 2.0 (2D DATA MATRIX)
    // =========================================================================

    _renderWizardScan() {
        const input = document.getElementById('wizardScannerInput');
        const raw = input?.value || '';
        const parsed = parseWizardScan(raw);
        const tags = document.getElementById('wizardScanBadges');
        const status = document.getElementById('wizardScanStatus');
        // Clear only auto-filled values that the operator has not subsequently edited.
        for (const [id, value] of Object.entries(this._wizardScanFilled || {})) {
            const el = document.getElementById(id); if (el && el.value === value) el.value = '';
        }
        this._wizardScanFilled = {};
        const fill = (id, value) => { const el = document.getElementById(id); if (el && value) { el.value = value; this._wizardScanFilled[id] = value; } };
        if (tags) {
            tags.replaceChildren();
            for (const [label, value, tone] of [['GTIN',parsed.gtin,'blue'],['Серийник',parsed.serial,'purple'],['Срок годности',parsed.expDate,'green'],['Криптохвост',parsed.cryptoTail,'yellow']]) {
                const badge = document.createElement('span'); badge.className = 'm4-badge'; badge.dataset.tone = value ? tone : 'blue';
                badge.textContent = `${label}: ${value || '—'}`; tags.appendChild(badge);
            }
        }
        if (parsed.kind === 'dm' || parsed.kind === 'ean') {
            fill('wzEan13',parsed.ean); fill('wzSer',parsed.batchLot); fill('wzGdate',parsed.expDate);
        }
        if (status) status.textContent = !raw ? 'Ожидание сканирования' : parsed.kind === 'dm' ? 'DataMatrix разобран. Криптографическая подлинность не проверялась.' : parsed.kind === 'ean' ? 'EAN-13 распознан' : 'Код неполный или некорректный';
        return parsed;
    }

    _updateWizardPrice() {
        const get = id => document.getElementById(id)?.value;
        const result = wizardPrice({price1:get('wzPrice1'),markup:get('wzMarkup'),nds:get('wzNds'),regprc:get('wzRegprc'),region:get('wzRegion')});
        const out = document.getElementById('wzPrice2'), status = document.getElementById('wzMarkupStatus');
        const warning = result && ['exceeded','estimate-exceeded'].includes(result.status);
        if (out) { out.value = result ? result.gross.toFixed(2) : ''; out.classList.toggle('m4-wizard-overflow',Boolean(warning)); }
        if (status) {
            status.dataset.tone = warning ? (result.status === 'exceeded' ? 'red' : 'yellow') : result?.status === 'ok' ? 'green' : result?.regprc > 0 ? 'yellow' : '';
            let message = result ? `Без НДС: ${result.net.toFixed(2)} ₽ · С НДС: ${result.gross.toFixed(2)} ₽` : 'Введите корректные цену, наценку и ставку НДС.';
            if (result?.status === 'exceeded') message += ` · Превышение подтверждённого лимита ${result.limit.toFixed(2)} ₽ без НДС`;
            if (result?.status === 'ok') message += ` · В пределах подтверждённого лимита ${result.limit.toFixed(2)} ₽ без НДС`;
            if (result?.status?.startsWith('estimate')) message += ` · ${warning ? 'Выше' : 'Не выше'} предварительного лимита ${result.limit.toFixed(2)} ₽ без НДС. Ставка не подтверждена; это не юридическое заключение.`;
            if (result?.status === 'unverified') message += ' · Подтверждённый региональный лимит отсутствует.';
            status.textContent = message;
        }
        return result;
    }

    _bindCreateWizard() {
        const scanner = document.getElementById('wizardScannerInput');
        scanner?.addEventListener('input', () => this._renderWizardScan());
        const region = document.getElementById('wzRegion');
        if (region) for (const [code, config] of Object.entries(JNVLP_REGIONAL_REGISTRY)) if (code !== 'default') {
            const option = document.createElement('option'); option.value = code; option.textContent = config.name; region.appendChild(option);
        }
        for (const id of ['wzPrice1','wzMarkup','wzNds','wzRegprc','wzRegion']) {
            const el = document.getElementById(id); el?.addEventListener('input', () => this._updateWizardPrice()); el?.addEventListener('change', () => this._updateWizardPrice());
        }
        this._renderWizardScan(); this._updateWizardPrice();
        document.getElementById('btnWizardAddRow')?.addEventListener('click', () => {
            if (this.driver.id !== 'nakl') return this._showToast('⚠️ Мастер добавляет строки только в накладную NAKL');
            const get = id => document.getElementById(id)?.value || '';
            const calc = this._updateWizardPrice();
            const parsed = parseWizardScan(get('wizardScannerInput'));
            const name = get('wzName').trim(), ean = get('wzEan13').trim(), code = get('wzCodepst').trim(), qnt = Number(get('wzQnt'));
            const gdate = get('wzGdate'), ser = get('wzSer').trim();
            if (!calc || !name || !code || !/^\d{13}$/.test(ean) || (!GS1BarcodeValidator.validateEan13(ean) || GS1BarcodeValidator.isPlaceholderBarcode(ean)) || !Number.isFinite(qnt) || qnt <= 0 || !gdate || !ser) return this._showToast('⚠️ Заполните наименование, артикул, валидный EAN-13, серию, срок, количество и цены.');
            if (get('wizardScannerInput') && parsed.kind === 'invalid') return this._showToast('⚠️ Исправьте или очистите код сканера');
            if (parsed.kind === 'dm' && ((parsed.ean && parsed.ean !== ean) || qnt !== 1)) return this._showToast('⚠️ Один DataMatrix соответствует одной упаковке; проверьте EAN и количество (1).');
            const regionCode = get('wzRegion');
            if (calc.regprc > 0 && regionCode && this.metaHeader?.REGION_CODE && this.metaHeader.REGION_CODE !== regionCode) return this._showToast('⚠️ Регион отличается от региона текущей накладной');
            if (calc.status === 'exceeded' && !confirm('Цена выше подтверждённого регионального лимита. Добавить строку для дальнейшей корректировки?')) return;
            const fin = PharmaMath.calculateLine(qnt, calc.gross, calc.nds);
            const todayIso = new Date().toISOString().split('T')[0];
            const added = this.mainGrid?.addRow({
                NDOC: this.records[0]?.NDOC || '1', DATEDOC: this.records[0]?.DATEDOC || todayIso,
                CODEPST:code, EAN13:ean, NAME:name, SER:ser, GDATE:gdate, DATEMADE:null, QNT:qnt,
                PRICE1:calc.price1, PRICE2:calc.gross, PRICE2N:fin.price2n, NDS:calc.nds, SUMSTR:fin.sumstr, SUMSNDS:fin.sumsnds,
                REGPRC:calc.regprc, ...(parsed.kind === 'dm' ? { GTIN:parsed.gtin, MARK:1, RAW_CIS_ARRAY:[`01${parsed.gtin}21${parsed.serial}`] } : {})
            });
            if (!added) return this._showToast('⚠️ Редактор ещё не готов');
            // Region is document-level; apply only if explicitly selected, never infer from pharmacy code.
            if (calc.regprc > 0 && regionCode && !this.metaHeader?.REGION_CODE) { this.metaHeader = {...this.metaHeader, REGION_CODE:regionCode}; this._revalidateDocument(true); }
            if (scanner) scanner.value = ''; this._renderWizardScan();
            this.closeApp('winWizard'); this._showToast(`➕ Позиция '${name}' добавлена в документ!`);
        });
    }

    // =========================================================================
    // 11. ЦЕНТР НАСТРОЕК (SETTINGS CENTER)
    // =========================================================================

    _renderShortcutsSettings() {
        const container = document.getElementById('shortcutsSettingsContainer');
        if (!container || !this.shortcuts) return;

        container.innerHTML = this.shortcuts.getAll().map(item => `
            <div class="p-2.5 rounded-xl bg-[#040711] border border-slate-800/90 flex items-center justify-between gap-3">
                <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                        <span class="font-bold text-white text-xs">${item.title}</span>
                        <span class="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">${item.category}</span>
                        ${item.isCustom ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-blue-600/20 text-blue-300 border border-blue-500/30">Своя</span>' : ''}
                    </div>
                    <p class="text-[11px] text-slate-400 mt-0.5 leading-snug">${item.why}</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button data-rebind-id="${item.id}" class="btn-rebind-shortcut px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-600/20 border border-slate-700 hover:border-blue-500 text-blue-400 font-mono text-[11px] font-bold cursor-pointer min-w-[92px] text-center">${item.formatted}</button>
                    ${item.isCustom ? `<button data-reset-id="${item.id}" class="btn-reset-shortcut px-1.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white text-[10px] cursor-pointer" title="Вернуть стандартную">↺</button>` : ''}
                </div>
            </div>
        `).join('');

        container.querySelectorAll('.btn-rebind-shortcut').forEach(btn => {
            btn.addEventListener('click', () => {
                const actionId = btn.dataset.rebindId;
                this.shortcuts.isCapturing = true;
                btn.innerText = 'Нажмите...';
                btn.className = 'btn-rebind-shortcut px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500 text-amber-300 font-mono text-[11px] font-bold min-w-[92px] text-center';

                const onCapture = e => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
                    window.removeEventListener('keydown', onCapture, true);
                    this.shortcuts.isCapturing = false;
                    if (e.key === 'Escape') {
                        this._renderShortcutsSettings();
                        return;
                    }

                    const key = ShortcutManager.extractNormalizedKey(e);
                    const isCtrl = e.ctrlKey || e.metaKey;
                    const isFn = /^f\d{1,2}$/.test(key);
                    if (!isCtrl && !e.altKey && !isFn) {
                        this._showToast('⚠️ Используйте Ctrl/Alt или функциональную клавишу F1–F12');
                        this._renderShortcutsSettings();
                        return;
                    }
                    const result = this.shortcuts.setCombo(actionId, {
                        ctrl: isCtrl,
                        shift: e.shiftKey,
                        alt: e.altKey,
                        key
                    });
                    if (!result.ok) {
                        this._showToast(`⚠️ Комбинация занята: «${result.conflictTitle}»`);
                    } else {
                        this._showToast('✅ Новая горячая клавиша сохранена');
                    }
                    this._renderShortcutsSettings();
                };
                window.addEventListener('keydown', onCapture, true);
            });
        });

        container.querySelectorAll('.btn-reset-shortcut').forEach(btn => {
            btn.addEventListener('click', () => {
                this.shortcuts.resetCombo(btn.dataset.resetId);
                this._renderShortcutsSettings();
            });
        });
    }

    _bindSettingsCenter() {
        const tabBtns = document.querySelectorAll('.settings-tab-btn');
        const panels = document.querySelectorAll('.settings-panel');

        document.getElementById('btnResetAllShortcuts')?.addEventListener('click', () => {
            this.shortcuts.resetAll();
            this._renderShortcutsSettings();
            this._showToast('🔄 Горячие клавиши сброшены по умолчанию');
        });
        this._renderShortcutsSettings();

        const switchTab = (tabId) => {
            tabBtns.forEach(btn => {
                const isCurrent = btn.getAttribute('data-tab') === tabId;
                if (isCurrent) {
                    btn.className = 'settings-tab-btn w-full px-3 py-2 rounded-xl text-left font-semibold text-xs flex items-center gap-2.5 transition-all bg-blue-600 text-white shadow-md shadow-blue-600/30';
                } else {
                    btn.className = 'settings-tab-btn w-full px-3 py-2 rounded-xl text-left font-semibold text-xs flex items-center gap-2.5 transition-all text-slate-300 hover:text-white hover:bg-slate-800/60';
                }
            });

            panels.forEach(p => {
                p.classList.toggle('hidden', p.id !== tabId);
            });
            this.crossPlatform?.playSound?.('click');
        };

        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const targetTab = btn.getAttribute('data-tab');
                if (targetTab) switchTab(targetTab);
            });
        });

        this.openSettingsTab = (tabId) => {
            this.openApp('winSettings');
            switchTab(tabId);
        };

        const hostBadge = document.getElementById('detectedHostBadge');
        if (hostBadge && this.crossPlatform) {
            hostBadge.innerText = `Хост: ${this.crossPlatform.detectedHost.name}`;
        }

        const selOs = document.getElementById('settingOsPersona');
        if (selOs && this.crossPlatform) {
            selOs.value = this.crossPlatform.currentPersona;
            selOs.addEventListener('change', (e) => {
                this.crossPlatform.setPersona(e.target.value);
            });
        }

        const selLineEnding = document.getElementById('settingLineEnding');
        if (selLineEnding && this.crossPlatform) {
            selLineEnding.value = this.crossPlatform.lineEnding;
            selLineEnding.addEventListener('change', (e) => {
                this.crossPlatform.setLineEnding(e.target.value);
            });
        }

        const selEncoding = document.getElementById('settingEncoding');
        if (selEncoding && this.crossPlatform) {
            selEncoding.value = this.crossPlatform.activeEncoding;
            selEncoding.addEventListener('change', (e) => {
                this.crossPlatform.setEncoding(e.target.value);
            });
        }

        const chkSound = document.getElementById('settingSoundFx');
        if (chkSound && this.crossPlatform) {
            chkSound.checked = this.crossPlatform.soundEnabled;
            chkSound.addEventListener('change', (e) => {
                this.crossPlatform.setSoundEnabled(e.target.checked);
            });
        }

        const volRange = document.getElementById('settingVolumeRange');
        if (volRange && this.crossPlatform) {
            volRange.value = String(Math.round((this.crossPlatform.soundVolume ?? 0.8) * 100));
            volRange.addEventListener('input', (e) => {
                const v = parseInt(e.target.value, 10) / 100;
                this.crossPlatform.soundVolume = v;
                localStorage.setItem('pharmagate_sound_volume', String(v));
            });
        }

        document.getElementById('btnTestSound')?.addEventListener('click', () => {
            this.crossPlatform?.playSound?.('success');
        });

        document.getElementById('btnSettingZoomMinus')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            this.crossPlatform.setZoom(this.crossPlatform.zoomFactor - 0.1);
            const disp = document.getElementById('settingZoomDisplay');
            if (disp) disp.innerText = `${Math.round(this.crossPlatform.zoomFactor * 100)}%`;
        });
        document.getElementById('btnSettingZoomPlus')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            this.crossPlatform.setZoom(this.crossPlatform.zoomFactor + 0.1);
            const disp = document.getElementById('settingZoomDisplay');
            if (disp) disp.innerText = `${Math.round(this.crossPlatform.zoomFactor * 100)}%`;
        });
        document.getElementById('btnSettingZoomReset')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            this.crossPlatform.setZoom(1.0);
            const disp = document.getElementById('settingZoomDisplay');
            if (disp) disp.innerText = '100%';
        });

        document.getElementById('btnSettingDemo50')?.addEventListener('click', () => {
            this.crossPlatform?.generateDemoPharmaInvoice?.(50);
            this.openApp('winEditor');
        });

        document.getElementById('btnExportFullBackup')?.addEventListener('click', () => {
            this.crossPlatform?.exportFullSessionBackup?.();
        });

        document.getElementById('btnClearAppCache')?.addEventListener('click', () => {
            this.crossPlatform?.clearAppCache?.();
        });
        document.getElementById('btnRefreshSnapshots')?.addEventListener('click', () => {
            this._renderSessionSnapshotsList();
        });
        document.getElementById('btnSaveSnapshotNow')?.addEventListener('click', async () => {
            if (!this.records?.length) return this._showToast('⚠️ Нечего сохранять: документ пуст.');
            const useGzip = this.crossPlatform ? this.crossPlatform.optGzipCache : true;
            await SessionCacheManager.saveSessionSnapshot(this.activeFileName, this.metaHeader, this.records, useGzip);
            await this._renderSessionSnapshotsList();
            this._showToast('💾 Снимок сессии сохранён в IndexedDB!');
        });
        this._renderSessionSnapshotsList();

        const flkCheckboxes = [
            'chkAutoMath', 'chkZeroVat', 'chkPadZeros', 'chkGtdRu',
            'chkEan13', 'chkExpDate', 'chkCryptoDataMatrix'
        ];
        const savedRules = FLKEngine.getActiveRules();
        flkCheckboxes.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            if (savedRules[id] !== undefined) el.checked = savedRules[id];
            el.addEventListener('change', () => {
                savedRules[id] = el.checked;
                localStorage.setItem('pharmagate_flk_rules', JSON.stringify(savedRules));
                this._revalidateDocument(true);
                this.crossPlatform?.playSound?.('click');
            });
        });

        this._updateUndoCounter = () => {
            const countEl = document.getElementById('storageUndoCount');
            if (countEl) {
                countEl.innerText = `${this.history.depth} / ${this.maxStackDepth}`;
            }
        };
        this._updateUndoCounter();

        document.getElementById('btnOpenSpotlight')?.addEventListener('click', () => {
            this.crossPlatform?.openCommandPalette();
        });

        document.getElementById('hudOsBadge')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            const cycle = { 'windows': 'macos', 'macos': 'linux', 'linux': 'windows' };
            const next = cycle[this.crossPlatform.currentPersona] || 'macos';
            this.crossPlatform.setPersona(next);
            if (selOs) selOs.value = next;
        });

        document.getElementById('hudLineEndingBadge')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            const next = this.crossPlatform.lineEnding === 'crlf' ? 'lf' : 'crlf';
            this.crossPlatform.setLineEnding(next);
            if (selLineEnding) selLineEnding.value = next;
        });

        document.getElementById('hudEncBadge')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            const next = this.crossPlatform.activeEncoding === 'cp866' ? 'windows-1251' : 'cp866';
            this.crossPlatform.setEncoding(next);
            if (selEncoding) selEncoding.value = next;
        });

        document.getElementById('btnZoomMinus')?.addEventListener('click', () => {
            this.crossPlatform?.setZoom(this.crossPlatform.zoomFactor - 0.1);
        });
        document.getElementById('btnZoomPlus')?.addEventListener('click', () => {
            this.crossPlatform?.setZoom(this.crossPlatform.zoomFactor + 0.1);
        });
        document.getElementById('btnToggleFullscreen')?.addEventListener('click', () => {
            this.crossPlatform?.toggleFullscreen();
        });

        document.getElementById('btnToggleSound')?.addEventListener('click', () => {
            if (!this.crossPlatform) return;
            const next = !this.crossPlatform.soundEnabled;
            this.crossPlatform.setSoundEnabled(next);
            if (chkSound) chkSound.checked = next;
        });
    }

    // =========================================================================
    // 12. ГОРЯЧИЕ КЛАВИШИ, DRAG & DROP, СЕССИИ И ДЕМО-ДАННЫЕ
    // =========================================================================

    _bindKeyboardShortcuts() {
        this.shortcuts.bindGlobalListener({
            undo: () => this.undo(),
            redo: () => this.redo(),
            auto_repair: () => this.runAutoRepair(),
            open_file: () => this.crossPlatform?.openNativeFileDialog() || document.getElementById('fileInput')?.click(),
            save_file: () => this.saveDocumentFile(),
            new_wizard: () => this.openApp('winWizard'),
            create_price: () => this.createPriceList(),
            search_grid: () => {
                const search = document.getElementById('gridSearchInput');
                if (search) {
                    this.openApp('winEditor');
                    search.focus();
                    search.select();
                }
            },
            spotlight: () => this.crossPlatform?.openCommandPalette(),
            open_guide: () => this.openApp('winGuide'),
            fullscreen: () => this.crossPlatform?.toggleFullscreen(),
            minimize_window: () => {
                const activeWin = document.querySelector('.os-window.active-window:not(.minimized)');
                if (activeWin) this.minimizeApp(activeWin.id);
            },
            close_window: () => {
                const activeWin = document.querySelector('.os-window.active-window:not(.minimized)');
                if (activeWin) this.closeApp(activeWin.id);
            }
        });
    }

    _bindDragAndDrop() {
        const overlay = document.getElementById('dragDropOverlay');
        let dragCounter = 0;

        const preventAll = (e) => {
            e.preventDefault();
            e.stopPropagation();
        };

        const events = ['dragenter', 'dragover', 'dragleave', 'drop'];
        events.forEach(eventName => {
            window.addEventListener(eventName, preventAll, { capture: true, passive: false });
            document.addEventListener(eventName, preventAll, { capture: true, passive: false });
        });

        const showOverlay = () => {
            if (overlay) {
                overlay.classList.remove('opacity-0', 'pointer-events-none');
                overlay.classList.add('opacity-100', 'pointer-events-auto');
            }
        };

        const hideOverlay = () => {
            if (overlay) {
                overlay.classList.remove('opacity-100', 'pointer-events-auto');
                overlay.classList.add('opacity-0', 'pointer-events-none');
            }
        };

        window.addEventListener('dragenter', (e) => {
            preventAll(e);
            dragCounter++;
            if (e.dataTransfer) {
                e.dataTransfer.dropEffect = 'copy';
                showOverlay();
            }
        }, { capture: true, passive: false });

        window.addEventListener('dragover', (e) => {
            preventAll(e);
            if (e.dataTransfer) {
                e.dataTransfer.dropEffect = 'copy';
            }
        }, { capture: true, passive: false });

        window.addEventListener('dragleave', (e) => {
            preventAll(e);
            dragCounter--;
            if (dragCounter <= 0) {
                dragCounter = 0;
                hideOverlay();
            }
        }, { capture: true, passive: false });

        window.addEventListener('drop', async (e) => {
            preventAll(e);
            dragCounter = 0;
            hideOverlay();

            const files = e.dataTransfer?.files;
            if (files && files.length > 0) {
                const file = files[0];
                const activeWin = document.querySelector('.os-window.active-window');
                if (!AccessWasmDriver.isAccessFile(file.name) && activeWin && activeWin.id === 'winReconcile' && /заказ|order/i.test(file.name)) {
                    try {
                        const rep = await UniversalImporter.importFile(file, file.name, null, { order:true });
                        ReconcilerService.reconcile(rep.mappedRecords, this.records);
                        this.orderRecords = rep.mappedRecords;
                        this._runReconciliation();
                        this._showToast(`⚖️ Файл заказа '${file.name}' обработан!`);
                    } catch (err) {
                        this._showToast(`❌ Ошибка загрузки заказа: ${err.message}`);
                    }
                } else {
                    this.openApp('winEditor');
                    await this.loadFile(file);
                }
            }
        }, { capture: true, passive: false });
    }

    _bindKernelRuntime() {
        if (this._kernelRuntimeUnsubscribe) return;
        this.flkAuditMode = this.kernel.getState().flk_live;
        this._kernelRuntimeUnsubscribe = this.kernel.subscribe((state, previous) => {
            if (state.auto_save !== previous.auto_save) {
                if (state.auto_save) this._startSessionAutoSaver();
                else this._stopSessionAutoSaver();
            }
            if (state.flk_live !== previous.flk_live) {
                this.flkAuditMode = state.flk_live;
                // _revalidateDocument отменяет отложенный аудит даже для формата без ФЛК.
                this._revalidateDocument();
            }
        });
        if (this.kernel.getState().auto_save) this._startSessionAutoSaver();
    }

    _stopSessionAutoSaver() {
        if (this._sessionAutoSaveTimer !== null) {
            clearInterval(this._sessionAutoSaveTimer);
            this._sessionAutoSaveTimer = null;
        }
    }

    _startSessionAutoSaver() {
        if (!this.kernel.getState().auto_save || this._sessionAutoSaveTimer !== null) return;
        this._sessionAutoSaveTimer = setInterval(async () => {
            if (!this.kernel.getState().auto_save || this._sessionAutoSaveInFlight ||
                !this._isDirtySinceSnapshot || !this.records?.length || document.hidden) return;
            this._sessionAutoSaveInFlight = true;
            try {
                // Отделяем снимок от изменяемого массива до асинхронного открытия IndexedDB.
                const name = this.activeFileName;
                const meta = structuredClone(this.metaHeader);
                const records = structuredClone(this.records);
                const useGzip = this.crossPlatform ? this.crossPlatform.optGzipCache : true;
                // Новые правки во время записи снова установят dirty=true.
                this._isDirtySinceSnapshot = false;
                const id = await SessionCacheManager.saveSessionSnapshot(name, meta, records, useGzip);
                if (!id) this._isDirtySinceSnapshot = true;
            } catch (error) {
                this._isDirtySinceSnapshot = true;
                console.warn('[SessionAutoSaver] Снимок не сохранён; повтор при следующем тике.', error);
            } finally {
                this._sessionAutoSaveInFlight = false;
            }
        }, 60000);
    }

    async _renderSessionSnapshotsList() {
        const container = document.getElementById('sessionSnapshotsList');
        if (!container) return;

        try {
            const snapshots = await SessionCacheManager.listSnapshots(15);
            if (!snapshots.length) {
                container.innerHTML = '<div class="text-slate-500 italic text-[11px] py-2">Сохранённых снимков пока нет. Автосохранение срабатывает каждые 60 секунд.</div>';
                return;
            }

            container.innerHTML = snapshots.map(snap => {
                const dt = new Date(snap.created_at).toLocaleString('ru-RU');
                const name = String(snap.document_name || 'Без имени')
                    .replaceAll('&', '&amp;')
                    .replaceAll('<', '&lt;')
                    .replaceAll('>', '&gt;')
                    .replaceAll('"', '&quot;');
                return `
                    <div class="p-2 rounded-lg bg-[#040711] border border-slate-800 flex items-center justify-between gap-2">
                        <div class="min-w-0">
                            <div class="font-semibold text-white text-[11px] truncate">${name}</div>
                            <div class="text-[10px] text-slate-400 font-mono">${dt} · ${snap.records_count} строк · ${snap.size_kb} КБ ${snap.is_compressed ? '(GZIP)' : ''}</div>
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                            <button onclick="window.PharmaGate.restoreSessionById('${snap.snapshot_id}')" class="px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-semibold cursor-pointer">Восстановить</button>
                            <button onclick="window.PharmaGate.deleteSessionById('${snap.snapshot_id}')" class="px-1.5 py-1 rounded bg-slate-800 hover:bg-red-900/60 text-slate-400 hover:text-red-300 text-[10px] cursor-pointer" title="Удалить снимок">✕</button>
                        </div>
                    </div>
                `;
            }).join('');
        } catch (err) {
            container.innerHTML = `<div class="text-red-400 text-[11px]">Ошибка чтения IndexedDB: ${err.message}</div>`;
        }
    }

    async restoreSessionById(snapshotId) {
        const payload = await SessionCacheManager.restoreSessionSnapshot(snapshotId);
        if (!payload || !Array.isArray(payload.records)) {
            return this._showToast('❌ Не удалось распаковать снимок сессии.');
        }

        this.history.clear();
        this._updateUndoCounter?.();
        this.records = payload.records;
        this.metaHeader = payload.meta_header || {};
        this.activeFileName = payload.document_name || 'Восстановленный.dbf';

        const sampleFields = this.records.length > 0 ? Object.keys(this.records[0]) : [];
        this.setFormatDriver(FormatRegistry.detectByFields(sampleFields));

        const badge = document.getElementById('winEditorFileBadge');
        if (badge) badge.innerText = `${this.activeFileName} (восстановлен)`;

        this.openApp('winEditor');
        this._revalidateDocument(true);
        this._showToast(`✅ Сессия '${this.activeFileName}' (${this.records.length} строк) восстановлена!`);
    }

    async deleteSessionById(snapshotId) {
        await SessionCacheManager.deleteSnapshot(snapshotId);
        await this._renderSessionSnapshotsList();
    }

    async _checkCrashRecoveryBanner() {
        try {
            const snapshots = await SessionCacheManager.listSnapshots(1);
            if (!snapshots.length) return;
            const latest = snapshots[0];
            const ageHours = (Date.now() - new Date(latest.created_at).getTime()) / 3600000;
            if (ageHours > 24 || latest.records_count <= 2) return;

            const banner = document.createElement('div');
            banner.className = 'fixed bottom-16 left-6 z-[99990] bg-[#0e1422]/95 backdrop-blur-xl text-white border border-blue-500/60 px-4 py-3 rounded-2xl shadow-2xl text-xs flex items-center gap-3 max-w-md';
            banner.innerHTML = `
                <span class="text-xl">🕒</span>
                <div class="flex-1 min-w-0">
                    <div class="font-bold text-white">Найдена недавняя автосессия</div>
                    <div class="text-[11px] text-slate-300 truncate">${String(latest.document_name || 'Документ').replace(/[<>&"]/g, '')} (${latest.records_count} строк)</div>
                </div>
                <button id="btnBannerRestore" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] cursor-pointer shrink-0">Восстановить</button>
                <button id="btnBannerDismiss" class="text-slate-400 hover:text-white text-xs cursor-pointer px-1">✕</button>
            `;
            document.body.appendChild(banner);

            banner.querySelector('#btnBannerRestore')?.addEventListener('click', () => {
                this.restoreSessionById(latest.snapshot_id);
                banner.remove();
            });
            banner.querySelector('#btnBannerDismiss')?.addEventListener('click', () => banner.remove());
            setTimeout(() => banner.remove(), 15000);
        } catch (_) {}
    }

    _showToast(msg) {
        const t = document.createElement("div");
        t.className = "fixed bottom-16 right-8 z-50 bg-[#0e1422] text-white border border-slate-700 px-4 py-2.5 rounded-xl shadow-2xl text-xs font-semibold flex items-center gap-2";
        t.innerText = msg;
        document.body.appendChild(t);
        setTimeout(() => { 
            t.style.opacity = "0"; 
            t.style.transition = "opacity 0.3s"; 
            setTimeout(() => t.remove(), 300); 
        }, 2500);
    }

    _loadDemoData() {
        this.history.clear();
        this._updateUndoCounter?.();
        this.records = [
            {
                NDOC: "407",
                DATEDOC: "2026-08-23",
                CODEPST: "000006",
                EAN13: "4657786240081",
                PRICE1: 15000.00,
                PRICE2: 17000.00,
                PRICE2N: 17000.00,
                QNT: 2.0,
                SER: "Е621125",
                GDATE: "2028-05-31",
                DATEMADE: "2026-05-01",
                NAME: "АртроМовиа суприм р-р 2,2% 2,2мл шприц №1",
                CNTR: "Россия",
                FIRM: "ООО АтрианМГ",
                NDS: 0,
                REGPRC: 17000.00,
                NUMGTD: "б/гтд",
                SERTIF: "РЗН 2024/1145",
                SUMSTR: 34000.00,
                SUMSNDS: 0.00,
                PODRCD: "771069",
                BILLNUM: "407",
                BILLDT: "2026-08-23",
                NUMZ: 407,
                DATEZ: "2026-08-23",
                MARK: 1,
                GTIN: "04657786240081",
                SUBJID: ""
            },
            {
                NDOC: "407",
                DATEDOC: "2026-08-23",
                CODEPST: "000012",
                EAN13: "4607003560010",
                PRICE1: 120.00,
                PRICE2: 150.00,
                PRICE2N: 136.36,
                QNT: 10.0,
                SER: "А102030",
                GDATE: "2027-10-15",
                DATEMADE: "2025-10-01",
                NAME: "Аспирин 500мг таб №20",
                CNTR: "Германия",
                FIRM: "Байер АГ",
                NDS: 10,
                REGPRC: 150.00,
                NUMGTD: "10130010/120825/0014520",
                SERTIF: "РОСС DE.ФМ08.Д01245",
                SUMSTR: 1500.00,
                SUMSNDS: 136.40,
                PODRCD: "771069",
                BILLNUM: "407",
                BILLDT: "2026-08-23",
                NUMZ: 407,
                DATEZ: "2026-08-23",
                MARK: 1,
                GTIN: "04607003560010",
                SUBJID: ""
            }
        ];

        this.metaHeader = {
            NDOC: "407",
            DATEDOC: "2026-08-23",
            REGION_CODE: "77",
            SENDER_NAME: "ООО «АтрианМГ»",
            SENDER_INN: "7700123456",
            SENDER_KPP: "770101001",
            RCV_NAME: "Аптека НЕО-ФАРМ №1069",
            RCV_INN: "7734123456",
            RCV_KPP: "773401001",
            PODRCD: "771069",
            CONTRACT_NUM: "ДОГ-2026/01"
        };

        this.mainGrid?.updateData(this.records, this.schema, []);
        this._revalidateDocument(true);
    }
}

// Запуск WebOS при полной загрузке DOM-дерева
document.addEventListener('DOMContentLoaded', () => {
    const app = new PharmaGateWebOS();
    app.init().catch(err => console.error("[WebOS] Фатальный сбой инициализации:", err));
    window.PharmaGate = app;
});

