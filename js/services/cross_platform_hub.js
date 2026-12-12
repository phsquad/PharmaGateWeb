/**
 * js/services/cross_platform_hub.js - Модуль кроссплатформенной совместимости (Linux, macOS, Windows).
 * 
 * Включает:
 * 1. Определение хостовой ОС (macOS, Windows, Linux, iOS/Android) и адаптация стилей окон/панелей.
 * 2. Родные стили окон (macOS Traffic Lights слева vs Windows Fluent справа vs Linux Adwaita).
 * 3. Динамические горячие клавиши (⌘ Cmd для Mac vs Ctrl для Win/Linux) и поддержка жестов трекпада.
 * 4. File System Access API (прямое чтение и сохранение файлов без загрузки в папку Downloads).
 * 5. Буфер обмена: интеграция с MS Excel (Win/Mac), Apple Numbers (macOS) и LibreOffice Calc (Linux).
 * 6. Переключатель кодировок (DOS CP866 / Win CP1251 / UTF-8) и окончаний строк (Windows CRLF ↔ Linux/Mac LF).
 * 7. Spotlight / Command Palette (⌘K / Ctrl+K) с быстрым поиском действий.
 * 8. Генератор демонстрационных фармацевтических накладных для быстрого тестирования на любой ОС.
 * 9. Синтезатор звуковых эффектов Web Audio API.
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { PharmaMath } from '../engine/pharma_math.js';
import { KERNEL_PRESETS, KERNEL_PRESET_LABELS } from '../engine/subsystem_kernel.js';

export class CrossPlatformHub {
    constructor(appInstance) {
        this.app = appInstance;
        this.kernel = appInstance.kernel;
        if (!this.kernel) throw new Error('SubsystemKernel must be initialized before CrossPlatformHub');
        this._kernelState = this.kernel.getState();
        this._kernelUnsubscribe = null;
        this._kernelAutoLite = false;
        this.activeFileHandle = null;
        this.detectedOs = this._detectHostOs();
        this.configuredOs = localStorage.getItem('pharmagate_os_persona') || 'auto';
        this.activeLineEnding = localStorage.getItem('pharmagate_line_ending') || (this.detectedOs === 'windows' ? 'crlf' : 'lf');
        this.activeEncoding = localStorage.getItem('pharmagate_export_encoding') || 'cp866';
        this.audioEnabled = this._kernelState.audio_synth;
        this.soundVolume = parseFloat(localStorage.getItem('pharmagate_sound_volume') || '0.8');
        this.zoomLevel = parseFloat(localStorage.getItem('pharmagate_zoom_level') || '1.0');
        this.themeNames = Object.freeze({
            'pharma-light':'Чистый день', 'anthropic-warm':'Тёплая бумага', 'office-classic':'Деловой офис',
            'obsidian-dark':'Глубокий графит', nebula:'Ночная туманность', matrix:'Матрица'
        });
        this.activeTheme = localStorage.getItem('pharmagate_theme') || 'obsidian-dark';
        this.accentColor = localStorage.getItem('pharmagate_accent') || 'blue';
        this.autoDpiEnabled = localStorage.getItem('pharmagate_auto_dpi') === 'true';
        this.liteModeEnabled = !this._kernelState.visual_fx;
        this.autoLiteMode = localStorage.getItem('pharmagate_auto_lite_mode') !== 'false';
        this.uiDensity = ({normal:'standard',compact:'compact',large:'spacious'})[localStorage.getItem('pg_ui_density')] || localStorage.getItem('pharmagate_ui_density') || 'standard';
        this.startMenuCompact = localStorage.getItem('pharmagate_start_menu_compact') === 'true';
        this.startMenuScaleSync = localStorage.getItem('pharmagate_start_menu_sync') !== 'false';
        this.customWallpaper = localStorage.getItem('pharmagate_custom_wallpaper') || '';
        this.taskbarPos = localStorage.getItem('pharmagate_taskbar_pos') || 'bottom';
        this.timeFormat = localStorage.getItem('pharmagate_time_format') || '24';
        this.timeZone = localStorage.getItem('pharmagate_timezone') || 'msk';
        this.timeSeconds = localStorage.getItem('pharmagate_time_seconds') === 'true';
        this.timeShowDate = localStorage.getItem('pharmagate_time_show_date') !== 'false';
        this.timeShowDow = localStorage.getItem('pharmagate_time_show_dow') !== 'false';
        this.optimizationProfile = localStorage.getItem('pharmagate_opt_profile') || 'laptop';
        this.optAnimations = localStorage.getItem('pharmagate_opt_animations') !== 'false';
        this.optBackdropBlur = localStorage.getItem('pharmagate_opt_blur') !== 'false';
        this.optBoxShadows = localStorage.getItem('pharmagate_opt_shadows') !== 'false';
        this.optTurboGrid = localStorage.getItem('pharmagate_opt_turbogrid') === 'true';
        this.optFlkAuditMode = this._kernelState.flk_live;
        this.optBatterySaver = localStorage.getItem('pharmagate_opt_battery') === 'true';
        this.optTouchMode = localStorage.getItem('pharmagate_opt_touch') === 'true';
        this.optGzipCache = localStorage.getItem('pharmagate_opt_gzip') !== 'false';
        this.calCurrentYear = new Date().getFullYear();
        this.calCurrentMonth = new Date().getMonth();
        this.pharmaTimerSeconds = 15 * 60;
        this.pharmaTimerRunning = false;
        this.pharmaTimerInterval = null;
        this.audioCtx = null;
    }

    get detectedHost() {
        return { name: this._getOsDisplayName(this.detectedOs) };
    }

    get currentPersona() {
        return this.configuredOs;
    }

    setPersona(persona) {
        this.setOsPersona(persona);
    }

    get lineEnding() {
        return this.activeLineEnding;
    }

    get soundEnabled() {
        return this.audioEnabled;
    }

    setSoundEnabled(enabled) {
        this.toggleSound(enabled);
    }

    get zoomFactor() {
        return this.zoomLevel;
    }

    setZoom(level) {
        this.applyZoom(level);
    }

    /**
     * Инициализация всех систем кроссплатформенности
     */
    init() {
        if (this._initialized) return;
        this._initialized = true;
        this._applyOsPersona();
        this.app.studio?.syncWorkspace?.();
        this._initSpotlightPalette();
        this._initClipboardPasteListener();
        this._initZoomAndDisplayControls();
        this._initUiDensityControls();
        this._updateUiShortcutsBadges();
        this._renderSystemIndicators();
        this._initDesktopCustomization();
        // Контекстное меню управляется ContextMenuEngine в app.js
        this._initThemeAndAccentControls();
        this._initLiteMode();
        this._initScaleAndDpiControls();
        this._initDesktopQuickWidget();
        this._initTimeAndClock();
        this._initHardwareOptimization();
        this._initDesktopGadgets();
        this._initTaskbarPositionAndStyle();
        this._initKernelControls();
        this._kernelUnsubscribe = this.kernel.subscribe((state, previous, change) => {
            this._applyKernelState(state, previous, change);
        });
        this._applyKernelState(this.kernel.getState());
        this._checkNetworkConnectionSpeed();
        console.log(`[CrossPlatformHub] Инициализирован. ОС: ${this.detectedOs} (Режим: ${this.configuredOs}), Перевод строк: ${this.activeLineEnding.toUpperCase()}, Звук: ${this.audioEnabled}, Тема: ${this.activeTheme}, Lite-Mode: ${this.liteModeEnabled}`);
    }

    // =========================================================================
    // 1. ДЕТЕКЦИЯ И АДАПТАЦИЯ ОС (macOS / Windows / Linux)
    // =========================================================================

    _detectHostOs() {
        const ua = navigator.userAgent || '';
        const platform = navigator.userAgentData?.platform || navigator.platform || '';
        if (/mac|iphone|ipad|ipod/i.test(platform) || /macintosh|mac os x/i.test(ua)) return 'macos';
        if (/win/i.test(platform) || /windows/i.test(ua)) return 'windows';
        if (/linux/i.test(platform) || /linux|x11/i.test(ua)) return 'linux';
        return 'windows';
    }

    getEffectiveOs() {
        return this.configuredOs === 'auto' ? this.detectedOs : this.configuredOs;
    }

    setOsPersona(persona) {
        this.configuredOs = persona;
        localStorage.setItem('pharmagate_os_persona', persona);
        this._applyOsPersona();
        this.app.studio?.syncWorkspace?.();
        this._updateUiShortcutsBadges();
        this._renderSystemIndicators();
        this.playSound('click');
        this.app._showToast(`🖥️ Режим оформления переключен на: ${this._getOsDisplayName(this.getEffectiveOs())}`);
    }

    _getOsDisplayName(os) {
        if (os === 'macos') return 'macOS (Apple Cupertino)';
        if (os === 'windows') return 'Windows 11 (Microsoft Fluent)';
        if (os === 'linux') return 'Linux (GNOME / KDE / Ubuntu)';
        return os;
    }

    _applyOsPersona() {
        const effectiveOs = this.getEffectiveOs();
        const root = document.documentElement;

        root.classList.remove('os-mode-macos', 'os-mode-windows', 'os-mode-linux');
        root.classList.add(`os-mode-${effectiveOs}`);

        // Обновляем шапки окон: в macOS кнопки перемещаются влево в виде Traffic Lights
        document.querySelectorAll('.os-window').forEach(win => {
            const header = win.querySelector('.win-header');
            if (!header) return;

            const titleWrap = header.querySelector('.flex.items-center.gap-2');
            const btnsWrap = header.querySelector('.flex.items-center.gap-1');

            if (effectiveOs === 'macos') {
                if (btnsWrap && !btnsWrap.classList.contains('mac-traffic-lights')) {
                    btnsWrap.classList.add('mac-traffic-lights', 'order-first', 'mr-3');
                    header.classList.add('flex-row', 'items-center');
                    if (titleWrap) titleWrap.classList.add('flex-1', 'text-center', 'pr-8');
                }
            } else {
                if (btnsWrap && btnsWrap.classList.contains('mac-traffic-lights')) {
                    btnsWrap.classList.remove('mac-traffic-lights', 'order-first', 'mr-3');
                    if (titleWrap) titleWrap.classList.remove('flex-1', 'text-center', 'pr-8');
                }
            }
        });

        // Обновляем вид кнопки «Пуск»
        const startBtn = document.getElementById('btnStartMenu');
        if (startBtn) {
            if (effectiveOs === 'macos') {
                startBtn.innerHTML = '🍎';
                startBtn.title = 'Меню Apple (macOS)';
            } else if (effectiveOs === 'linux') {
                startBtn.innerHTML = '🐧';
                startBtn.title = 'Меню приложений (Linux)';
            } else {
                startBtn.innerHTML = '🪟';
                startBtn.title = 'Меню Пуск (Windows)';
            }
        }
    }

    _updateUiShortcutsBadges() {
        const isMac = this.getEffectiveOs() === 'macos';
        const modKey = isMac ? '⌘' : 'Ctrl+';
        const optKey = isMac ? '⌥' : 'Alt+';

        // Обновляем подсказки клавиш
        const keyO = document.getElementById('kbdOpenHint');
        if (keyO) keyO.innerText = `${modKey}O`;
        const keyS = document.getElementById('kbdSaveHint');
        if (keyS) keyS.innerText = `${modKey}S`;
        const keyK = document.getElementById('kbdSpotlightHint');
        if (keyK) keyK.innerText = `${modKey}K`;
        const keyZ = document.getElementById('kbdUndoHint');
        if (keyZ) keyZ.innerText = `${modKey}Z`;
        const keyY = document.getElementById('kbdRedoHint');
        if (keyY) keyY.innerText = isMac ? `⌘⇧Z` : `Ctrl+Y`;
    }

    // =========================================================================
    // 2. NATIVE FILE SYSTEM ACCESS API (Chromium на Mac, Windows, Linux)
    // =========================================================================

    async openNativeFileDialog() {
        if ('showOpenFilePicker' in window) {
            try {
                const handles = await window.showOpenFilePicker({
                    types: [
                        {
                            description: 'Фармацевтические документы (DBF, Excel, XML, JSON, CSV, Access)',
                            accept: {
                                'application/x-dbf': ['.dbf'],
                                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
                                'application/vnd.ms-excel': ['.xls'],
                                'text/xml': ['.xml'],
                                'application/json': ['.json'],
                                'text/csv': ['.csv'],
                                'application/x-msaccess': ['.accdb', '.mdb']
                            }
                        }
                    ],
                    multiple: true
                });

                if(handles.length>1){this.app.release.batch(await Promise.all(handles.map(h=>h.getFile())));return true;}
                const [handle]=handles;
                if (handle) {
                    this.activeFileHandle = handle;
                    const file = await handle.getFile();
                    this.playSound('click');
                    await this.app.loadFile(file);
                    return true;
                }
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.warn('[CrossPlatformHub] showOpenFilePicker сбой, используем fallback:', err);
                } else {
                    return false;
                }
            }
        }

        // Fallback: стандартный input[type=file]
        document.getElementById('fileInput')?.click();
        return false;
    }

    async saveNativeFileDialog(filename, blob) {
        if ('showSaveFilePicker' in window) {
            try {
                const ext = filename.split('.').pop().toLowerCase();
                const mimeType = ext === 'dbf' ? 'application/x-dbf' : (ext === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/xml');
                
                const handle = await window.showSaveFilePicker({
                    suggestedName: filename,
                    types: [{
                        description: `Файл ${ext.toUpperCase()}`,
                        accept: { [mimeType]: [`.${ext}`] }
                    }]
                });

                if (handle) {
                    const writable = await handle.createWritable();
                    await writable.write(blob);
                    await writable.close();
                    this.activeFileHandle = handle;
                    this.playSound('success');
                    this.app._showToast(`💾 Файл '${handle.name}' успешно сохранен на диск через File System API!`);
                    return true;
                }
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.warn('[CrossPlatformHub] showSaveFilePicker сбой, используем fallback:', err);
                } else {
                    return false;
                }
            }
        }

        // Fallback: стандартное скачивание через <a>
        const link = document.createElement('a');
        const blobUrl = URL.createObjectURL(blob);
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        this.playSound('success');
        return true;
    }

    // =========================================================================
    // 3. БУФЕР ОБМЕНА: ИНТЕГРАЦИЯ С EXCEL, LIBREOFFICE CALC И APPLE NUMBERS
    // =========================================================================

    _initClipboardPasteListener() {
        window.addEventListener('paste', async (e) => {
            // Если фокус в текстовом инпуте - не перехватываем
            if (e.target.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('#winScanner.active-window:not(.minimized)')) return;

            const clipText = e.clipboardData?.getData('text/plain') || '';
            if (!clipText || !clipText.includes('\t')) return; // Не табличные данные

            e.preventDefault();
            this._handlePastedTableData(clipText);
        });
    }

    async _handlePastedTableData(tsvText) {
        try {
            const lines = tsvText.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
            if (lines.length < 2) return;

            const rawHeaders = lines[0].split('\t').map(h => h.trim());
            const dataRows = lines.slice(1);

            const confirmed = confirm(
                `📋 Обнаружены табличные данные из буфера обмена (${lines.length - 1} строк, колонок: ${rawHeaders.length}).\n\n` +
                `Импортировать в текущую накладную?`
            );
            if (!confirmed) return;

            const newRecords = [];
            dataRows.forEach(line => {
                const cols = line.split('\t');
                const rec = {};
                this.app.schema.fields.forEach((f, idx) => {
                    const headerIdx = rawHeaders.findIndex(h => h.toUpperCase() === f.name.toUpperCase());
                    if (headerIdx !== -1 && cols[headerIdx] !== undefined) {
                        const val = cols[headerIdx].trim();
                        rec[f.name] = (f.type === 'N' || f.type === 'F') ? (parseFloat(val.replace(',', '.')) || 0) : val;
                    } else if (cols[idx] !== undefined) {
                        const val = cols[idx].trim();
                        rec[f.name] = (f.type === 'N' || f.type === 'F') ? (parseFloat(val.replace(',', '.')) || 0) : val;
                    } else {
                        rec[f.name] = (f.type === 'N' || f.type === 'F') ? 0 : '';
                    }
                });
                newRecords.push(rec);
            });

            await this.app.mainGrid.addRows(newRecords);
            this.playSound('success');
            this.app._showToast(`📋 Добавлено ${newRecords.length} строк из буфера обмена (Excel / Calc / Numbers)!`);
        } catch (err) {
            console.error('[CrossPlatformHub] Ошибка парсинга буфера обмена:', err);
            this.app._showToast(`❌ Ошибка вставки: ${err.message}`);
        }
    }

    async copyCurrentGridAsTsv() {
        if (!this.app.records.length) {
            this.app._showToast("⚠️ Накладная пуста, нечего копировать!");
            return;
        }

        const success = await this.app.mainGrid.exportToClipboardTSV();
        if (success) {
            this.playSound('click');
            this.app._showToast(`📋 ${this.app.records.length} строк скопировано в буфер обмена! Вставьте в Excel / Calc / Numbers.`);
        }
    }

    // =========================================================================
    // 4. КОДИРОВКИ И ОКОНЧАНИЯ СТРОК (Windows CRLF ↔ Linux/Mac LF)
    // =========================================================================

    setLineEnding(le) {
        this.activeLineEnding = le.toLowerCase() === 'crlf' ? 'crlf' : 'lf';
        localStorage.setItem('pharmagate_line_ending', this.activeLineEnding);
        this._renderSystemIndicators();
        this.playSound('click');
        this.app._showToast(`📄 Формат окончаний строк: ${this.activeLineEnding.toUpperCase()} (${this.activeLineEnding === 'crlf' ? 'Windows \\r\\n' : 'Linux / macOS \\n'})`);
    }

    setEncoding(enc) {
        this.activeEncoding = enc;
        localStorage.setItem('pharmagate_export_encoding', enc);
        this._renderSystemIndicators();
        this.playSound('click');
        this.app._showToast(`🔤 Целевая кодировка экспорта: ${enc.toUpperCase()}`);
    }

    getLineEndingString() {
        return this.activeLineEnding === 'crlf' ? '\r\n' : '\n';
    }

    // =========================================================================
    // 5. ДИСПЛЕЙ, МАСШТАБ, ПОЛНЫЙ ЭКРАН И ЖЕСТЫ
    // =========================================================================

    _initZoomAndDisplayControls() {
        // F11 и остальные глобальные горячие клавиши управляются PharmaGateWebOS
    }

    applyZoom(level, showToast = false, fromWorkspace = false) {
        const studio=this.app?.studio;
        if(!fromWorkspace&&studio?.previewWindow&&Number.isFinite(Number(level))){
            const pct=Math.min(175,Math.max(75,Math.round(Number(level)*20)*5));
            studio.setPreference('dpi',String(pct));
            return;
        }
        this.zoomLevel = Math.max(0.75, Math.min(1.75, Math.round((Number.isFinite(Number(level)) ? Number(level) : 1) * 100) / 100));
        localStorage.setItem('pharmagate_zoom_level', String(this.zoomLevel));

        const desktop = document.getElementById('desktopArea');
        if (desktop) {
            desktop.style.transformOrigin = 'top left';
            // DesktopUX owns the physical work area and applies the logical DPI scale.
            if (!this.app?.desktopUX) desktop.style.zoom = `${this.zoomLevel * 100}%`;
            this.app?.desktopUX?.schedule();
        }

        document.documentElement.style.setProperty('--os-zoom', String(this.zoomLevel));

        // Пропорциональное масштабирование Меню Пуск при включенной синхронизации
        const startMenu = document.getElementById('startMenu');
        if (startMenu && !startMenu.classList.contains('start-menu-fullscreen')) {
            if (this.startMenuScaleSync) {
                const s = Math.min(1.25, Math.max(0.75, this.zoomLevel));
                startMenu.style.transform = s !== 1 ? `scale(${s})` : '';
                if (!startMenu.style.top || startMenu.style.top === 'auto') {
                    startMenu.style.transformOrigin = 'bottom left';
                } else {
                    startMenu.style.transformOrigin = 'top left';
                }
            } else {
                startMenu.style.transform = '';
            }
        }

        const pct = Math.round(this.zoomLevel * 100);
        const str = `${pct}%`;

        // Обновление всех текстовых индикаторов
        const hudZoomVal = document.getElementById('hudZoomVal');
        if (hudZoomVal) hudZoomVal.innerText = str;

        const scalePercentageLabel = document.getElementById('scalePercentageLabel');
        if (scalePercentageLabel) scalePercentageLabel.innerText = str;

        const dropdownScaleVal = document.getElementById('dropdownScaleVal');
        if (dropdownScaleVal) dropdownScaleVal.innerText = str;

        const settingZoomDisplay = document.getElementById('settingZoomDisplay');
        if (settingZoomDisplay) settingZoomDisplay.innerText = str;

        const quickWidgetScaleVal = document.getElementById('quickWidgetScaleVal');
        if (quickWidgetScaleVal) quickWidgetScaleVal.innerText = str;

        const startMenuScaleValueBadge = document.getElementById('startMenuScaleValueBadge');
        if (startMenuScaleValueBadge) startMenuScaleValueBadge.innerText = str;

        // Синхронизация слайдеров
        const scaleSlider = document.getElementById('scaleSlider');
        if (scaleSlider && parseInt(scaleSlider.value, 10) !== pct) scaleSlider.value = String(pct);

        const startScaleSlider = document.getElementById('startScaleSlider');
        if (startScaleSlider && parseInt(startScaleSlider.value, 10) !== pct) startScaleSlider.value = String(pct);

        const dropdownScaleSlider = document.getElementById('dropdownScaleSlider');
        if (dropdownScaleSlider && parseInt(dropdownScaleSlider.value, 10) !== pct) dropdownScaleSlider.value = String(pct);

        const quickWidgetScaleSlider = document.getElementById('quickWidgetScaleSlider');
        if (quickWidgetScaleSlider && parseInt(quickWidgetScaleSlider.value, 10) !== pct) quickWidgetScaleSlider.value = String(pct);
        const trayZoom = document.getElementById('traySummaryZoom');
        if (trayZoom) trayZoom.innerText = str;

        // Подсветка кнопок пресетов
        document.querySelectorAll('.btn-scale-preset').forEach(btn => {
            const btnVal = Math.round(parseFloat(btn.getAttribute('data-scale')) * 100);
            const active = btnVal === pct;
            btn.className = active
                ? 'btn-scale-preset active py-1 px-2 rounded-lg bg-blue-600 text-white font-semibold border border-blue-500 font-mono text-[11px] text-center transition-colors'
                : 'btn-scale-preset py-1 px-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white border border-slate-700 font-mono text-[11px] text-center transition-colors';
        });

        document.querySelectorAll('.btn-quick-scale').forEach(btn => {
            const btnVal = Math.round(parseFloat(btn.getAttribute('data-quickscale')) * 100);
            const active = btnVal === pct;
            btn.className = active
                ? 'btn-quick-scale py-0.5 rounded bg-blue-600 text-white font-mono text-[10px] text-center font-bold transition-colors'
                : 'btn-quick-scale py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono text-[10px] text-center transition-colors';
        });

        document.querySelectorAll('.btn-start-scale-preset').forEach(btn => {
            const btnVal = Math.round(parseFloat(btn.getAttribute('data-scale')) * 100);
            const active = btnVal === pct;
            btn.className = active
                ? 'btn-start-scale-preset py-1 rounded bg-blue-600 text-white font-bold transition-colors text-center'
                : 'btn-start-scale-preset py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors text-center';
        });

        if (showToast) {
            this.playSound('click');
            this.app._showToast(`🔍 Масштаб экрана: ${pct}%`);
        }
    }

    // =========================================================================
    // 5.1 ПЛОТНОСТЬ ИНТЕРФЕЙСА (UI DENSITY) И КОМПАКТНЫЙ РЕЖИМ
    // =========================================================================

    _initUiDensityControls() {
        // Применяем сохраненный класс плотности к корню документа
        document.documentElement.classList.remove('density-compact', 'density-spacious');
        if (this.uiDensity === 'compact') {
            document.documentElement.classList.add('density-compact');
        } else if (this.uiDensity === 'spacious') {
            document.documentElement.classList.add('density-spacious');
        }

        // Применяем компактное меню пуск
        const startMenu = document.getElementById('startMenu');
        if (startMenu && this.startMenuCompact) {
            startMenu.classList.add('start-menu-compact');
        }

        // Кнопки плотности в меню «Пуск» (Вкладка Масштаб)
        document.getElementById('btnStartDensityCompact')?.addEventListener('click', () => this.setUiDensity('compact', true));
        document.getElementById('btnStartDensityStandard')?.addEventListener('click', () => this.setUiDensity('standard', true));
        document.getElementById('btnStartDensitySpacious')?.addEventListener('click', () => this.setUiDensity('spacious', true));

        // Кнопка переключения плотности в заголовке меню Пуск
        document.getElementById('btnStartMenuDensityToggle')?.addEventListener('click', () => this.toggleUiDensity(true));

        // Кнопка компактного вида меню Пуск в заголовке
        document.getElementById('btnStartMenuCompact')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleStartMenuCompact();
        });

        // Кнопка переключения компактного вида меню в табе Масштаб
        document.getElementById('btnStartToggleCompactMenu')?.addEventListener('click', () => this.toggleStartMenuCompact());

        // Чекбокс синхронизации масштаба меню Пуск
        const chkSync = document.getElementById('chkStartSyncScale');
        if (chkSync) {
            chkSync.checked = this.startMenuScaleSync;
            chkSync.addEventListener('change', (e) => this.setStartMenuSync(e.target.checked));
        }

        // Кнопки плотности в выпадающем меню панели задач
        document.querySelectorAll('.btn-dropdown-density').forEach(btn => {
            btn.addEventListener('click', () => {
                const density = btn.getAttribute('data-density');
                if (density) this.setUiDensity(density, true);
            });
        });

        // Кнопки плотности в Окне Настроек
        document.querySelectorAll('.btn-settings-density').forEach(btn => {
            btn.addEventListener('click', () => {
                const density = btn.getAttribute('data-density');
                if (density) this.setUiDensity(density, true);
            });
        });

        // Синхронизация всех индикаторов
        this._syncDensityUi();
        this._syncStartMenuCompactUi(this.startMenuCompact);
    }

    setUiDensity(density, showToast = true) {
        this.uiDensity = ['compact', 'standard', 'spacious'].includes(density) ? density : 'standard';
        localStorage.setItem('pharmagate_ui_density', this.uiDensity);
        const choice={standard:'normal',compact:'compact',spacious:'large'}[this.uiDensity];
        localStorage.setItem('pg_ui_density',choice);
        document.documentElement.dataset.density=choice;
        if(this.app.studio?.density51){
            this.app.studio.density51.value=choice;
            this.app.studio.syncWorkspace();
        }

        document.documentElement.classList.remove('density-compact', 'density-spacious');
        if (this.uiDensity === 'compact') {
            document.documentElement.classList.add('density-compact');
        } else if (this.uiDensity === 'spacious') {
            document.documentElement.classList.add('density-spacious');
        }

        this._syncDensityUi();
        this.arrangeIconsGrid(false);

        if (showToast) {
            const names = {
                compact: '📦 Компактный (ERP плотность, +50% строк)',
                standard: '⚖️ Стандартный (Сбалансированный)',
                spacious: '🖥️ Просторный (Touch / 4K)'
            };
            this.playSound('click');
            this.app._showToast(`Плотность интерфейса: ${names[this.uiDensity] || this.uiDensity}`);
        }
    }

    toggleUiDensity(showToast = true) {
        const next = this.uiDensity === 'compact' ? 'standard' : 'compact';
        this.setUiDensity(next, showToast);
    }

    toggleStartMenuCompact(compact) {
        const startMenu = document.getElementById('startMenu');
        if (!startMenu) return;
        const isNow = compact !== undefined ? compact : !startMenu.classList.contains('start-menu-compact');
        startMenu.classList.toggle('start-menu-compact', isNow);
        this.startMenuCompact = isNow;
        localStorage.setItem('pharmagate_start_menu_compact', String(isNow));
        this._syncStartMenuCompactUi(isNow);
        this.playSound('click');
        this.app._showToast(isNow ? "🪟 Меню «Пуск»: Компактный режим" : "🪟 Меню «Пуск»: Обычный размер");
    }

    setStartMenuSync(enabled) {
        this.startMenuScaleSync = Boolean(enabled);
        localStorage.setItem('pharmagate_start_menu_sync', String(this.startMenuScaleSync));
        this.applyZoom(this.zoomLevel, false, true);
    }

    _syncDensityUi() {
        // 1. Бейдж в Меню Пуск
        const btnStartMenuDensityToggle = document.getElementById('btnStartMenuDensityToggle');
        if (btnStartMenuDensityToggle) {
            btnStartMenuDensityToggle.textContent = this.uiDensity === 'compact' ? '📦 Компакт' : (this.uiDensity === 'spacious' ? '🖥️ Просторный' : '⚖️ Стандарт');
            btnStartMenuDensityToggle.className = this.uiDensity === 'compact'
                ? 'px-2 py-0.5 rounded-full bg-blue-600/30 text-blue-300 border border-blue-500/40 font-mono text-[10px] cursor-pointer'
                : 'px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono text-[10px] cursor-pointer';
        }

        // 2. Вкладка Масштаб в Меню Пуск
        const startMenuDensityStatus = document.getElementById('startMenuDensityStatus');
        if (startMenuDensityStatus) {
            startMenuDensityStatus.textContent = this.uiDensity === 'compact' ? 'Компактный ERP' : (this.uiDensity === 'spacious' ? 'Просторный' : 'Стандартный');
        }
        document.querySelectorAll('.btn-start-density').forEach(btn => {
            const isTarget = (btn.id === 'btnStartDensityCompact' && this.uiDensity === 'compact') ||
                             (btn.id === 'btnStartDensityStandard' && this.uiDensity === 'standard') ||
                             (btn.id === 'btnStartDensitySpacious' && this.uiDensity === 'spacious');
            if (isTarget) {
                btn.className = 'btn-start-density active p-2 rounded-lg bg-blue-600 text-white border border-blue-500 text-left transition-all';
                const f = btn.querySelector('.font-bold');
                if (f) f.className = 'font-bold text-white text-[11px] flex items-center gap-1';
            } else {
                btn.className = 'btn-start-density p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left transition-all';
                const f = btn.querySelector('.font-bold');
                if (f) f.className = 'font-bold text-blue-400 text-[11px] flex items-center gap-1';
            }
        });

        // 3. Выпадающее меню панели задач
        document.querySelectorAll('.btn-dropdown-density').forEach(btn => {
            const d = btn.getAttribute('data-density');
            const active = d === this.uiDensity;
            btn.className = active
                ? 'btn-dropdown-density px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-600 text-white transition-colors'
                : 'btn-dropdown-density px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 hover:text-white transition-colors';
        });

        // 4. Виджет рабочего стола
        const quickWidgetDensityLabel = document.getElementById('quickWidgetDensityLabel');
        if (quickWidgetDensityLabel) {
            quickWidgetDensityLabel.textContent = this.uiDensity === 'compact' ? 'Компактный вид: Вкл' : 'Компактный вид: Выкл';
        }

        // 5. Окно настроек
        const settingsDensityBadge = document.getElementById('settingsDensityBadge');
        if (settingsDensityBadge) {
            settingsDensityBadge.textContent = this.uiDensity === 'compact' ? 'Компактный ERP' : (this.uiDensity === 'spacious' ? 'Просторный' : 'Стандартный');
        }
        document.querySelectorAll('.btn-settings-density').forEach(btn => {
            const d = btn.getAttribute('data-density');
            const active = d === this.uiDensity;
            btn.className = active
                ? 'btn-settings-density p-2 rounded-lg bg-blue-600 text-white border border-blue-500 text-left transition-all'
                : 'btn-settings-density p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left transition-all';
            const f = btn.querySelector('.font-bold');
            if (f) {
                f.className = active ? 'font-bold text-white text-xs flex items-center gap-1' : 'font-bold text-blue-400 text-xs flex items-center gap-1';
            }
        });
    }

    _syncStartMenuCompactUi(isCompact) {
        const btnCompact = document.getElementById('btnStartMenuCompact');
        if (btnCompact) {
            btnCompact.title = isCompact ? "Обычный размер меню" : "Компактный вид меню";
            btnCompact.textContent = isCompact ? "⊞" : "⊟";
        }
        const btnToggleCompact = document.getElementById('btnStartToggleCompactMenu');
        if (btnToggleCompact) {
            btnToggleCompact.innerHTML = isCompact ? '<span>⊞</span><span>Обычный вид меню «Пуск»</span>' : '<span>⊟</span><span>Переключить компактный вид меню «Пуск»</span>';
        }
    }

    zoomIn() { this.applyZoom(this.zoomLevel + 0.1, true); }
    zoomOut() { this.applyZoom(this.zoomLevel - 0.1, true); }
    zoomReset() { this.applyZoom(1.0, true); }

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
            this.app._showToast("🖥️ Полноэкранный режим активирован");
        } else {
            if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
            this.app._showToast("🖥️ Обычный режим окна");
        }
        this.playSound('click');
    }

    // =========================================================================
    // 6. ЗВУКОВЫЕ ЭФФЕКТЫ (Web Audio API)
    // =========================================================================

    toggleSound(enabled) {
        const target = enabled === undefined ? !this.kernel.getState().audio_synth : Boolean(enabled);
        this.kernel.setDriver('audio_synth', target);
        if (target) this.playSound('success');
        this.app?._showToast?.(target ? '🔔 Звуковые эффекты включены' : '🔕 Звуковые эффекты выключены');
    }

    playSound(type = 'click') {
        if (!this.kernel.getState().audio_synth) return;
        const volume = Number.isFinite(this.soundVolume) ? Math.max(0, Math.min(1, this.soundVolume)) : 0.8;
        if (!volume) return;
        const patterns = {
            click: { wave: 'sine', notes: [800, 400], duration: 0.04, level: 0.08, ramp: true },
            success: { wave: 'triangle', notes: [523.25, 659.25, 783.99], duration: 0.25, level: 0.1, step: 0.06 },
            error: { wave: 'sawtooth', notes: [220, 160], duration: 0.2, level: 0.12, step: 0.08 },
            warning: { wave: 'triangle', notes: [440, 330], duration: 0.18, level: 0.08, step: 0.07 }
        };
        const pattern = Object.hasOwn(patterns, type) ? patterns[type] : patterns.click;
        try {
            if (!this.audioCtx || this.audioCtx.state === 'closed') {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                if (!AudioContextClass) return;
                this.audioCtx = new AudioContextClass();
            }
            const ctx = this.audioCtx;
            const play = () => {
                if (this.audioCtx !== ctx || !this.kernel.getState().audio_synth || ctx.state !== 'running') return;
                const now = ctx.currentTime;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = pattern.wave;
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.setValueAtTime(pattern.notes[0], now);
                if (pattern.ramp) osc.frequency.exponentialRampToValueAtTime(pattern.notes[1], now + pattern.duration);
                else pattern.notes.slice(1).forEach((note, i) => osc.frequency.setValueAtTime(note, now + (i + 1) * pattern.step));
                gain.gain.setValueAtTime(Math.max(0.0001, pattern.level * volume), now);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + pattern.duration);
                osc.onended = () => { osc.disconnect(); gain.disconnect(); };
                osc.start(now);
                osc.stop(now + pattern.duration);
            };
            if (ctx.state === 'running') play();
            else ctx.resume().then(play).catch(() => {});
        } catch (_) {
            // Web Audio может быть недоступен или заблокирован политикой autoplay.
        }
    }

    // =========================================================================
    // 7. ДЕМОНСТРАЦИОННАЯ ФАРМАЦЕВТИЧЕСКАЯ НАКЛАДНАЯ (Для Mac/Linux пользователей)
    // =========================================================================

    async generateDemoPharmaInvoice(count = 50) {
        if(this.app.studio){if(!await this.app.studio.dialogs.confirm("Создать учебный документ? Текущая накладная будет архивирована."))return;try{await this.app.studio.beforeEditorReplace({demo:true});}catch(e){this.app._showToast(e.message);return;}}
        const meds = [
            { name: "Амоксиклав таб 875мг+125мг №14", firm: "Lek d.d.", cntr: "Словения", nds: 10, price: 420.50, isZh: true },
            { name: "Нурофен Экспресс капс 200мг №16", firm: "Reckitt Benckiser", cntr: "Великобритания", nds: 20, price: 185.00, isZh: false },
            { name: "Ксарелто таб п/о 20мг №28", firm: "Bayer AG", cntr: "Германия", nds: 10, price: 3450.00, isZh: true },
            { name: "Мирамистин р-р 0.01% фл 150мл", firm: "Инфамед", cntr: "Россия", nds: 10, price: 380.20, isZh: false },
            { name: "Омепразол капс 20мг №30", firm: "Озон ООО", cntr: "Россия", nds: 10, price: 68.00, isZh: true },
            { name: "Супрастин таб 25мг №20", firm: "Egis Pharmaceuticals", cntr: "Венгрия", nds: 10, price: 172.40, isZh: true },
            { name: "Ингавирин капс 90мг №10", firm: "Валента Фарм", cntr: "Россия", nds: 20, price: 790.00, isZh: false },
            { name: "Бинт марлевый стер 7м х 14см", firm: "Ньюфарм", cntr: "Россия", nds: 0, price: 32.50, isZh: false },
            { name: "Шприц одноразовый 5мл 3-комп", firm: "SFM Medical", cntr: "Германия", nds: 0, price: 14.20, isZh: false },
            { name: "Дексаметазон амп 4мг/мл 1мл №25", firm: "KRKA", cntr: "Словения", nds: 10, price: 210.00, isZh: true }
        ];

        this.app.history.clear();
        this.app._updateUndoCounter?.();
        const records = [];
        const today = new Date().toISOString().slice(0, 10);

        for (let i = 1; i <= count; i++) {
            const med = meds[(i - 1) % meds.length];
            const qnt = ((i % 8) + 1) * 5;
            let price2 = med.price;
            const line = PharmaMath.calculateLine(qnt, price2, med.nds);
            let sumstr = line.sumstr;

            // Намеренные ошибки ФЛК для демонстрации возможностей анализатора
            if (i === 3) sumstr += 50.0; // Ошибка математики суммы
            let codepst = String(1000 + i);
            if (i === 7) codepst = "12"; // Ошибка неполного артикула (без ведущих нулей)
            let gtd = med.cntr === "Россия" ? "б/гтд" : `10702070/120524/${String(1000000 + i).slice(1)}`;
            if (i === 5 && med.cntr !== "Россия") gtd = "10702070/INVALID/99"; // Неверный формат ГТД

            const expDate = new Date();
            expDate.setMonth(expDate.getMonth() + 18 + (i % 12));
            const dateSrok = expDate.toISOString().slice(0, 10);

            records.push({
                CODEPST: codepst,
                NAME: med.name,
                SER: `Б-${String(202500 + i).slice(-4)}`,
                QNT: qnt,
                PRICE1: price2,
                PRICE2: price2,
                PRICE2N: line.price2n,
                SUMSTR: sumstr,
                SUMSNDS: line.sumsnds,
                NDS: med.nds,
                GDATE: dateSrok,
                CNTR: med.cntr,
                FIRM: med.firm,
                REGPRC: med.isZh ? Math.round(price2 * 0.95 * 100) / 100 : 0.0,
                NUMGTD: gtd,
                EAN13: `460000${String(1000000 + i).slice(1)}`,
                GTIN: `0460000${String(1000000 + i).slice(1)}`,
                PODRCD: "001",
                NDOC: "DEMO-026/26",
                DATEDOC: today
            });
        }

        this.app.records = records;
        this.app.activeFileName = `Демо_Фарм_Накладная_${count}стр.dbf`;
        this.app.mainGrid.updateData(this.app.records, this.app.schema, []);
        this.app._revalidateDocument();
        this.app.openApp('winEditor');
        this.playSound('success');
        this.app._showToast(`🎲 Сгенерирована демонстрационная накладная на ${count} медикаментов с ФЛК-метками!`);
    }

    // =========================================================================
    // 8. SPOTLIGHT & COMMAND PALETTE (⌘K / Ctrl+K)
    // =========================================================================

    openCommandPalette() {
        if (document.querySelector('dialog[open]') || document.getElementById('columnMapperOverlay')) return;
        this.app.contextMenu?.hide();
        const palette = document.getElementById('commandPaletteModal');
        const input = document.getElementById('paletteSearchInput');
        if (!palette || !input) return;
        palette.classList.remove('hidden');
        palette.classList.add('flex');
        input.value = '';
        input.focus();
        this._renderPaletteItems('');
        this.playSound('click');
    }

    closeCommandPalette() {
        const palette = document.getElementById('commandPaletteModal');
        if (!palette) return;
        palette.classList.add('hidden');
        palette.classList.remove('flex');
    }

    _initSpotlightPalette() {
        const palette = document.getElementById('commandPaletteModal');
        const input = document.getElementById('paletteSearchInput');
        const results = document.getElementById('paletteResultsList');
        if (!palette || !input || !results) return;

        // Горячие клавиши ⌘K / Ctrl+K и Escape управляются единственным слушателем app.js

        palette.addEventListener('click', (e) => {
            if (e.target === palette) this.closeCommandPalette();
        });

        input.addEventListener('input', (e) => {
            this._renderPaletteItems(e.target.value);
        });

        // Навигация стрелками
        input.addEventListener('keydown', (e) => {
            const items = results.querySelectorAll('.palette-item');
            if (!items.length) return;
            let activeIdx = Array.from(items).findIndex(it => it.classList.contains('active-item'));

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                activeIdx = (activeIdx + 1) % items.length;
                this._highlightPaletteItem(items, activeIdx);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                activeIdx = (activeIdx - 1 + items.length) % items.length;
                this._highlightPaletteItem(items, activeIdx);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (activeIdx !== -1 && items[activeIdx]) {
                    items[activeIdx].click();
                } else if (items[0]) {
                    items[0].click();
                }
            }
        });

        // Кнопка поиска в Taskbar
        document.getElementById('btnOpenSpotlight')?.addEventListener('click', () => this.openCommandPalette());
    }

    _highlightPaletteItem(items, idx) {
        items.forEach((it, i) => {
            if (i === idx) {
                it.classList.add('active-item', 'bg-blue-600/30', 'border-blue-500/80');
                it.scrollIntoView({ block: 'nearest' });
            } else {
                it.classList.remove('active-item', 'bg-blue-600/30', 'border-blue-500/80');
            }
        });
    }

    _getCommandPaletteActions() {
        const isMac = this.getEffectiveOs() === 'macos';
        const modKey = isMac ? '⌘' : 'Ctrl+';

        return [
            { id: 'studio_files', title: 'Файловый менеджер / Проводник', shortcut: 'Ctrl+E', icon: '📁', category: 'Приложения', action: () => this.app.openApp('winFiles') },
            { id: 'pharmascan', title: 'Сканкод / PharmaScan', shortcut: '', icon: '📷', category: 'Приложения', action: () => this.app.openApp('winScanner') },
            { id: 'm5_stack', title: 'Инструменты Сети', shortcut: '', icon: '📁', category: 'Приложения', action: () => this.app.openApp('m5AppStack') },
            {
                id: 'open_file',
                title: 'Открыть накладную (DBF / Excel / XML / JSON / Access)',
                shortcut: `${modKey}O`,
                icon: '📁',
                category: 'Файлы',
                action: () => this.openNativeFileDialog()
            },
            {
                id: 'save_dbf',
                title: 'Сохранить накладную в DBF (DOS CP866 / Win-1251)',
                shortcut: `${modKey}S`,
                icon: '💾',
                category: 'Файлы',
                action: () => this.app.downloadDbf()
            },
            {
                id: 'export_torg12',
                title: 'Экспорт в Excel: Унифицированная форма ТОРГ-12',
                shortcut: '',
                icon: '📄',
                category: 'Экспорт',
                action: () => document.getElementById('btnExportTorg12')?.click()
            },
            {
                id: 'export_upd',
                title: 'Экспорт в XML: Титул продавца УПД 970@ (ФНС КНД 1115131)',
                shortcut: '',
                icon: '📑',
                category: 'Экспорт',
                action: () => document.getElementById('btnExportUpd')?.click()
            },
            {
                id: 'demo_data',
                title: '🎲 Загрузить демо-накладную (50 медикаментов с ФЛК-ошибками)',
                shortcut: '',
                icon: '🎲',
                category: 'Тестирование',
                action: () => this.generateDemoPharmaInvoice(50)
            },
            {
                id: 'auto_repair',
                title: 'Запустить авторемонт ФЛК и коммерческих правил',
                shortcut: 'F5',
                icon: '🛡️',
                category: 'ФЛК',
                action: () => this.app.runAutoRepair()
            },
            {
                id: 'copy_tsv',
                title: 'Скопировать накладную в буфер как TSV (для Excel / Calc / Numbers)',
                shortcut: `${modKey}C`,
                icon: '📋',
                category: 'Буфер',
                action: () => this.copyCurrentGridAsTsv()
            },
            {
                id: 'open_editor',
                title: 'Открыть: Редактор накладной (Tabulator Studio)',
                shortcut: '',
                icon: '📄',
                category: 'Окна',
                action: () => this.app.openApp('winEditor')
            },
            {
                id: 'open_reconcile',
                title: 'Открыть: Каскадная сверка Заказ ↔ Накладная (otkaz.dbf)',
                shortcut: '',
                icon: '⚖️',
                category: 'Окна',
                action: () => this.app.openApp('winReconcile')
            },
            {
                id: 'open_schema',
                title: 'Открыть: Конструктор структуры и схемы DBF/Access',
                shortcut: '',
                icon: '📐',
                category: 'Окна',
                action: () => this.app.openApp('winSchema')
            },
            {
                id: 'open_erp',
                title: 'Открыть: Mini-ERP Справочник номенклатуры (SQLite WASM)',
                shortcut: '',
                icon: '🗄️',
                category: 'Окна',
                action: () => this.app.openApp('winDb')
            },
            {
                id: 'open_kb',
                title: 'Открыть: База Знаний ФЛК и стандарты фармсетей',
                shortcut: '',
                icon: '📚',
                category: 'Окна',
                action: () => this.app.openApp('winKb')
            },
            {
                id: 'open_guide',
                title: '📖 Интерактивный Гид и Обучение (Пошаговый Tutorial RU/EN)',
                shortcut: 'F1',
                icon: '📖',
                category: 'Справка',
                action: () => this.app.openApp('winGuide')
            },
            {
                id: 'open_inspector',
                title: 'Открыть: Инспектор правок (Live Diff Studio)',
                shortcut: '',
                icon: '🛠️',
                category: 'Окна',
                action: () => this.app.openApp('winInspector')
            },
            {
                id: 'open_settings',
                title: 'Открыть: Центр настроек PharmaGate EDI',
                shortcut: '',
                icon: '⚙️',
                category: 'Окна',
                action: () => this.app.openApp('winSettings')
            },
            {
                id: 'os_macos',
                title: 'Оформление ОС: переключить на macOS (Apple Cupertino)',
                shortcut: '',
                icon: '🍎',
                category: 'Стиль ОС',
                action: () => this.setOsPersona('macos')
            },
            {
                id: 'os_win',
                title: 'Оформление ОС: переключить на Windows 11 (Fluent)',
                shortcut: '',
                icon: '🪟',
                category: 'Стиль ОС',
                action: () => this.setOsPersona('windows')
            },
            {
                id: 'os_linux',
                title: 'Оформление ОС: переключить на Linux (GNOME / KDE)',
                shortcut: '',
                icon: '🐧',
                category: 'Стиль ОС',
                action: () => this.setOsPersona('linux')
            },
            {
                id: 'toggle_fullscreen',
                title: 'Полноэкранный режим (Fullscreen)',
                shortcut: 'F11',
                icon: '🖥️',
                category: 'Вид',
                action: () => this.toggleFullscreen()
            },
            {
                id: 'line_crlf',
                title: 'Перевод строк: Windows CRLF (\\r\\n)',
                shortcut: '',
                icon: '📄',
                category: 'Кодировки',
                action: () => this.setLineEnding('crlf')
            },
            {
                id: 'line_lf',
                title: 'Перевод строк: Linux / macOS LF (\\n)',
                shortcut: '',
                icon: '📄',
                category: 'Кодировки',
                action: () => this.setLineEnding('lf')
            },
            {
                id: 'enc_cp866',
                title: 'Кодировка DBF: DOS CP866 (0x26)',
                shortcut: '',
                icon: '🔤',
                category: 'Кодировки',
                action: () => this.setEncoding('cp866')
            },
            {
                id: 'enc_cp1251',
                title: 'Кодировка DBF: Windows CP1251 (0x25)',
                shortcut: '',
                icon: '🔤',
                category: 'Кодировки',
                action: () => this.setEncoding('windows-1251')
            },
            {
                id: 'undo',
                title: 'Отменить последнее действие (Undo)',
                shortcut: `${modKey}Z`,
                icon: '⏪',
                category: 'Правка',
                action: () => this.app.undo()
            },
            {
                id: 'redo',
                title: 'Повторить отмененное действие (Redo)',
                shortcut: isMac ? '⌘⇧Z' : 'Ctrl+Y',
                icon: '⏩',
                category: 'Правка',
                action: () => this.app.redo()
            },
            {
                id: 'custom_wallpaper',
                title: 'Персонализация: Сменить тему и обои рабочего стола',
                shortcut: '',
                icon: '🎨',
                category: 'Рабочий стол',
                action: () => this.app.openSettingsTab('tabPersonalization')
            },
            {
                id: 'arrange_grid',
                title: 'Выровнять значки рабочего стола по сетке',
                shortcut: '',
                icon: '📐',
                category: 'Рабочий стол',
                action: () => this.arrangeIconsGrid()
            },
            {
                id: 'toggle_desktop_icons',
                title: 'Показать / скрыть значки на рабочем столе',
                shortcut: '',
                icon: '📱',
                category: 'Рабочий стол',
                action: () => {
                    const isHidden = document.body.classList.contains('desktop-icons-hidden');
                    this.toggleDesktopIcons(isHidden);
                }
            },
            {
                id: 'backup_export',
                title: 'Экспорт полной резервной копии сессии (JSON)',
                shortcut: '',
                icon: '💾',
                category: 'Хранилище',
                action: () => this.exportFullSessionBackup()
            },
            {
                id: 'cache_clear',
                title: 'Очистить кэш приложения и сбросить сессию',
                shortcut: '',
                icon: '🧹',
                category: 'Система',
                action: () => this.clearAppCache()
            }
        ];
    }

    _renderPaletteItems(filterText = '') {
        const results = document.getElementById('paletteResultsList');
        if (!results) return;

        const q = filterText.trim().toLowerCase();
        const actions = this._getCommandPaletteActions();
        const keywords = {
            pharmascan:'сканер приемка маркировка штрихкод камера qr агент стикер номер визит',
            studio_files:'папка документы архив история файлы', open_file:'загрузка импорт открыть прайс эксель аксес',
            open_editor:'накладная таблица редактор изменить строки приход товар',
            open_reconcile:'заказ сверить сравнить поставка расхождения недостача отказы',
            open_settings:'параметры настройки оболочка тема обои шрифт масштаб экран ресурсы',
            save_dbf:'выгрузка экспорт сохранить дбф',auto_repair:'исправить ошибки починить ремонт флк',
            open_guide:'подсказки обучение инструкция помощь',open_erp:'склад база остатки'
        };
        const normalize = value => value.toLowerCase().replaceAll('ё','е');
        const words = normalize(q).split(/\s+/);
        const filtered = actions.filter(a => {
            if(document.body.dataset.pgComplexity==='clean'&&['open_schema','open_erp','open_inspector'].includes(a.id))return false;
            if(document.body.dataset.uiShell!=='modern-os'&&['custom_wallpaper','arrange_grid','toggle_desktop_icons'].includes(a.id))return false;
            const text = normalize([a.title,a.category,a.shortcut,keywords[a.id]].join(' '));
            return words.every(w=>text.includes(w)||w.length>4&&text.includes(w.replace(/(ить|ать|ки|ку|ую|ой|[аеиуяы])$/,'')));
        });

        if (!filtered.length) {
            const reset = document.createElement('button');
            reset.type = 'button';
            reset.textContent = 'Показать все команды';
            reset.onclick = () => this.openCommandPalette();
            results.replaceChildren('⌕  Команд не найдено. Попробуйте «сверка» или «сканер». ',reset);
            return;
        }

        results.innerHTML = filtered.map((item, idx) => `
            <div data-idx="${idx}" class="palette-item flex items-center justify-between p-2.5 rounded-xl border border-transparent hover:border-slate-700 hover:bg-slate-800/60 cursor-pointer transition-colors ${idx === 0 ? 'active-item bg-blue-600/20 border-blue-500/50' : ''}">
                <div class="flex items-center gap-3">
                    <span class="text-lg w-6 text-center">${item.icon}</span>
                    <div>
                        <div class="text-xs font-semibold text-white">${item.title}</div>
                        <div class="text-[10px] text-slate-400">${item.category}</div>
                    </div>
                </div>
                ${item.shortcut ? `<span class="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[10px] text-blue-400 font-mono">${item.shortcut}</span>` : ''}
            </div>
        `).join('');

        results.querySelectorAll('.palette-item').forEach((el, idx) => {
            el.addEventListener('click', () => {
                document.getElementById('commandPaletteModal')?.classList.add('hidden');
                filtered[idx].action();
            });
        });
    }

    // =========================================================================
    // 9. СИСТЕМНЫЕ ИНДИКАТОРЫ В ПАНЕЛИ ЗАДАЧ (HUD)
    // =========================================================================

    _renderSystemIndicators() {
        const osBadge = document.getElementById('hudOsBadge');
        if (osBadge) {
            const os = this.getEffectiveOs();
            const icon = os === 'macos' ? '🍎 Mac' : (os === 'linux' ? '🐧 Linux' : '🪟 Win');
            osBadge.innerHTML = `<span class="cursor-pointer" title="Нажмите для смены стиля ОС">${icon}</span>`;
        }
        const trayOsBadge = document.getElementById('trayHudOsBadge');
        if (trayOsBadge) {
            const os = this.getEffectiveOs();
            trayOsBadge.innerText = os === 'macos' ? '🍎 macOS' : (os === 'linux' ? '🐧 Linux' : '🪟 Win');
        }

        const leBadge = document.getElementById('hudLineEndingBadge');
        if (leBadge) {
            leBadge.innerText = this.activeLineEnding.toUpperCase();
            leBadge.title = `Окончания строк: ${this.activeLineEnding.toUpperCase()} (${this.activeLineEnding === 'crlf' ? 'Windows \\r\\n' : 'Linux/Mac \\n'}). Нажмите для переключения.`;
        }
        const trayLeBadge = document.getElementById('trayHudLineEndingBadge');
        if (trayLeBadge) trayLeBadge.innerText = this.activeLineEnding.toUpperCase();

        const encBadge = document.getElementById('hudEncBadge');
        if (encBadge) {
            encBadge.innerText = this.activeEncoding.includes('866') ? 'CP866' : (this.activeEncoding.includes('1251') ? 'CP1251' : 'UTF-8');
            encBadge.title = `Кодировка DBF: ${encBadge.innerText}. Нажмите для переключения.`;
        }
        const trayEnc = document.getElementById('traySummaryEnc');
        if (trayEnc) trayEnc.innerText = this.activeEncoding.includes('866') ? 'CP866' : 'CP1251';
        const trayHudEnc = document.getElementById('trayHudEncBadge');
        if (trayHudEnc) trayHudEnc.innerText = this.activeEncoding.includes('866') ? 'CP866' : 'CP1251';
        const trayNet = document.getElementById('traySummaryNet');
        if (trayNet) {
            const names = { neofarm: 'НЕО-ФАРМ', rigla: 'Ригла', katren: 'Катрен', pharm366: '36.6', april: 'Апрель', stolichki: 'Столички', doctor_stoletov: 'Доктор Столетов / Самсон-Фарма', universal_1251: 'Win-1251' };
            trayNet.innerText = names[this.app?.activeProfileKey] || String(this.app?.activeProfileKey || 'НЕО-ФАРМ').toUpperCase();
        }
    }

    // =========================================================================
    // 10. КАСТОМИЗАЦИЯ РАБОЧЕГО СТОЛА, ОБОИ, ЗНАЧКИ И СЕТКА
    // =========================================================================

    _initDesktopCustomization() {
        if (this.customWallpaper) {
            this.setCustomWallpaper(this.customWallpaper, false);
        } else {
            const storedWp = localStorage.getItem('pharmagate_wallpaper') || 'deep-space';
            this.setWallpaper(storedWp, false);
        }

        const storedSize = localStorage.getItem('pharmagate_icon_size') || 'md';
        this.setIconSize(storedSize, false);

        const storedIconScale = parseFloat(localStorage.getItem('pharmagate_icon_scale') || '1');
        this.setIconScale(storedIconScale, false);

        const sliderIconScale = document.getElementById('sliderIconScale');
        if (sliderIconScale) {
            sliderIconScale.value = String(Math.round(storedIconScale * 100));
            sliderIconScale.addEventListener('input', (e) => {
                this.setIconScale(parseInt(e.target.value, 10) / 100, false);
            });
            sliderIconScale.addEventListener('change', (e) => {
                this.setIconScale(parseInt(e.target.value, 10) / 100, true);
            });
        }

        const storedVis = localStorage.getItem('pharmagate_icons_visible') !== 'false';
        this.toggleDesktopIcons(storedVis, false);

        const storedBlur = localStorage.getItem('pharmagate_blur_mode') || 'strong';
        this.setWindowBlur(storedBlur, false);

        // Привязка кликов по карточкам обоев в Настройках
        document.querySelectorAll('.wp-card').forEach(card => {
            card.addEventListener('click', () => {
                const wp = card.getAttribute('data-wp');
                if (wp) {
                    this.customWallpaper = '';
                    localStorage.removeItem('pharmagate_custom_wallpaper');
                    document.body.style.backgroundImage = '';
                    this.setWallpaper(wp, true);
                }
            });
        });

        // Привязка кастомных обоев (URL)
        const btnApplyWp = document.getElementById('btnApplyWallpaperUrl');
        const inputWpUrl = document.getElementById('inputCustomWallpaperUrl');
        if (btnApplyWp && inputWpUrl) {
            if (this.customWallpaper && !this.customWallpaper.startsWith('data:')) {
                inputWpUrl.value = this.customWallpaper;
            }
            btnApplyWp.addEventListener('click', () => {
                const url = inputWpUrl.value.trim();
                if (url) {
                    this.setCustomWallpaper(url, true);
                }
            });
        }

        // Привязка кастомных обоев (Загрузка файла)
        const inputFile = document.getElementById('inputCustomWallpaperFile');
        if (inputFile) {
            inputFile.addEventListener('change', (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (evt) => {
                    const dataUrl = evt.target?.result;
                    if (dataUrl) {
                        this.setCustomWallpaper(String(dataUrl), true);
                    }
                };
                reader.readAsDataURL(file);
            });
        }

        // Привязка кнопок размера значков
        document.getElementById('btnIconSizeSm')?.addEventListener('click', () => this.setIconSize('sm', true));
        document.getElementById('btnIconSizeMd')?.addEventListener('click', () => this.setIconSize('md', true));
        document.getElementById('btnIconSizeLg')?.addEventListener('click', () => this.setIconSize('lg', true));

        // Привязка чекбокса отображения значков
        document.getElementById('chkShowDesktopIcons')?.addEventListener('change', (e) => {
            this.toggleDesktopIcons(e.target.checked, true);
        });

        // Кнопка упорядочивания по сетке и сброса
        document.getElementById('btnArrangeGrid')?.addEventListener('click', () => this.arrangeIconsGrid());
        document.getElementById('btnResetIconPos')?.addEventListener('click', () => this.resetIconsPosition());

        // Привязка кнопок прозрачности окон (Акриловый блюр)
        document.querySelectorAll('.btn-blur-mode').forEach(btn => {
            btn.addEventListener('click', () => {
                const blur = btn.getAttribute('data-blur');
                if (blur) this.setWindowBlur(blur, true);
            });
        });

        // Фильтры обоев (Размытие и Затемнение)
        this.setWallpaperFilters(undefined, undefined, false);
        const sliderBlur = document.getElementById('sliderWpBlur');
        const sliderDim = document.getElementById('sliderWpDim');
        if (sliderBlur) {
            sliderBlur.addEventListener('input', (e) => {
                this.setWallpaperFilters(e.target.value, undefined, false);
            });
            sliderBlur.addEventListener('change', (e) => {
                this.setWallpaperFilters(e.target.value, undefined, true);
            });
        }
        if (sliderDim) {
            sliderDim.addEventListener('input', (e) => {
                this.setWallpaperFilters(undefined, e.target.value, false);
            });
            sliderDim.addEventListener('change', (e) => {
                this.setWallpaperFilters(undefined, e.target.value, true);
            });
        }
        document.getElementById('btnResetWallpaperFilters')?.addEventListener('click', () => {
            this.setWallpaperFilters(0, 100, true);
        });

        // Сортировка значков
        document.getElementById('btnSortIconsName')?.addEventListener('click', () => this.sortIcons('name'));
        document.getElementById('btnSortIconsType')?.addEventListener('click', () => this.sortIcons('type'));
        document.getElementById('btnSortIconsUsage')?.addEventListener('click', () => this.sortIcons('usage'));

        const quickWidget = document.getElementById('desktopQuickWidget');
        const btnQuickToggle = document.getElementById('btnToggleQuickControlCenter');
        if (quickWidget && btnQuickToggle) {
            btnQuickToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                document.getElementById('systemTrayFlyout')?.classList.add('hidden');
                quickWidget.classList.toggle('hidden');
                this.playSound('click');
            });
            document.addEventListener('click', (e) => {
                if (!quickWidget.classList.contains('hidden') &&
                    !quickWidget.contains(e.target) &&
                    !btnQuickToggle.contains(e.target)) {
                    quickWidget.classList.add('hidden');
                }
            });
        }

        const trayFlyout = document.getElementById('systemTrayFlyout');
        const btnTrayToggle = document.getElementById('btnSystemTrayToggle');
        if (trayFlyout && btnTrayToggle) {
            btnTrayToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                quickWidget?.classList.add('hidden');
                trayFlyout.classList.toggle('hidden');
                this.playSound('click');
            });
            document.addEventListener('click', (e) => {
                if (!trayFlyout.classList.contains('hidden') &&
                    !trayFlyout.contains(e.target) &&
                    !btnTrayToggle.contains(e.target)) {
                    trayFlyout.classList.add('hidden');
                }
            });
        }

        document.getElementById('trayHudOsBadge')?.addEventListener('click', () => document.getElementById('hudOsBadge')?.click());
        document.getElementById('trayHudLineEndingBadge')?.addEventListener('click', () => document.getElementById('hudLineEndingBadge')?.click());
        document.getElementById('trayHudEncBadge')?.addEventListener('click', () => document.getElementById('hudEncBadge')?.click());
        document.getElementById('trayBtnLite')?.addEventListener('click', () => document.getElementById('btnTaskbarLiteMode')?.click());
        document.getElementById('trayBtnFullscreen')?.addEventListener('click', () => document.getElementById('btnToggleFullscreen')?.click());
        document.getElementById('trayBtnSound')?.addEventListener('click', () => document.getElementById('btnToggleSound')?.click());
        document.getElementById('trayBtnGuide')?.addEventListener('click', () => document.getElementById('btnTaskbarGuide')?.click());
    }

    setWallpaperFilters(blur, dim, showToast = false) {
        this.wallpaperBlur = blur !== undefined ? parseInt(blur, 10) : parseInt(localStorage.getItem('pharmagate_wp_blur') || '0', 10);
        this.wallpaperDim = dim !== undefined ? parseInt(dim, 10) : parseInt(localStorage.getItem('pharmagate_wp_dim') || '100', 10);

        const wpCanvas = document.getElementById('desktopWallpaperCanvas');
        if (wpCanvas) {
            if (this.wallpaperBlur === 0 && this.wallpaperDim === 100) {
                wpCanvas.style.backdropFilter = 'none';
                wpCanvas.style.webkitBackdropFilter = 'none';
            } else {
                wpCanvas.style.backdropFilter = '';
                wpCanvas.style.webkitBackdropFilter = '';
            }
        }

        document.documentElement.style.setProperty('--wp-blur', `${this.wallpaperBlur}px`);
        document.documentElement.style.setProperty('--wp-dim', `${this.wallpaperDim}%`);

        localStorage.setItem('pharmagate_wp_blur', String(this.wallpaperBlur));
        localStorage.setItem('pharmagate_wp_dim', String(this.wallpaperDim));

        const blurLabel = document.getElementById('wpBlurVal');
        const dimLabel = document.getElementById('wpDimVal');
        const sliderBlur = document.getElementById('sliderWpBlur');
        const sliderDim = document.getElementById('sliderWpDim');
        if (blurLabel) blurLabel.innerText = `${this.wallpaperBlur}px`;
        if (dimLabel) dimLabel.innerText = `${this.wallpaperDim}%`;
        if (sliderBlur) sliderBlur.value = String(this.wallpaperBlur);
        if (sliderDim) sliderDim.value = String(this.wallpaperDim);

        if (showToast) {
            this.playSound('click');
            this.app._showToast(`✨ Эффекты обоев: Размытие ${this.wallpaperBlur}px, Яркость ${this.wallpaperDim}%`);
        }
    }

    setCustomWallpaper(urlOrData, showToast = true) {
        queueMicrotask(()=>this.app.studio?.syncWorkspace?.());
        if (!urlOrData) return;
        this.customWallpaper = urlOrData;
        localStorage.setItem('pharmagate_custom_wallpaper', urlOrData);

        const validWps = ['deep-space', 'emerald', 'slate', 'aurora', 'amethyst', 'obsidian', 'light-minimal', 'cyber-grid', 'nebula', 'win11-bloom', 'win-xp', 'win7-aero', 'macos-sonoma', 'macos-monterey', 'ubuntu-noble', 'matrix-rain'];
        validWps.forEach(w => document.body.classList.remove(`wp-${w}`));

        document.body.style.backgroundImage = `url("${urlOrData}")`;
        document.body.style.backgroundSize = 'cover';
        document.body.style.backgroundPosition = 'center';
        document.body.style.backgroundRepeat = 'no-repeat';

        // Снятие подсветки с пресетов
        document.querySelectorAll('.wp-card').forEach(c => {
            c.classList.remove('border-blue-500', 'ring-2', 'ring-blue-500/50');
            c.classList.add('border-slate-800');
            const badge = c.querySelector('.wp-badge');
            if (badge) badge.classList.add('hidden');
        });

        if (showToast) {
            this.playSound('success');
            this.app._showToast('🖼️ Собственные обои рабочего стола успешно установлены!');
        }
    }

    setWallpaper(wpId, showToast = true) {
        const validWps = ['deep-space', 'emerald', 'slate', 'aurora', 'amethyst', 'obsidian', 'light-minimal', 'cyber-grid', 'nebula', 'win11-bloom', 'win-xp', 'win7-aero', 'macos-sonoma', 'macos-monterey', 'ubuntu-noble', 'matrix-rain'];
        if (!validWps.includes(wpId)) wpId = 'deep-space';

        this.customWallpaper = '';
        localStorage.removeItem('pharmagate_custom_wallpaper');
        document.body.style.backgroundImage = '';

        validWps.forEach(w => document.body.classList.remove(`wp-${w}`));
        document.body.classList.add(`wp-${wpId}`);
        localStorage.setItem('pharmagate_wallpaper', wpId);
        this.app.studio?.syncWorkspace?.();

        // Обновление бейджей и рамок карточек обоев
        document.querySelectorAll('.wp-card').forEach(card => {
            const match = card.getAttribute('data-wp') === wpId;
            card.classList.toggle('border-blue-500', match);
            card.classList.toggle('ring-2', match);
            card.classList.toggle('ring-blue-500/50', match);
            card.classList.toggle('border-slate-800', !match);
            const badge = card.querySelector('.wp-badge');
            if (badge) badge.classList.toggle('hidden', !match);
        });

        if (showToast) {
            this.playSound('click');
            const names = {
                'deep-space': 'Глубокий Космос',
                'emerald': 'Изумрудный Фарм',
                'slate': 'Кибер-Агат',
                'aurora': 'Северное Сияние',
                'amethyst': 'Аметистовая Ночь',
                'obsidian': 'Чистый Обсидиан',
                'light-minimal': 'Светлый Минимал',
                'cyber-grid': 'Кибер-Сетка',
                'nebula': 'Туманность',
                'win11-bloom': 'Windows 11 Bloom',
                'win-xp': 'Windows XP Bliss',
                'win7-aero': 'Windows 7 Aero',
                'macos-sonoma': 'macOS Sonoma Horizon',
                'macos-monterey': 'macOS Monterey Wave',
                'ubuntu-noble': 'Ubuntu 24.04 Noble',
                'matrix-rain': 'Matrix Rain Terminal'
            };
            this.app._showToast(`🎨 Обои рабочего стола: ${names[wpId] || wpId}`);
        }
    }

    setIconSize(size, showToast = true) {
        const valid = ['sm', 'md', 'lg'];
        if (!valid.includes(size)) size = 'md';

        valid.forEach(s => document.body.classList.remove(`desktop-icons-${s}`));
        document.body.classList.add(`desktop-icons-${size}`);
        localStorage.setItem('pharmagate_icon_size', size);

        const btnSm = document.getElementById('btnIconSizeSm');
        const btnMd = document.getElementById('btnIconSizeMd');
        const btnLg = document.getElementById('btnIconSizeLg');
        const activeCls = 'flex-1 py-1 text-center rounded bg-blue-600 text-white font-semibold transition-colors';
        const normCls = 'flex-1 py-1 text-center rounded text-slate-300 hover:text-white transition-colors';

        if (btnSm) btnSm.className = size === 'sm' ? activeCls : normCls;
        if (btnMd) btnMd.className = size === 'md' ? activeCls : normCls;
        if (btnLg) btnLg.className = size === 'lg' ? activeCls : normCls;
        this.arrangeIconsGrid(false);
        this.app.webos5?.syncControls();

        if (showToast) {
            this.playSound('click');
            const map = { sm: 'Маленькие', md: 'Средние', lg: 'Крупные' };
            this.app._showToast(`📱 Размер значков: ${map[size]}`);
        }
    }

    toggleDesktopIcons(visible, showToast = true) {
        const isVis = visible !== undefined ? Boolean(visible) : document.body.classList.contains('desktop-icons-hidden');
        if (isVis) {
            document.body.classList.remove('desktop-icons-hidden');
            localStorage.setItem('pharmagate_icons_visible', 'true');
        } else {
            document.body.classList.add('desktop-icons-hidden');
            localStorage.setItem('pharmagate_icons_visible', 'false');
        }

        const chk = document.getElementById('chkShowDesktopIcons');
        if (chk) chk.checked = isVis;

        if (showToast) {
            this.playSound('click');
            this.app._showToast(isVis ? '👁️ Значки рабочего стола включены' : '🙈 Значки рабочего стола скрыты');
        }
    }

    setWindowBlur(mode, showToast = true) {
        document.body.classList.remove('win-blur-strong', 'win-blur-none');
        if (mode === 'strong') document.body.classList.add('win-blur-strong');
        else if (mode === 'none') document.body.classList.add('win-blur-none');
        localStorage.setItem('pharmagate_blur_mode', mode);

        document.querySelectorAll('.btn-blur-mode').forEach(btn => {
            const match = btn.getAttribute('data-blur') === mode;
            if (match) {
                btn.className = 'btn-blur-mode py-1.5 px-2 rounded-lg bg-blue-600 text-white font-semibold border border-blue-500 text-center text-xs';
            } else {
                btn.className = 'btn-blur-mode py-1.5 px-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white border border-slate-700 text-center text-xs';
            }
        });

        if (showToast) {
            this.playSound('click');
            const map = { strong: 'Высокая (36px)', standard: 'Стандарт (28px)', none: 'Без размытия (Solid)' };
            this.app._showToast(`🪟 Прозрачность окон: ${map[mode] || mode}`);
        }
    }

    setIconScale(scale, showToast = true) {
        const clamped = Math.max(0.75, Math.min(1.5, Number(scale) || 1));
        document.documentElement.style.setProperty('--icon-scale', String(clamped));
        localStorage.setItem('pharmagate_icon_scale', String(clamped));

        const pct = Math.round(clamped * 100);
        const label = document.getElementById('iconScaleValLabel');
        if (label) label.innerText = `${pct}%`;
        const slider = document.getElementById('sliderIconScale');
        if (slider) slider.value = String(pct);

        this.arrangeIconsGrid(false);
        if (showToast) {
            this.playSound('click');
            this.app?._showToast?.(`🔍 Масштаб ярлыков: ${pct}%`);
        }
    }

    arrangeIconsGrid(showToast = true) {
        const desktop = document.getElementById('desktopArea');
        const icons = document.querySelectorAll('.desktop-icon');
        if (!desktop || !icons.length) return;

        const rootStyle = getComputedStyle(document.documentElement);
        const bodyStyle = getComputedStyle(document.body);
        const scale = parseFloat(rootStyle.getPropertyValue('--icon-scale')) || 1;
        const baseW = parseFloat(bodyStyle.getPropertyValue('--icon-cell-w')) || 106;
        const baseH = parseFloat(bodyStyle.getPropertyValue('--icon-cell-h')) || 102;
        const cellW = Math.round(baseW * scale) + 8;
        const cellH = Math.round(baseH * scale) + 6;
        const startX = 18;
        const startY = 16;
        const maxRows = Math.max(1, Math.floor(Math.max(cellH, desktop.clientHeight - 28) / cellH));
        const savedPositions = {};

        icons.forEach((icon, index) => {
            const col = Math.floor(index / maxRows);
            const row = index % maxRows;
            const x = startX + col * cellW;
            const y = startY + row * cellH;

            if (showToast) icon.style.transition = 'left 0.25s cubic-bezier(0.16, 1, 0.3, 1), top 0.25s cubic-bezier(0.16, 1, 0.3, 1)';
            icon.style.left = `${x}px`;
            icon.style.top = `${y}px`;

            const appTarget = icon.getAttribute('data-app');
            if (appTarget) savedPositions[appTarget] = { x, y };

            if (showToast) setTimeout(() => { icon.style.transition = ''; }, 280);
        });

        localStorage.setItem('pharmagate_icons_pos_v2', JSON.stringify(savedPositions));
        if (showToast) {
            this.playSound('click');
            this.app?._showToast?.('📐 Значки выровнены по адаптивной сетке!');
        }
    }

    resetIconsPosition() {
        localStorage.removeItem('pharmagate_icons_pos_v2');
        localStorage.removeItem('pharmagate_icons_custom');
        this.arrangeIconsGrid(true);
    }

    // =========================================================================
    // 11. КОНТЕКСТНОЕ МЕНЮ РАБОЧЕГО СТОЛА (DESKTOP CONTEXT MENU)
    // =========================================================================

    _initDesktopContextMenu() {
        const ctxMenu = document.getElementById('desktopContextMenu');
        const desktopArea = document.getElementById('desktopArea');
        if (!ctxMenu || !desktopArea) return;

        const hideMenu = () => {
            ctxMenu.classList.add('hidden');
        };

        // Слушатель клика правой кнопкой мыши по рабочему столу
        desktopArea.addEventListener('contextmenu', (e) => {
            // Если клик внутри открытого окна или таскбара - не перехватывать
            if (e.target.closest('.os-window') || e.target.closest('#taskbar') || e.target.closest('#startMenu')) {
                return;
            }

            e.preventDefault();
            this.playSound('click');

            const menuWidth = 230;
            const menuHeight = 310;
            const maxLeft = window.innerWidth - menuWidth - 10;
            const maxTop = window.innerHeight - menuHeight - 50;

            const left = Math.max(10, Math.min(maxLeft, e.clientX));
            const top = Math.max(10, Math.min(maxTop, e.clientY));

            ctxMenu.style.left = `${left}px`;
            ctxMenu.style.top = `${top}px`;
            ctxMenu.classList.remove('hidden');
        });

        // Закрытие при клике мимо меню
        document.addEventListener('click', (e) => {
            if (!ctxMenu.contains(e.target)) hideMenu();
        });

        // Привязка обработчиков пунктов меню
        document.getElementById('ctxRefreshDesktop')?.addEventListener('click', () => {
            hideMenu();
            this.playSound('click');
            this.app._showToast('🔄 Рабочий стол обновлен');
        });

        document.getElementById('ctxArrangeGrid')?.addEventListener('click', () => {
            hideMenu();
            this.arrangeIconsGrid();
        });

        document.getElementById('ctxToggleIcons')?.addEventListener('click', () => {
            hideMenu();
            const isHidden = document.body.classList.contains('desktop-icons-hidden');
            this.toggleDesktopIcons(isHidden);
        });

        document.getElementById('ctxDemoInvoice')?.addEventListener('click', () => {
            hideMenu();
            this.generateDemoPharmaInvoice(50);
        });

        document.getElementById('ctxNewInvoice')?.addEventListener('click', () => {
            hideMenu();
            this.app.openApp('winWizard');
        });

        document.getElementById('ctxAutoRepair')?.addEventListener('click', () => {
            hideMenu();
            this.app._autoRepairAllErrors?.();
        });

        document.getElementById('ctxScaleMenu')?.addEventListener('click', () => {
            hideMenu();
            this.app.openSettingsTab('tabPersonalization');
            this.playSound('click');
        });

        document.getElementById('ctxLiteMode')?.addEventListener('click', () => {
            hideMenu();
            this.setLiteMode(!this.liteModeEnabled, true);
        });

        document.getElementById('ctxPersonalization')?.addEventListener('click', () => {
            hideMenu();
            this.app.openSettingsTab('tabPersonalization');
        });

        document.getElementById('ctxOpenSettings')?.addEventListener('click', () => {
            hideMenu();
            this.app.openApp('winSettings');
        });

        document.getElementById('ctxFullscreen')?.addEventListener('click', () => {
            hideMenu();
            this.toggleFullscreen();
        });
    }

    // =========================================================================
    // 12. ЭКСПОРТ РЕЗЕРВНОЙ КОПИИ И СБРОС КЭША
    // =========================================================================

    exportFullSessionBackup() {
        const backup = {
            app_id: 'pharmagate_webos_2026',
            version: '2026.4 LTS Pro',
            exported_at: new Date().toISOString(),
            platform: {
                detectedOs: this.detectedOs,
                osPersona: this.configuredOs,
                lineEnding: this.activeLineEnding,
                encoding: this.activeEncoding,
                wallpaper: localStorage.getItem('pharmagate_wallpaper') || 'deep-space',
                iconSize: localStorage.getItem('pharmagate_icon_size') || 'md',
                blurMode: localStorage.getItem('pharmagate_blur_mode') || 'strong'
            },
            dataset: {
                fileName: this.app.activeFileName,
                metaHeader: this.app.metaHeader,
                recordsCount: this.app.records?.length || 0,
                records: this.app.records,
                schema: this.app.schema
            },
            desktopIconsPositions: JSON.parse(localStorage.getItem('pharmagate_icons_pos') || '{}')
        };

        const str = JSON.stringify(backup, null, 2);
        const blob = new Blob([str], { type: 'application/json' });
        const dateStr = new Date().toISOString().slice(0, 10);
        const filename = `PharmaGate_Session_Backup_${dateStr}.json`;

        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        this.playSound('success');
        this.app._showToast(`💾 Полная резервная копия экспортирована: ${filename}`);
    }

    // =========================================================================
    // 13. ТЕМЫ ОФОРМЛЕНИЯ И АКЦЕНТНЫЕ ЦВЕТА
    // =========================================================================

    _initThemeAndAccentControls() {
        for (const selector of ['.theme-card','.btn-quick-theme','.btn-start-theme']) {
            const ids=selector==='.btn-start-theme'?['pharma-light','anthropic-warm','obsidian-dark']:Object.keys(this.themeNames);
            document.querySelectorAll(selector).forEach((card,i)=>{
                const id=ids[i];
                card.dataset.theme=id;
                card.textContent=this.themeNames[id];
                card.title=this.themeNames[id];
            });
        }
        this.setTheme(this.activeTheme, false);
        this.setAccentColor(this.accentColor, false);

        // Привязка карточек тем в Центре Настроек
        document.querySelectorAll('.theme-card').forEach(card => {
            card.addEventListener('click', () => {
                const theme = card.getAttribute('data-theme');
                if (theme) this.setTheme(theme, true);
            });
        });

        // Привязка кнопок акцентных цветов
        document.querySelectorAll('.btn-accent-color').forEach(btn => {
            btn.addEventListener('click', () => {
                const accent = btn.getAttribute('data-accent');
                if (accent) this.setAccentColor(accent, true);
            });
        });
    }

    setTheme(themeId, showToast = true) {
        const aliases={'fluent-dark':'obsidian-dark','cyber-matrix':'matrix','midnight-nebula':'nebula',macos:'pharma-light','retro-win95':'office-classic'};
        const themes=Object.keys(this.themeNames);
        const id=aliases[themeId]||themeId;
        themeId=themes.includes(id)?id:'obsidian-dark';
        const root=document.documentElement;
        for(const name of [...themes,...Object.keys(aliases)])root.classList.remove('theme-'+name);
        root.classList.add('theme-'+themeId);
        root.dataset.palette=themeId;
        root.dataset.tone=themes.indexOf(themeId)<3?'light':'dark';
        this.activeTheme=themeId;
        localStorage.setItem('pharmagate_theme',themeId);
        const studio=this.app?.studio;
        if(showToast&&studio?.prefs41?.autoTheme==='on')studio.setPreference('autoTheme','off');
        studio?.syncWorkspace?.();
        document.querySelectorAll('[data-theme]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.theme===themeId)));

        // Обновление карточек тем в интерфейсе
        document.querySelectorAll('.theme-card').forEach(card => {
            const match = card.getAttribute('data-theme') === themeId;
            card.classList.toggle('border-blue-500', match);
            card.classList.toggle('border-2', match);
            card.classList.toggle('ring-2', match);
            card.classList.toggle('ring-blue-500/40', match);
            card.classList.toggle('border-slate-800', !match);
            const badge = card.querySelector('.theme-badge');
            if (badge) badge.classList.toggle('hidden', !match);
        });

        const activeBadge = document.getElementById('activeThemeBadge');
        const themeNames = this.themeNames;
        if (activeBadge) activeBadge.innerText = themeNames[themeId] || themeId;

        const quickThemeBadge = document.getElementById('quickWidgetThemeBadge');
        if (quickThemeBadge) quickThemeBadge.innerText = themeNames[themeId] || themeId;

        document.querySelectorAll('.btn-quick-theme').forEach(btn => {
            const isSel = btn.getAttribute('data-theme') === themeId;
            btn.classList.toggle('border-blue-500', isSel);
            btn.classList.toggle('bg-blue-600/30', isSel);
            btn.classList.toggle('text-white', isSel);
        });

        this.app.studio?.syncControls();
        if (showToast) {
            this.playSound('click');
            this.app._showToast(`🎨 Тема оформления: ${themeNames[themeId] || themeId}`);
        }
    }

    setAccentColor(accentId, showToast = true) {
        const accents = {
            blue: { hex: '#2563eb', hover: '#1d4ed8', rgb: '37, 99, 235', name: 'Сапфировый Синий' },
            emerald: { hex: '#059669', hover: '#047857', rgb: '5, 150, 105', name: 'Изумрудный' },
            violet: { hex: '#7c3aed', hover: '#6d28d9', rgb: '124, 58, 237', name: 'Аметистовый Фиолет' },
            amber: { hex: '#d97706', hover: '#b45309', rgb: '217, 119, 6', name: 'Янтарный' },
            rose: { hex: '#e11d48', hover: '#be123c', rgb: '225, 29, 72', name: 'Рубиновый' },
            cyan: { hex: '#0891b2', hover: '#0e7490', rgb: '8, 145, 178', name: 'Морская Бирюза' }
        };

        accents.coral={hex:'#c14436',hover:'#a5392e',rgb:'193, 68, 54',name:'Коралловый'};
        if(accentId==='rose')accentId='coral';
        if(!['blue','emerald','amber','violet','coral'].includes(accentId))accentId='blue';
        const acc=accents[accentId];
        document.documentElement.dataset.accent=accentId;
        this.accentColor = accentId;
        this.app.studio?.syncWorkspace?.();
        localStorage.setItem('pharmagate_accent', accentId);

        document.documentElement.style.setProperty('--color-accent', acc.hex);
        document.documentElement.style.setProperty('--accent-color', acc.hex);
        this.app.webos5?.syncControls();
        document.documentElement.style.setProperty('--color-accent-hover', acc.hover);
        document.documentElement.style.setProperty('--color-accent-rgb', acc.rgb);

        document.querySelectorAll('.btn-accent-color').forEach(btn => {
            const match = btn.getAttribute('data-accent') === accentId;
            btn.classList.toggle('border-blue-500', match);
            btn.classList.toggle('border-2', match);
            btn.classList.toggle('scale-105', match);
            btn.classList.toggle('border-slate-800', !match);
        });

        if (showToast) {
            this.playSound('click');
            this.app._showToast(`🎨 Акцентный цвет: ${acc.name}`);
        }
    }

    // =========================================================================
    // 14. УПРОЩЕННЫЙ РЕЖИМ ДЛЯ МЕДЛЕННОГО ПОДКЛЮЧЕНИЯ (LITE SPEED MODE)
    // =========================================================================

    _initLiteMode() {
        this._renderLiteMode(this.liteModeEnabled, false);

        // Чекбокс включения Lite-mode в Настройках
        const chkLiteMode = document.getElementById('chkLiteMode');
        if (chkLiteMode) {
            chkLiteMode.checked = this.liteModeEnabled;
            chkLiteMode.addEventListener('change', (e) => {
                localStorage.setItem('pharmagate_lite_mode_user_forced', 'true');
                this.setLiteMode(e.target.checked, true);
            });
        }

        // Чекбокс автоматического включения при медленной сети
        const chkAutoLiteMode = document.getElementById('chkAutoLiteMode');
        if (chkAutoLiteMode) {
            chkAutoLiteMode.checked = this.autoLiteMode;
            chkAutoLiteMode.addEventListener('change', (e) => {
                this.autoLiteMode = e.target.checked;
                localStorage.setItem('pharmagate_auto_lite_mode', String(this.autoLiteMode));
                this._checkNetworkConnectionSpeed();
            });
        }

        // Кнопка быстрого переключения в трее панели задач
        const btnTaskbarLite = document.getElementById('btnTaskbarLiteMode');
        if (btnTaskbarLite) {
            btnTaskbarLite.addEventListener('click', () => {
                localStorage.setItem('pharmagate_lite_mode_user_forced', 'true');
                this.setLiteMode(!this.liteModeEnabled, true);
            });
        }

    }

    setLiteMode(enabled, showToast = true) {
        const target = Boolean(enabled);
        if (!this._kernelAutoLite) localStorage.setItem('pharmagate_lite_mode_user_forced', 'true');
        this.kernel.setDriver('visual_fx', !target);
        if (showToast) {
            this.playSound('click');
            this.app?._showToast?.(target ? '⚡ Графические эффекты отключены' : '💎 Графические эффекты включены');
        }
    }

    _renderLiteMode(enabled, showToast = false) {
        this.liteModeEnabled = Boolean(enabled);
        localStorage.setItem('pharmagate_lite_mode', String(this.liteModeEnabled));

        document.documentElement.classList.toggle('lite-mode', this.liteModeEnabled);
        document.body.classList.toggle('lite-mode', this.liteModeEnabled);

        // Обновление чекбокса в настройках
        const chkLiteMode = document.getElementById('chkLiteMode');
        if (chkLiteMode) chkLiteMode.checked = this.liteModeEnabled;

        // Обновление бейджа статуса
        const badge = document.getElementById('liteModeBadge');
        if (badge) {
            badge.innerText = this.liteModeEnabled ? '⚡ Активен (Lite Speed)' : 'Отключен';
            badge.className = this.liteModeEnabled
                ? 'px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono text-[10px]'
                : 'px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono text-[10px]';
        }

        const btnQuickWidgetLite = document.getElementById('btnQuickWidgetToggleLite');
        if (btnQuickWidgetLite) {
            btnQuickWidgetLite.innerText = this.liteModeEnabled ? 'Включен ✓' : 'Включить';
            btnQuickWidgetLite.className = this.liteModeEnabled
                ? 'px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[10px] transition-colors shadow'
                : 'px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px] transition-colors shadow';
        }

        // Обновление кнопки в трее таскбара
        const taskbarIcon = document.getElementById('taskbarLiteIcon');
        const taskbarLabel = document.getElementById('taskbarLiteLabel');
        const btnTaskbarLite = document.getElementById('btnTaskbarLiteMode');

        if (taskbarIcon) taskbarIcon.innerText = this.liteModeEnabled ? '⚡' : '💎';
        if (taskbarLabel) taskbarLabel.innerText = this.liteModeEnabled ? 'Lite' : 'Full';
        if (btnTaskbarLite) {
            if (this.liteModeEnabled) {
                btnTaskbarLite.className = 'flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border border-amber-500/60 text-[11px] cursor-pointer transition-colors shadow-sm shadow-amber-500/20';
            } else {
                btnTaskbarLite.className = 'flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#090d16] hover:bg-slate-800 text-slate-300 border border-slate-800 text-[11px] cursor-pointer transition-colors';
            }
        }

        this._syncHardwarePulse?.();

        if (showToast) {
            this.playSound(this.liteModeEnabled ? 'warning' : 'success');
            if (this.liteModeEnabled) {
                this.app._showToast('⚡ Упрощенный режим (Lite Speed) включен: блюр и тяжелые анимации отключены!');
            } else {
                this.app._showToast('💎 Полный графический режим включен (Acrylic Glass, тени и сглаживание)');
            }
        }
    }

    _checkNetworkConnectionSpeed() {
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        const speedBadge = document.getElementById('detectedConnectionSpeedBadge');

        if (!conn) {
            if (speedBadge) speedBadge.innerText = 'Сеть: Стандарт (Ethernet/WiFi)';
            return;
        }

        const isSlow = conn.saveData || ['slow-2g', '2g', '3g'].includes(conn.effectiveType) || (conn.rtt && conn.rtt > 400);
        const netType = conn.effectiveType ? conn.effectiveType.toUpperCase() : '4G';
        const downlink = conn.downlink ? `${conn.downlink} Mbps` : '';

        if (speedBadge) {
            speedBadge.innerText = `Сеть: ${netType} ${downlink ? `(${downlink})` : ''} · ${isSlow ? '⚠️ Медленная' : 'Быстрая'}`;
            speedBadge.className = isSlow
                ? 'font-mono text-[10px] text-amber-400 font-semibold'
                : 'font-mono text-[10px] text-emerald-400';
        }

        const userForced = localStorage.getItem('pharmagate_lite_mode_user_forced');
        if (isSlow && this.autoLiteMode && !userForced && !this.liteModeEnabled) {
            this._kernelAutoLite = true;
            try { this.setLiteMode(true, false); }
            finally { this._kernelAutoLite = false; }
            this.app._showToast(`⚡ Обнаружена медленная сеть (${netType}). Автоматически активирован упрощенный режим (Lite Mode).`);
        }

        if (this._networkConnection !== conn) {
            this._networkConnection?.removeEventListener?.('change', this._networkChangeHandler);
            this._networkChangeHandler = () => this._checkNetworkConnectionSpeed();
            this._networkConnection = conn;
            conn.addEventListener?.('change', this._networkChangeHandler);
        }
    }

    // =========================================================================
    // 15. МАСШТАБИРОВАНИЕ ЭКРАНА, ПРОЦЕНТНЫЙ МАСШТАБ И AUTO-DPI
    // =========================================================================

    _initScaleAndDpiControls() {
        // Слайдер масштаба в Настройках
        const slider = document.getElementById('scaleSlider');
        if (slider) {
            slider.value = String(Math.round(this.zoomLevel * 100));
            slider.addEventListener('input', (e) => {
                const val = parseInt(e.target.value, 10) / 100;
                this.applyZoom(val, false);
            });
            slider.addEventListener('change', () => {
                this.playSound('click');
                this.app._showToast(`🔍 Масштаб экрана: ${Math.round(this.zoomLevel * 100)}%`);
            });
        }

        // Слайдер в выпадающем меню таскбара
        const dropdownSlider = document.getElementById('dropdownScaleSlider');
        if (dropdownSlider) {
            dropdownSlider.value = String(Math.round(this.zoomLevel * 100));
            dropdownSlider.addEventListener('input', (e) => {
                const val = parseInt(e.target.value, 10) / 100;
                this.applyZoom(val, false);
            });
        }

        // Кнопки пресетов масштаба в Настройках
        document.querySelectorAll('.btn-scale-preset').forEach(btn => {
            btn.addEventListener('click', () => {
                const s = parseFloat(btn.getAttribute('data-scale'));
                if (!isNaN(s)) {
                    this.applyZoom(s, true);
                }
            });
        });

        // Кнопки быстрого масштаба в выпадающем меню таскбара
        document.querySelectorAll('.btn-quick-scale').forEach(btn => {
            btn.addEventListener('click', () => {
                const s = parseFloat(btn.getAttribute('data-quickscale'));
                if (!isNaN(s)) {
                    this.applyZoom(s, true);
                }
            });
        });

        // Чекбоксы Auto-DPI
        const chkAutoDpi = document.getElementById('chkAutoDpi');
        const dropdownChkAutoDpi = document.getElementById('dropdownChkAutoDpi');
        if (chkAutoDpi) {
            chkAutoDpi.checked = this.autoDpiEnabled;
            chkAutoDpi.addEventListener('change', (e) => {
                this.setAutoDpi(e.target.checked, true);
            });
        }
        if (dropdownChkAutoDpi) {
            dropdownChkAutoDpi.checked = this.autoDpiEnabled;
            dropdownChkAutoDpi.addEventListener('change', (e) => {
                this.setAutoDpi(e.target.checked, true);
            });
        }

        // Открытие/закрытие мини-меню масштабирования
        const trigger = document.getElementById('btnScaleMenuTrigger');
        const dropdown = document.getElementById('quickScaleDropdown');
        if (trigger && dropdown) {
            trigger.addEventListener('click', (e) => {
                e.stopPropagation();
                dropdown.classList.toggle('hidden');
                this.playSound('click');
            });
            document.addEventListener('click', (e) => {
                if (!dropdown.contains(e.target) && e.target !== trigger) {
                    dropdown.classList.add('hidden');
                }
            });
        }

        // Слушатель изменения размера окна браузера
        window.addEventListener('resize', () => {
            this._updateResolutionIndicators();
            if (this.autoDpiEnabled) {
                this._checkAutoDpiScale(false);
            }
        });

        this._updateResolutionIndicators();
        if (this.autoDpiEnabled) {
            this._checkAutoDpiScale(false);
        } else {
            this.applyZoom(this.zoomLevel, false, true);
        }
    }

    _updateResolutionIndicators() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        const dpr = window.devicePixelRatio || 1;
        const str = `${w}×${h} (${dpr.toFixed(1)}x)`;

        const currentDpiIndicator = document.getElementById('currentDpiIndicator');
        if (currentDpiIndicator) currentDpiIndicator.innerText = str;

        const dropdownDpiBadge = document.getElementById('dropdownDpiBadge');
        if (dropdownDpiBadge) dropdownDpiBadge.innerText = str;
    }

    setAutoDpi(enabled, showToast = true) {
        if(showToast&&this.app?.studio?.previewWindow){
            this.app.studio.setPreference('dpi',enabled?'auto':String(Math.round(this.zoomLevel*100)));
            return;
        }
        this.autoDpiEnabled = Boolean(enabled);
        localStorage.setItem('pharmagate_auto_dpi', String(this.autoDpiEnabled));

        const chkAutoDpi = document.getElementById('chkAutoDpi');
        const dropdownChkAutoDpi = document.getElementById('dropdownChkAutoDpi');
        const chkQuickWidgetAutoDpi = document.getElementById('chkQuickWidgetAutoDpi');
        if (chkAutoDpi) chkAutoDpi.checked = this.autoDpiEnabled;
        if (dropdownChkAutoDpi) dropdownChkAutoDpi.checked = this.autoDpiEnabled;
        if (chkQuickWidgetAutoDpi) chkQuickWidgetAutoDpi.checked = this.autoDpiEnabled;

        const badge = document.getElementById('autoDpiStatusBadge');
        if (badge) {
            badge.innerText = this.autoDpiEnabled ? 'Вкл (Авто)' : 'Выкл';
            badge.className = this.autoDpiEnabled
                ? 'text-[10px] px-2 py-0.5 rounded bg-blue-600/30 text-blue-300 font-mono border border-blue-500/40'
                : 'text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-mono';
        }

        if (this.autoDpiEnabled) {
            this._checkAutoDpiScale(showToast);
        } else {
            if (showToast) {
                this.playSound('click');
                this.app._showToast('🔍 Авто-масштабирование Auto-DPI отключено');
            }
        }
    }

    _checkAutoDpiScale(showToast = false) {
        if(this.app?.studio?.prefs41)return this.app.studio.applyDpi41();
        const w = window.innerWidth;
        const dpr = window.devicePixelRatio || 1;
        let recommendedScale = 1.0;

        if (w >= 2560 || dpr >= 2.0) {
            recommendedScale = 1.25; // 4K / Ultra-wide / Retina
        } else if (w >= 1920) {
            recommendedScale = 1.0;  // Full HD
        } else if (w >= 1440) {
            recommendedScale = 0.95; // 1440x900 laptops
        } else if (w >= 1280) {
            recommendedScale = 0.90; // 1366x768 classic laptops
        } else if (w >= 1024) {
            recommendedScale = 0.85; // tablets / small screens
        } else {
            recommendedScale = 0.75; // mobile / small viewports
        }

        this.applyZoom(recommendedScale, false);

        if (showToast) {
            this.playSound('success');
            this.app._showToast(`🔍 Auto-DPI: подобран масштаб ${Math.round(recommendedScale * 100)}% под экран ${w}px`);
        }
    }

    clearAppCache() {
        if (!confirm('Вы уверены, что хотите очистить кэш приложения, сбросить настройки и перезагрузить PharmaGate WebOS?')) {
            return;
        }
        localStorage.clear();
        sessionStorage.clear();
        this.playSound('error');
        this.app._showToast('🧹 Кэш очищен. Перезагрузка...');
        setTimeout(() => location.reload(), 600);
    }

    // =========================================================================
    // 16. БЫСТРЫЙ ВИДЖЕТ КАСТОМИЗАЦИИ НА РАБОЧЕМ СТОЛЕ
    // =========================================================================

    _initDesktopQuickWidget() {
        // Темы
        document.querySelectorAll('.btn-quick-theme').forEach(btn => {
            btn.addEventListener('click', () => {
                const theme = btn.getAttribute('data-theme');
                if (theme) this.setTheme(theme, true);
            });
        });

        // Масштабирование - / +
        document.getElementById('btnQuickWidgetScaleMinus')?.addEventListener('click', () => this.zoomOut());
        document.getElementById('btnQuickWidgetScalePlus')?.addEventListener('click', () => this.zoomIn());

        // Слайдер масштаба
        const slider = document.getElementById('quickWidgetScaleSlider');
        if (slider) {
            slider.value = String(Math.round(this.zoomLevel * 100));
            slider.addEventListener('input', (e) => {
                const val = parseInt(e.target.value, 10);
                this.applyZoom(val / 100, false);
            });
            slider.addEventListener('change', (e) => {
                const val = parseInt(e.target.value, 10);
                this.applyZoom(val / 100, true);
            });
        }

        // Auto-DPI чекбокс
        const chkAuto = document.getElementById('chkQuickWidgetAutoDpi');
        if (chkAuto) {
            chkAuto.checked = this.autoDpiEnabled;
            chkAuto.addEventListener('change', (e) => this.setAutoDpi(e.target.checked, true));
        }

        // Сброс на 100%
        document.getElementById('btnQuickWidgetScaleReset')?.addEventListener('click', () => this.applyZoom(1.0, true));

        // Переключение компактности интерфейса
        document.getElementById('btnQuickWidgetToggleDensity')?.addEventListener('click', () => this.toggleUiDensity(true));

        // Кнопка Lite Mode
        document.getElementById('btnQuickWidgetToggleLite')?.addEventListener('click', () => {
            localStorage.setItem('pharmagate_lite_mode_user_forced', 'true');
            this.setLiteMode(!this.liteModeEnabled, true);
        });

        // Кнопка перехода ко всем настройкам
        document.getElementById('btnQuickWidgetOpenSettings')?.addEventListener('click', () => {
            this.app?.openSettingsTab('tabPersonalization');
        });

        // Свернуть / развернуть виджет
        const btnToggle = document.getElementById('btnToggleQuickWidget');
        const content = document.getElementById('quickWidgetContent');
        const widget = document.getElementById('desktopQuickWidget');
        if (btnToggle && content && widget) {
            let isMin = localStorage.getItem('pharmagate_widget_min') === 'true';
            const updateMinState = () => {
                content.style.display = isMin ? 'none' : 'block';
                btnToggle.innerText = isMin ? '+' : '_';
                widget.style.width = isMin ? '240px' : '320px';
            };
            updateMinState();
            btnToggle.addEventListener('click', () => {
                isMin = !isMin;
                localStorage.setItem('pharmagate_widget_min', String(isMin));
                updateMinState();
            });
        }

        // Первичная синхронизация
        const quickThemeBadge = document.getElementById('quickWidgetThemeBadge');
        const themeNames = this.themeNames;
        if (quickThemeBadge) quickThemeBadge.innerText = themeNames[this.activeTheme] || this.activeTheme;

        const quickWidgetScaleVal = document.getElementById('quickWidgetScaleVal');
        if (quickWidgetScaleVal) quickWidgetScaleVal.innerText = `${Math.round(this.zoomLevel * 100)}%`;

        const btnQuickWidgetLite = document.getElementById('btnQuickWidgetToggleLite');
        if (btnQuickWidgetLite) {
            btnQuickWidgetLite.innerText = this.liteModeEnabled ? 'Включен ✓' : 'Включить';
            btnQuickWidgetLite.className = this.liteModeEnabled
                ? 'px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[10px] transition-colors shadow'
                : 'px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px] transition-colors shadow';
        }
    }

    // =========================================================================
    // 17. ПОЛОЖЕНИЕ И СТИЛЬ ПАНЕЛИ ЗАДАЧ / DOCK (WINDOWS / LINUX / MACOS)
    // =========================================================================

    _initTaskbarPositionAndStyle() {
        this.setTaskbarPosition(this.taskbarPos, false);

        document.querySelectorAll('.btn-setting-tb-pos').forEach(btn => {
            btn.addEventListener('click', () => {
                const pos = btn.getAttribute('data-set-tb');
                if (pos) this.setTaskbarPosition(pos, true);
            });
        });

        document.querySelectorAll('.btn-quick-tb-pos').forEach(btn => {
            btn.addEventListener('click', () => {
                const pos = btn.getAttribute('data-tb-pos');
                if (pos) this.setTaskbarPosition(pos, true);
            });
        });
    }

    setTaskbarPosition(pos, showToast = true) {
        const valid = ['bottom', 'top', 'left', 'right', 'macos-dock'];
        if (!valid.includes(pos)) pos = 'bottom';

        this.taskbarPos = pos;
        localStorage.setItem('pharmagate_taskbar_pos', pos);

        document.body.classList.remove('taskbar-pos-top', 'taskbar-pos-left', 'taskbar-pos-right', 'dock-style-macos');

        if (pos === 'top') {
            document.body.classList.add('taskbar-pos-top');
        } else if (pos === 'left') {
            document.body.classList.add('taskbar-pos-left');
        } else if (pos === 'right') {
            document.body.classList.add('taskbar-pos-right');
        } else if (pos === 'macos-dock') {
            document.body.classList.add('dock-style-macos');
        }

        // Синхронизация активных кнопок в настройках
        document.querySelectorAll('.btn-setting-tb-pos').forEach(btn => {
            const match = btn.getAttribute('data-set-tb') === pos;
            btn.classList.toggle('border-blue-500', match);
            btn.classList.toggle('border-2', match);
            btn.classList.toggle('border-slate-800', !match);
        });

        // Синхронизация кнопок в быстром виджете
        document.querySelectorAll('.btn-quick-tb-pos').forEach(btn => {
            const match = btn.getAttribute('data-tb-pos') === pos;
            if (match) {
                btn.className = 'btn-quick-tb-pos py-1 rounded bg-blue-600 text-white font-semibold text-center hover:bg-blue-500 transition-colors';
            } else {
                btn.className = 'btn-quick-tb-pos py-1 rounded bg-slate-800 text-slate-300 text-center hover:bg-slate-700 transition-colors';
            }
        });

        const label = document.getElementById('quickTaskbarPosLabel');
        const posNames = {
            'bottom': 'Снизу (Win)',
            'top': 'Сверху (macOS/GNOME)',
            'left': 'Слева (Ubuntu)',
            'right': 'Справа',
            'macos-dock': 'macOS Dock'
        };
        if (label) label.innerText = posNames[pos] || pos;

        this.app?.desktopUX?.schedule();
        if (showToast) {
            this.playSound('click');
            this.app?._showToast?.(`🪟 Положение панели: ${posNames[pos] || pos}`);
        }
    }

    // =========================================================================
    // 18. ВРЕМЯ, ЧАСОВОЙ ПОЯС, КАЛЕНДАРЬ И РЕГЛАМЕНТНЫЙ ТАЙМЕР
    // =========================================================================

    _initTimeAndClock() {
        const selFormat = document.getElementById('settingTimeFormat');
        const selTimezone = document.getElementById('settingTimezone');
        const chkSeconds = document.getElementById('chkTimeSeconds');
        const chkDate = document.getElementById('chkTimeShowDate');
        const chkDow = document.getElementById('chkTimeShowDow');

        if (selFormat) {
            selFormat.value = this.timeFormat;
            selFormat.addEventListener('change', (e) => {
                this.timeFormat = e.target.value;
                localStorage.setItem('pharmagate_time_format', this.timeFormat);
                this._updateClockTick();
                this.playSound('click');
            });
        }

        if (selTimezone) {
            selTimezone.value = this.timeZone;
            selTimezone.addEventListener('change', (e) => {
                this.timeZone = e.target.value;
                localStorage.setItem('pharmagate_timezone', this.timeZone);
                this._updateClockTick();
                this.playSound('click');
            });
        }

        if (chkSeconds) {
            chkSeconds.checked = this.timeSeconds;
            chkSeconds.addEventListener('change', (e) => {
                this.timeSeconds = e.target.checked;
                localStorage.setItem('pharmagate_time_seconds', String(this.timeSeconds));
                this._updateClockTick();
            });
        }

        if (chkDate) {
            chkDate.checked = this.timeShowDate;
            chkDate.addEventListener('change', (e) => {
                this.timeShowDate = e.target.checked;
                localStorage.setItem('pharmagate_time_show_date', String(this.timeShowDate));
                this._updateClockTick();
            });
        }

        if (chkDow) {
            chkDow.checked = this.timeShowDow;
            chkDow.addEventListener('change', (e) => {
                this.timeShowDow = e.target.checked;
                localStorage.setItem('pharmagate_time_show_dow', String(this.timeShowDow));
                this._updateClockTick();
            });
        }

        // Клик по часам в таскбаре открывает календарь
        const systemClock = document.getElementById('systemClock');
        if (systemClock) {
            systemClock.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleTimeFlyout();
            });
        }

        const btnFlyoutClose = document.getElementById('btnTimeFlyoutClose');
        if (btnFlyoutClose) {
            btnFlyoutClose.addEventListener('click', () => this.toggleTimeFlyout(false));
        }

        const btnGadgetFlyout = document.getElementById('btnGadgetOpenFlyout');
        if (btnGadgetFlyout) {
            btnGadgetFlyout.addEventListener('click', () => this.toggleTimeFlyout(true));
        }

        // Закрытие при клике мимо всплывающего окна времени
        document.addEventListener('click', (e) => {
            const flyout = document.getElementById('timeFlyoutModal');
            if (flyout && !flyout.classList.contains('hidden')) {
                if (!flyout.contains(e.target) && e.target !== systemClock && !systemClock?.contains(e.target)) {
                    this.toggleTimeFlyout(false);
                }
            }
        });

        // Навигация по интерактивному календарю
        document.getElementById('btnCalPrevMonth')?.addEventListener('click', () => {
            this.calCurrentMonth--;
            if (this.calCurrentMonth < 0) {
                this.calCurrentMonth = 11;
                this.calCurrentYear--;
            }
            this._renderFlyoutCalendar(this.calCurrentYear, this.calCurrentMonth);
            this.playSound('click');
        });

        document.getElementById('btnCalNextMonth')?.addEventListener('click', () => {
            this.calCurrentMonth++;
            if (this.calCurrentMonth > 11) {
                this.calCurrentMonth = 0;
                this.calCurrentYear++;
            }
            this._renderFlyoutCalendar(this.calCurrentYear, this.calCurrentMonth);
            this.playSound('click');
        });

        document.getElementById('btnCalToday')?.addEventListener('click', () => {
            const now = new Date();
            this.calCurrentYear = now.getFullYear();
            this.calCurrentMonth = now.getMonth();
            this._renderFlyoutCalendar(this.calCurrentYear, this.calCurrentMonth);
            this.playSound('click');
        });

        // Инициализация регламентного таймера
        this._initPharmaTimer();

        // Запуск тикающего интервала времени
        this._renderFlyoutCalendar(this.calCurrentYear, this.calCurrentMonth);
        this._updateClockTick();
        setInterval(() => {
            if (!document.hidden) {this._updateClockTick();}
        }, 1000);
    }

    _getTimeForTimezone(tz) {
        const now = new Date();
        if (tz === 'utc') {
            return new Date(now.getTime() + now.getTimezoneOffset() * 60000);
        }
        if (tz === 'msk') {
            const utc = now.getTime() + now.getTimezoneOffset() * 60000;
            return new Date(utc + 3 * 3600000);
        }
        if (tz === 'ekb') {
            const utc = now.getTime() + now.getTimezoneOffset() * 60000;
            return new Date(utc + 5 * 3600000);
        }
        if (tz === 'nsk') {
            const utc = now.getTime() + now.getTimezoneOffset() * 60000;
            return new Date(utc + 7 * 3600000);
        }
        if (tz === 'vvo') {
            const utc = now.getTime() + now.getTimezoneOffset() * 60000;
            return new Date(utc + 10 * 3600000);
        }
        return now;
    }

    _updateClockTick() {
        if (document.hidden) return;
        const d = this._getTimeForTimezone(this.timeZone);

        let hours = d.getHours();
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const seconds = String(d.getSeconds()).padStart(2, '0');
        let ampm = '';

        if (this.timeFormat === '12') {
            ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12 || 12;
        }

        const hoursStr = String(hours).padStart(2, '0');
        const timeWithoutSec = `${hoursStr}:${minutes}`;
        const timeWithSec = `${hoursStr}:${minutes}:${seconds}`;
        const mainClockTime = this.timeSeconds ? timeWithSec : timeWithoutSec;

        const pad = (n) => String(n).padStart(2, '0');
        const day = pad(d.getDate());
        const month = pad(d.getMonth() + 1);
        const year = d.getFullYear();

        const dowNamesShort = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        const dowNamesLong = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
        const monthNamesLong = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

        let dateStr = `${day}.${month}.${year}`;
        if (this.timeShowDow) {
            dateStr = `${dowNamesShort[d.getDay()]}, ${dateStr}`;
        }

        const dateLongStr = `${dowNamesLong[d.getDay()]}, ${d.getDate()} ${monthNamesLong[d.getMonth()]} ${year} г.`;

        // 1. Часы в системном трее / таскбаре
        const elTime = document.getElementById('systemClockTime');
        const elDate = document.getElementById('systemClockDate');
        if (elTime) elTime.innerText = mainClockTime + (ampm ? ` ${ampm}` : '');
        if (elDate) {
            elDate.innerText = this.timeShowDate ? dateStr : '';
            elDate.style.display = this.timeShowDate ? 'block' : 'none';
        }

        // 2. Всплывающее окно времени (Flyout)
        const elFlyTime = document.getElementById('flyoutClockTime');
        const elFlyDate = document.getElementById('flyoutClockDate');
        const elFlyAmPm = document.getElementById('flyoutAmPm');
        const elFlyTzBadge = document.getElementById('flyoutTimezoneBadge');

        if (elFlyTime) elFlyTime.innerText = `${hoursStr}:${minutes}:${seconds}`;
        if (elFlyDate) elFlyDate.innerText = dateLongStr;
        if (elFlyAmPm) elFlyAmPm.innerText = ampm || '24H';

        const tzLabels = {
            'auto': 'Системный часовой пояс',
            'msk': 'Москва (MSK UTC+3)',
            'utc': 'Всемирное время (UTC)',
            'ekb': 'Екатеринбург (YEKT UTC+5)',
            'nsk': 'Новосибирск (NOVT UTC+7)',
            'vvo': 'Владивосток (VLAT UTC+10)'
        };
        if (elFlyTzBadge) elFlyTzBadge.innerText = tzLabels[this.timeZone] || this.timeZone;

        // 3. Плавающий виджет времени на рабочем столе
        if (!this._kernelState.desktop_shell || this._kernelState.zen_focus) return;
        const elGdgDigits = document.getElementById('gadgetClockDigits');
        const elGdgDate = document.getElementById('gadgetClockDateFull');
        const elGdgAmPm = document.getElementById('gadgetClockAmPm');
        const elGdgTz = document.getElementById('gadgetTimezoneLabel');

        if (document.body.dataset.uiShell==='modern-os' && elGdgDigits) elGdgDigits.innerText = `${hoursStr}:${minutes}:${seconds}`;
        if (document.body.dataset.uiShell==='modern-os' && elGdgDate) elGdgDate.innerText = dateLongStr;
        if (document.body.dataset.uiShell==='modern-os' && elGdgAmPm) elGdgAmPm.innerText = ampm || '24H';
        if (elGdgTz) elGdgTz.innerText = tzLabels[this.timeZone] || this.timeZone;

        // 4. Мировое время филиалов
        const dMsk = this._getTimeForTimezone('msk');
        const dEkb = this._getTimeForTimezone('ekb');
        const dVvo = this._getTimeForTimezone('vvo');
        const formatShort = (dt) => `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;

        const elWorldMsk = document.getElementById('worldTimeMsk');
        const elWorldEkb = document.getElementById('worldTimeEkb');
        const elWorldVvo = document.getElementById('worldTimeVvo');
        if (elWorldMsk) elWorldMsk.innerText = formatShort(dMsk);
        if (elWorldEkb) elWorldEkb.innerText = formatShort(dEkb);
        if (elWorldVvo) elWorldVvo.innerText = formatShort(dVvo);
    }

    toggleTimeFlyout(show) {
        const modal = document.getElementById('timeFlyoutModal');
        if (!modal) return;

        const isCurrentlyHidden = modal.classList.contains('hidden');
        const targetShow = show !== undefined ? Boolean(show) : isCurrentlyHidden;

        if (targetShow) {
            modal.classList.remove('hidden');
            this.calCurrentYear = new Date().getFullYear();
            this.calCurrentMonth = new Date().getMonth();
            this._renderFlyoutCalendar(this.calCurrentYear, this.calCurrentMonth);
            this.playSound('click');
        } else {
            modal.classList.add('hidden');
        }
    }

    _renderFlyoutCalendar(year, month) {
        const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
        const header = document.getElementById('calendarMonthYear');
        if (header) header.innerText = `${monthNames[month]} ${year}`;

        const grid = document.getElementById('calendarDaysGrid');
        if (!grid) return;

        grid.innerHTML = '';

        const firstDay = new Date(year, month, 1);
        let startingDay = firstDay.getDay() - 1; // Понедельник = 0
        if (startingDay === -1) startingDay = 6;

        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const daysInPrevMonth = new Date(year, month, 0).getDate();

        const today = new Date();
        const isCurrentMonthToday = today.getFullYear() === year && today.getMonth() === month;

        // Дни предыдущего месяца
        for (let i = startingDay - 1; i >= 0; i--) {
            const dayNum = daysInPrevMonth - i;
            const el = document.createElement('div');
            el.className = 'py-1 text-slate-600 rounded text-center text-[11px]';
            el.innerText = String(dayNum);
            grid.appendChild(el);
        }

        // Дни текущего месяца
        for (let d = 1; d <= daysInMonth; d++) {
            const el = document.createElement('button');
            const isToday = isCurrentMonthToday && today.getDate() === d;
            el.innerText = String(d);

            if (isToday) {
                el.className = 'py-1 rounded-lg bg-blue-600 text-white font-bold shadow-md shadow-blue-600/40 text-center text-xs';
            } else {
                el.className = 'py-1 rounded hover:bg-slate-800 text-slate-200 text-center text-xs transition-colors';
            }

            el.addEventListener('click', () => {
                this.playSound('click');
                this.app?._showToast?.(`📅 Выбран день: ${d} ${monthNames[month].toLowerCase()} ${year} г.`);
            });

            grid.appendChild(el);
        }

        // Заполнение остатка сетки днями следующего месяца
        const totalRendered = startingDay + daysInMonth;
        const remaining = (7 - (totalRendered % 7)) % 7;
        for (let next = 1; next <= remaining; next++) {
            const el = document.createElement('div');
            el.className = 'py-1 text-slate-600 rounded text-center text-[11px]';
            el.innerText = String(next);
            grid.appendChild(el);
        }
    }

    _initPharmaTimer() {
        const updateDisplay = () => {
            const m = Math.floor(this.pharmaTimerSeconds / 60);
            const s = this.pharmaTimerSeconds % 60;
            const str = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            const display = document.getElementById('pharmaTimerDisplay');
            if (display) display.innerText = str;
        };

        const setPreset = (minutes) => {
            this.pharmaTimerSeconds = minutes * 60;
            updateDisplay();
            this.playSound('click');
            this.app?._showToast?.(`⏱️ Таймер установлен на ${minutes} минут`);
        };

        document.getElementById('btnTimerPreset5')?.addEventListener('click', () => setPreset(5));
        document.getElementById('btnTimerPreset15')?.addEventListener('click', () => setPreset(15));
        document.getElementById('btnTimerPreset30')?.addEventListener('click', () => setPreset(30));
        document.getElementById('btnSetTimer15')?.addEventListener('click', () => setPreset(15));
        document.getElementById('btnSetTimer30')?.addEventListener('click', () => setPreset(30));
        document.getElementById('btnSetTimer60')?.addEventListener('click', () => setPreset(60));

        const toggleBtn = document.getElementById('btnTimerToggle');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                if (this.pharmaTimerRunning) {
                    clearInterval(this.pharmaTimerInterval);
                    this.pharmaTimerRunning = false;
                    toggleBtn.innerText = 'Старт';
                    toggleBtn.className = 'px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold text-white shadow-sm cursor-pointer';
                    this.playSound('click');
                } else {
                    this.pharmaTimerRunning = true;
                    toggleBtn.innerText = 'Пауза';
                    toggleBtn.className = 'px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-[10px] font-bold text-white shadow-sm cursor-pointer';
                    this.playSound('click');

                    this.pharmaTimerInterval = setInterval(() => {
                        if (this.pharmaTimerSeconds > 0) {
                            this.pharmaTimerSeconds--;
                            updateDisplay();
                        } else {
                            clearInterval(this.pharmaTimerInterval);
                            this.pharmaTimerRunning = false;
                            toggleBtn.innerText = 'Старт';
                            toggleBtn.className = 'px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold text-white shadow-sm cursor-pointer';
                            this.playSound('success');
                            this.app?._showToast?.('🔔 Регламентное время верификации партии накладной истекло!');
                        }
                    }, 1000);
                }
            });
        }

        updateDisplay();
    }

    // =========================================================================
    // 19. АДАПТИВНАЯ ОПТИМИЗАЦИЯ ДЛЯ РАЗНЫХ УСТРОЙСТВ И ПРОФИЛЕЙ
    // =========================================================================

    /** Единственный адаптер состояния ядра к существующей оболочке. */
    _applyKernelState(state, previous = null, change = null) {
        this._kernelState = state;
        if (change && !this._kernelAutoLite && (change.type === 'preset' || change.driver === 'visual_fx')) {
            localStorage.setItem('pharmagate_lite_mode_user_forced', 'true');
        }
        // При явном выборе пресета восстановить полный комплект графических эффектов.
        // Тонкие настройки остаются независимыми при обычном переключении visual_fx.
        if (change?.type === 'preset' && state.visual_fx) {
            this.optAnimations = this.optBackdropBlur = this.optBoxShadows = true;
            localStorage.setItem('pharmagate_opt_animations', 'true');
            localStorage.setItem('pharmagate_opt_blur', 'true');
            localStorage.setItem('pharmagate_opt_shadows', 'true');
        }
        this.audioEnabled = state.audio_synth;
        this.optFlkAuditMode = state.flk_live;
        // Зеркала только для совместимости со старым меню и настройками.
        localStorage.setItem('pharmagate_sound_fx', String(state.audio_synth));
        localStorage.setItem('pharmagate_opt_flk_mode', state.flk_live);
        if (!state.audio_synth && this.audioCtx) {
            const oldContext = this.audioCtx;
            this.audioCtx = null;
            try { if (oldContext.state !== 'closed') oldContext.close().catch(() => {}); }
            catch (_) { /* Контекст уже завершён браузером. */ }
        }
        const body = document.body;
        body.classList.toggle('kernel-visual-fx-off', !state.visual_fx);
        body.classList.toggle('kernel-desktop-shell-off', !state.desktop_shell);
        body.classList.toggle('kernel-dock-bar-off', !state.dock_bar);
        body.classList.toggle('zen-focus-mode', state.zen_focus);
        const preset = this.kernel.getPresetName();
        this.optimizationProfile = ({ turbo: 'lite_tsd', balance: 'laptop', ultra: 'workstation', zen: 'zen' })[preset] || 'custom';
        localStorage.setItem('pharmagate_opt_profile', this.optimizationProfile);
        if (change?.type === 'preset') {
            // Turbo снижает нагрузку таблицы и Hardware Pulse; DPI не форсируется.
            this.optTurboGrid = change.preset === 'turbo';
            this.optBatterySaver = change.preset === 'turbo' || change.preset === 'zen';
            localStorage.setItem('pharmagate_opt_turbogrid', String(this.optTurboGrid));
            localStorage.setItem('pharmagate_opt_battery', String(this.optBatterySaver));
        }
        this._renderLiteMode(!state.visual_fx, false);
        this._applyOptimizationSettings(false);
        const sound = document.getElementById('settingSoundFx');
        if (sound) sound.checked = state.audio_synth;
        const flkBadge = document.getElementById('flkAuditModeBadge');
        const modeNames = { realtime: 'В реальном времени', debounce: 'Отложенный (800мс)', manual: 'По кнопке / F5' };
        if (flkBadge) flkBadge.innerText = modeNames[state.flk_live];
        this._syncKernelControls(state);
        if (state.zen_focus && !previous?.zen_focus) {
            this.app.openApp('winEditor');
        }
        if (state.dock_bar && !state.zen_focus && (!previous || !previous.dock_bar || previous.zen_focus)) {
            this.app?._updateTaskbar?.();
        }
        if (!previous || previous.zen_focus !== state.zen_focus || previous.dock_bar !== state.dock_bar) {
            requestAnimationFrame(() => this.app?._redrawWindowContents?.('winEditor'));
        }
        if (state.desktop_shell && !state.zen_focus) this._updateClockTick();
        this._syncHardwarePulse?.();
    }

    _initKernelControls() {
        // Резервные структурные правила для исходной разметки. os_themes.css не изменяется.

        const panel = document.getElementById('tabOptimization');
        if (panel) {
            const section = document.createElement('section');
            section.id = 'kernelDriverPanel';
            const title = document.createElement('h3');
            title.textContent = 'Ядро подсистем / Модуль 1';
            section.appendChild(title);
            const presets = document.createElement('div');
            presets.className = 'kernel-presets';
            for (const [name, label] of Object.entries(KERNEL_PRESET_LABELS)) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.kernelPreset = name;
                button.textContent = label;
                button.addEventListener('click', () => this.setDeviceProfile(name));
                presets.appendChild(button);
            }
            section.appendChild(presets);
            const names = {
                visual_fx: 'Графические эффекты', desktop_shell: 'Рабочий стол и гаджеты',
                dock_bar: 'Панель задач / Dock', audio_synth: 'Звуки Web Audio',
                flk_live: 'Режим аудита ФЛК', auto_save: 'Автосохранение IndexedDB', zen_focus: 'Дзен / Фокус на таблице'
            };
            for (const [name, labelText] of Object.entries(names)) {
                const label = document.createElement('label');
                const control = document.createElement(name === 'flk_live' ? 'select' : 'input');
                control.dataset.kernelDriver = name;
                if (name === 'flk_live') {
                    for (const [value, text] of Object.entries({ realtime: 'В реальном времени', debounce: 'Отложенный (800 мс)', manual: 'Ручной' })) {
                        const option = document.createElement('option');
                        option.value = value;
                        option.textContent = text;
                        control.appendChild(option);
                    }
                } else control.type = 'checkbox';
                label.appendChild(control);
                label.appendChild(document.createTextNode(labelText));
                control.addEventListener('change', () => {
                    this.kernel.setDriver(name, name === 'flk_live' ? control.value : control.checked);
                });
                section.appendChild(label);
            }
            const note = document.createElement('p');
            note.style.fontSize = '11px';
            note.textContent = 'Турбо отключает автоматические снимки. Ручное сохранение доступно всегда. Дзен временно скрывает оболочку.';
            section.appendChild(note);
            panel.prepend(section);
        }
        const exit = document.createElement('button');
        exit.id = 'kernelExitZen';
        exit.type = 'button';
        exit.textContent = 'Выйти из дзен';
        exit.addEventListener('click', () => this.kernel.setDriver('zen_focus', false));
        const header = document.querySelector('#winEditor .win-header');
        if (header) header.appendChild(exit);
        else document.body.appendChild(exit);
        // Резервный выход, если пользовательская тема скрывает заголовок окна.
        document.addEventListener('keydown', event => {
            if (!event.target.closest?.('input,textarea,select,[contenteditable]') && event.altKey && event.shiftKey && event.code === 'KeyZ' && this.kernel.getState().zen_focus) {
                event.preventDefault();
                this.kernel.setDriver('zen_focus', false);
            }
        });
    }

    _syncKernelControls(state) {
        document.querySelectorAll('[data-kernel-driver]').forEach(control => {
            const name = control.dataset.kernelDriver;
            if (name === 'flk_live') control.value = state[name];
            else control.checked = state[name];
        });
        const preset = this.kernel.getPresetName();
        document.querySelectorAll('[data-kernel-preset]').forEach(button => {
            button.setAttribute('aria-pressed', String(button.dataset.kernelPreset === preset));
        });
    }

    _initHardwareOptimization() {
        this._applyOptimizationSettings(false);

        // Пресеты устройств в один клик
        document.querySelectorAll('.btn-device-profile').forEach(btn => {
            btn.addEventListener('click', () => {
                const profile = btn.getAttribute('data-device-profile');
                if (profile) this.setDeviceProfile(profile, true);
            });
        });

        // Слушатели модульных тумблеров
        document.getElementById('chkOptAnimations')?.addEventListener('change', (e) => {
            this.optAnimations = e.target.checked;
            localStorage.setItem('pharmagate_opt_animations', String(this.optAnimations));
            this._applyOptimizationSettings(true);
        });

        document.getElementById('chkOptBackdropBlur')?.addEventListener('change', (e) => {
            this.optBackdropBlur = e.target.checked;
            localStorage.setItem('pharmagate_opt_blur', String(this.optBackdropBlur));
            this._applyOptimizationSettings(true);
        });

        document.getElementById('chkOptBoxShadows')?.addEventListener('change', (e) => {
            this.optBoxShadows = e.target.checked;
            localStorage.setItem('pharmagate_opt_shadows', String(this.optBoxShadows));
            this._applyOptimizationSettings(true);
        });

        document.getElementById('chkOptTurboGrid')?.addEventListener('change', (e) => {
            this.optTurboGrid = e.target.checked;
            localStorage.setItem('pharmagate_opt_turbogrid', String(this.optTurboGrid));
            this._applyOptimizationSettings(true);
        });

        document.getElementById('selectOptFlkAuditMode')?.addEventListener('change', (e) => {
            this.kernel.setDriver('flk_live', e.target.value);
            this.playSound('click');
            const badge = document.getElementById('flkAuditModeBadge');
            const modeNames = { 'realtime': 'В реальном времени', 'debounce': 'Отложенный (800мс)', 'manual': 'По кнопке / F5' };
            if (badge) badge.innerText = modeNames[this.optFlkAuditMode] || this.optFlkAuditMode;
            this.app?._showToast?.(`🛡️ Режим аудита ФЛК: ${modeNames[this.optFlkAuditMode]}`);
        });

        document.getElementById('chkOptBatterySaver')?.addEventListener('change', (e) => {
            this.optBatterySaver = e.target.checked;
            localStorage.setItem('pharmagate_opt_battery', String(this.optBatterySaver));
            this._applyOptimizationSettings(true);
        });

        document.getElementById('chkOptTouchMode')?.addEventListener('change', (e) => {
            this.optTouchMode = e.target.checked;
            localStorage.setItem('pharmagate_opt_touch', String(this.optTouchMode));
            this._applyOptimizationSettings(true);
        });

        document.getElementById('chkOptGzipCache')?.addEventListener('change', (e) => {
            this.optGzipCache = e.target.checked;
            localStorage.setItem('pharmagate_opt_gzip', String(this.optGzipCache));
            this.playSound('click');
            this.app?._showToast?.(`💾 Сжатие сессий Gzip: ${this.optGzipCache ? 'Включено' : 'Выключено'}`);
        });

        // Запуск мониторинга Hardware Pulse
        this._startHardwarePulse();
    }

    setDeviceProfile(profileName, showToast = true) {
        const mapping = { lite_tsd: 'turbo', laptop: 'balance', workstation: 'ultra' };
        const preset = Object.hasOwn(mapping, profileName) ? mapping[profileName] : profileName;
        if (!Object.hasOwn(KERNEL_PRESETS, preset)) return;
        this.kernel.applyPreset(preset);
        if (showToast) this.app?._showToast?.(KERNEL_PRESET_LABELS[preset]);
    }

    _applyOptimizationSettings(showToast = false) {
        document.body.classList.toggle('no-animations', !this._kernelState.visual_fx || !this.optAnimations);
        this.app.webos5?.syncControls();
        document.body.classList.toggle('no-backdrop-blur', !this._kernelState.visual_fx || !this.optBackdropBlur);
        document.body.classList.toggle('no-box-shadows', !this._kernelState.visual_fx || !this.optBoxShadows);
        document.body.classList.toggle('turbo-grid-mode', this.optTurboGrid);
        document.body.classList.toggle('touch-mode-active', this.optTouchMode);

        const chkAnim = document.getElementById('chkOptAnimations');
        const chkBlur = document.getElementById('chkOptBackdropBlur');
        const chkShadows = document.getElementById('chkOptBoxShadows');
        const chkTurbo = document.getElementById('chkOptTurboGrid');
        const selFlk = document.getElementById('selectOptFlkAuditMode');
        const chkBattery = document.getElementById('chkOptBatterySaver');
        const chkTouch = document.getElementById('chkOptTouchMode');
        const chkGzip = document.getElementById('chkOptGzipCache');

        if (chkAnim) {
            chkAnim.checked = this._kernelState.visual_fx && this.optAnimations;
            chkAnim.disabled = !this._kernelState.visual_fx;
        }
        if (chkBlur) {
            chkBlur.checked = this._kernelState.visual_fx && this.optBackdropBlur;
            chkBlur.disabled = !this._kernelState.visual_fx;
        }
        if (chkShadows) {
            chkShadows.checked = this._kernelState.visual_fx && this.optBoxShadows;
            chkShadows.disabled = !this._kernelState.visual_fx;
        }
        if (chkTurbo) chkTurbo.checked = this.optTurboGrid;
        if (selFlk) selFlk.value = this.optFlkAuditMode;
        if (chkBattery) chkBattery.checked = this.optBatterySaver;
        if (chkTouch) chkTouch.checked = this.optTouchMode;
        if (chkGzip) chkGzip.checked = this.optGzipCache;

        // Подсветка карточек профилей
        document.querySelectorAll('.btn-device-profile').forEach(btn => {
            const match = btn.getAttribute('data-device-profile') === this.optimizationProfile;
            btn.classList.toggle('border-blue-500', match);
            btn.classList.toggle('border-2', match);
            btn.classList.toggle('border-slate-800', !match);
            const badge = btn.querySelector('.device-badge');
            if (badge) badge.classList.toggle('hidden', !match);
        });

        const activeProfileBadge = document.getElementById('activeOptimizationProfileBadge');
        const profileNames = {
            'lite_tsd': 'Складской ТСД / 2G',
            'laptop': 'Ноутбук / Планшет',
            'workstation': 'Рабочая Станция 4K',
            'zen': KERNEL_PRESET_LABELS.zen,
            'custom': 'Пользовательский'
        };
        if (activeProfileBadge) activeProfileBadge.innerText = profileNames[this.optimizationProfile] || this.optimizationProfile;

        const pulseProfile = document.getElementById('gadgetProfileLabel');
        if (pulseProfile) pulseProfile.innerText = profileNames[this.optimizationProfile] || 'Стандарт';

        if (showToast) {
            this.playSound('click');
            this.app?._showToast?.(`🚀 Профиль оптимизации: ${profileNames[this.optimizationProfile] || this.optimizationProfile}`);
        }
        this._syncHardwarePulse?.();
    }

    _startHardwarePulse() {
        this._pulseRafId = null;
        this._pulseIntervalId = null;

        const updateMetricsOnly = () => {
            const ramLabel = document.getElementById('gadgetRamVal');
            const netLabel = document.getElementById('gadgetNetStatus');
            if (ramLabel) {
                ramLabel.innerText = (window.performance && performance.memory)
                    ? `${(performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1)} МБ`
                    : '38.4 МБ';
            }
            if (netLabel) {
                const online = navigator.onLine !== false;
                const conn = navigator.connection;
                const effectiveType = conn?.effectiveType ? conn.effectiveType.toUpperCase() : '4G';
                netLabel.innerHTML = online
                    ? `<span class="w-2 h-2 rounded-full bg-emerald-500"></span> Online (${effectiveType})`
                    : `<span class="w-2 h-2 rounded-full bg-red-500"></span> Offline`;
                netLabel.className = online
                    ? 'font-mono text-[11px] text-emerald-400 font-semibold flex items-center gap-1'
                    : 'font-mono text-[11px] text-red-400 font-semibold flex items-center gap-1';
            }
        };

        this._syncHardwarePulse = () => {
            const gadget = document.getElementById('desktopGadgetPulse');
            const isVisible = document.body.dataset.pg41Pulse==='on' && this._kernelState.desktop_shell && !this._kernelState.zen_focus && gadget && gadget.style.display !== 'none';
            const canRunRaf = isVisible && !document.hidden && !this.liteModeEnabled && !this.optBatterySaver;

            if (!canRunRaf) {
                if (this._pulseRafId) {
                    cancelAnimationFrame(this._pulseRafId);
                    this._pulseRafId = null;
                }
                if (this._pulseIntervalId) {
                    clearInterval(this._pulseIntervalId);
                    this._pulseIntervalId = null;
                }
                const fpsLabel = document.getElementById('gadgetFpsVal');
                if (fpsLabel && (this.liteModeEnabled || this.optBatterySaver)) {
                    fpsLabel.innerText = 'Eco Mode';
                    fpsLabel.className = 'font-mono font-bold text-amber-400';
                }
                return;
            }

            if (!this._pulseIntervalId) {
                updateMetricsOnly();
                this._pulseIntervalId = setInterval(updateMetricsOnly, 3000);
            }

            if (!this._pulseRafId) {
                let frameCount = 0;
                let lastTime = performance.now();
                const fpsLabel = document.getElementById('gadgetFpsVal');
                const pulseLoop = () => {
                    if (document.body.dataset.pg41Pulse!=='on' || document.hidden || !this._kernelState.desktop_shell || this._kernelState.zen_focus || this.liteModeEnabled || this.optBatterySaver) {
                        this._pulseRafId = null;
                        return;
                    }
                    frameCount++;
                    const now = performance.now();
                    if (now - lastTime >= 1000) {
                        const fps = Math.round((frameCount * 1000) / (now - lastTime));
                        if (fpsLabel) {
                            fpsLabel.innerText = `${fps} FPS`;
                            fpsLabel.className = fps >= 45
                                ? 'font-mono font-bold text-emerald-400'
                                : (fps >= 25 ? 'font-mono font-bold text-amber-400' : 'font-mono font-bold text-red-400');
                        }
                        frameCount = 0;
                        lastTime = now;
                    }
                    this._pulseRafId = requestAnimationFrame(pulseLoop);
                };
                this._pulseRafId = requestAnimationFrame(pulseLoop);
            }
        };

        document.addEventListener('visibilitychange', () => this._syncHardwarePulse());
        this._syncHardwarePulse();
    }

    // =========================================================================
    // 20. ИНТЕРАКТИВНЫЕ ВИДЖЕТЫ РАБОЧЕГО СТОЛА (DESKTOP GADGETS)
    // =========================================================================

    _initDesktopGadgets() {
        const gadgets = ['clock', 'pulse', 'pharma', 'notes'];
        const rightX = Math.max(360, window.innerWidth - 310);
        const gadgetDefaults = {
            clock: { left: rightX - 300, top: 20 },
            pulse: { left: rightX - 30, top: 20 },
            pharma: { left: rightX, top: 180 },
            notes: { left: rightX - 300, top: 180 }
        };
        gadgets.forEach(gName => {
            if (localStorage.getItem(`pharmagate_gadget_pos_${gName}`)) return;
            const el = document.getElementById(`desktopGadget${gName.charAt(0).toUpperCase() + gName.slice(1)}`);
            const pos = gadgetDefaults[gName];
            if (el && pos) {
                el.style.left = `${pos.left}px`;
                el.style.top = `${pos.top}px`;
            }
        });

        // Восстановление позиций и видимости
        gadgets.forEach(gName => {
            const el = document.getElementById(`desktopGadget${gName.charAt(0).toUpperCase() + gName.slice(1)}`);
            const chk = document.getElementById(`chkGadget${gName.charAt(0).toUpperCase() + gName.slice(1)}`);
            const isVisible = localStorage.getItem(`pharmagate_gadget_${gName}`) !== 'false';

            if (el) el.style.display = isVisible ? 'block' : 'none';
            if (chk) chk.checked = isVisible;
            const btnQuick = document.getElementById(`btnQuickGadget${gName.charAt(0).toUpperCase() + gName.slice(1)}`);
            if (btnQuick) {
                btnQuick.className = isVisible
                    ? 'py-1.5 px-2 rounded-lg bg-blue-600/30 text-blue-300 border border-blue-500/40 font-semibold text-center hover:bg-blue-600/50 transition-colors whitespace-nowrap'
                    : 'py-1.5 px-2 rounded-lg bg-slate-800 text-slate-400 border border-slate-700 font-semibold text-center hover:bg-slate-700 transition-colors whitespace-nowrap';
            }

            // Восстановление координат
            const savedPos = localStorage.getItem(`pharmagate_gadget_pos_${gName}`);
            if (savedPos && el) {
                try {
                    const { left, top } = JSON.parse(savedPos);
                    el.style.left = `${left}px`;
                    el.style.top = `${top}px`;
                } catch (e) {}
            }
        });

        // Слушатели чекбоксов в настройках
        gadgets.forEach(gName => {
            const chk = document.getElementById(`chkGadget${gName.charAt(0).toUpperCase() + gName.slice(1)}`);
            if (chk) {
                chk.addEventListener('change', (e) => {
                    this.toggleDesktopGadget(gName, e.target.checked, true);
                });
            }
        });

        // Слушатели кнопок в быстром виджете
        document.getElementById('btnQuickGadgetClock')?.addEventListener('click', () => this.toggleDesktopGadget('clock', undefined, true));
        document.getElementById('btnQuickGadgetPulse')?.addEventListener('click', () => this.toggleDesktopGadget('pulse', undefined, true));
        document.getElementById('btnQuickGadgetPharma')?.addEventListener('click', () => this.toggleDesktopGadget('pharma', undefined, true));
        document.getElementById('btnQuickGadgetNotes')?.addEventListener('click', () => this.toggleDesktopGadget('notes', undefined, true));

        // Кнопки свернуть / закрыть на самих виджетах
        document.querySelectorAll('.desktop-gadget').forEach(gadget => {
            const minBtn = gadget.querySelector('.gadget-btn-min');
            const closeBtn = gadget.querySelector('.gadget-btn-close');
            const content = gadget.querySelector('.gadget-content');
            const gName = gadget.getAttribute('data-gadget');

            if (minBtn && content) {
                minBtn.setAttribute('aria-label','Свернуть виджет');
                minBtn.setAttribute('aria-expanded',String(content.style.display !== 'none'));
                minBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const isMin = content.style.display === 'none';
                    content.style.display = isMin ? 'block' : 'none';
                    minBtn.innerText = isMin ? '−' : '+';
                    minBtn.setAttribute('aria-expanded',String(isMin));
                    minBtn.setAttribute('aria-label',isMin?'Свернуть виджет':'Развернуть виджет');
                    this.playSound('click');
                });
            }

            if (closeBtn && gName) {
                closeBtn.setAttribute('aria-label','Скрыть виджет');
                closeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.toggleDesktopGadget(gName, false, true);
                });
            }

            // Перетаскивание виджета (Drag & Drop)
            const header = gadget.querySelector('.desktop-gadget-header');
            if (header) {
                let isDragging = false;
                let startX = 0, startY = 0, initLeft = 0, initTop = 0;

                header.addEventListener('mousedown', (e) => {
                    if (e.target.closest('button')) return;
                    isDragging = true;
                    startX = e.clientX;
                    startY = e.clientY;
                    if(document.body.classList.contains('pg-studio-shell')) { isDragging=false; return; }
                    initLeft = gadget.offsetLeft;
                    initTop = gadget.offsetTop;
                    gadget.style.zIndex = '50';
                    document.body.style.userSelect = 'none';

                    const onMouseMove = (ev) => {
                        if (!isDragging) return;
                        const dx = ev.clientX - startX;
                        const dy = ev.clientY - startY;
                        const newLeft = Math.max(10, Math.min(window.innerWidth - gadget.offsetWidth - 10, initLeft + dx));
                        const newTop = Math.max(10, Math.min(window.innerHeight - gadget.offsetHeight - 50, initTop + dy));
                        gadget.style.left = `${newLeft}px`;
                        gadget.style.top = `${newTop}px`;
                    };

                    const onMouseUp = () => {
                        if (!isDragging) return;
                        isDragging = false;
                        gadget.style.zIndex = '10';
                        document.body.style.userSelect = '';
                        document.removeEventListener('mousemove', onMouseMove);
                        document.removeEventListener('mouseup', onMouseUp);

                        if (gName) {
                            localStorage.setItem(`pharmagate_gadget_pos_${gName}`, JSON.stringify({
                                left: gadget.offsetLeft,
                                top: gadget.offsetTop
                            }));
                        }
                    };

                    document.addEventListener('mousemove', onMouseMove);
                    document.addEventListener('mouseup', onMouseUp);
                });
            }
        });

        // Сброс позиций всех виджетов
        const resetPositions = () => {
            const defaults = {
                clock: { left: 240, top: 20 },
                pulse: { left: 530, top: 20 },
                pharma: { left: 810, top: 20 },
                notes: { left: 240, top: 180 }
            };
            gadgets.forEach(gName => {
                const el = document.getElementById(`desktopGadget${gName.charAt(0).toUpperCase() + gName.slice(1)}`);
                if (el && defaults[gName]) {
                    el.style.left = `${defaults[gName].left}px`;
                    el.style.top = `${defaults[gName].top}px`;
                    localStorage.setItem(`pharmagate_gadget_pos_${gName}`, JSON.stringify(defaults[gName]));
                }
            });
            this.playSound('click');
            this.app?._showToast?.('🔄 Расположение виджетов сброшено по умолчанию');
        };

        document.getElementById('btnResetGadgetsPos')?.addEventListener('click', resetPositions);

        // Sticky notes автосохранение
        const notesArea = document.getElementById('gadgetStickyNotesText');
        const notesChars = document.getElementById('gadgetNotesChars');
        if (notesArea) {
            let savedNotes='';try{savedNotes=localStorage.getItem('pharmagate_sticky_notes')||'';}catch(e){this.app._showToast('Локальные заметки недоступны: '+e.message);}
            notesArea.value = savedNotes;
            if (notesChars) notesChars.innerText = `${savedNotes.length} симв.`;

            notesArea.addEventListener('input', (e) => {
                const text = e.target.value;
                try{localStorage.setItem('pharmagate_sticky_notes', text);}catch(e){this.app._showToast('Заметка в памяти; сохраните смену: '+e.message);}
                if (notesChars) notesChars.innerText = `${text.length} симв.`;
            });
        }
    }

    toggleDesktopGadget(gadgetName, visible, showToast = true) {
        const el = document.getElementById(`desktopGadget${gadgetName.charAt(0).toUpperCase() + gadgetName.slice(1)}`);
        const chk = document.getElementById(`chkGadget${gadgetName.charAt(0).toUpperCase() + gadgetName.slice(1)}`);
        if (!el) return;

        const isCurrentlyVisible = el.style.display !== 'none';
        const targetVisible = visible !== undefined ? Boolean(visible) : !isCurrentlyVisible;

        el.style.display = targetVisible ? 'block' : 'none';
        if (chk) chk.checked = targetVisible;
        localStorage.setItem(`pharmagate_gadget_${gadgetName}`, String(targetVisible));

        // Обновление кнопок в быстром виджете
        const btnQuick = document.getElementById(`btnQuickGadget${gadgetName.charAt(0).toUpperCase() + gadgetName.slice(1)}`);
        if (btnQuick) {
            if (targetVisible) {
                btnQuick.className = 'py-1.5 px-2 rounded-lg bg-blue-600/30 text-blue-300 border border-blue-500/40 font-semibold text-center hover:bg-blue-600/50 transition-colors whitespace-nowrap';
            } else {
                btnQuick.className = 'py-1.5 px-2 rounded-lg bg-slate-800 text-slate-400 border border-slate-700 font-semibold text-center hover:bg-slate-700 transition-colors whitespace-nowrap';
            }
        }
        this._syncHardwarePulse?.();

        if (showToast) {
            this.playSound('click');
            const gNames = { clock: 'Часы', pulse: 'Hardware Pulse', pharma: 'Сводка накладной', notes: 'Заметки' };
            this.app?._showToast?.(`📱 Виджет «${gNames[gadgetName] || gadgetName}»: ${targetVisible ? 'Включен' : 'Скрыт'}`);
        }
    }
}
