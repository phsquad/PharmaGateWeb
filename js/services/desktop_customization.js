

export const desktopActions = {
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
    },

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
    },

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
    },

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
    },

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
    },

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
    },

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
    },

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
    },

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
    },

    resetIconsPosition() {
        localStorage.removeItem('pharmagate_icons_pos_v2');
        localStorage.removeItem('pharmagate_icons_custom');
        this.arrangeIconsGrid(true);
    }
};
