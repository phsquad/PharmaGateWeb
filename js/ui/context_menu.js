export class ContextMenuEngine {
    constructor(app) {
        this.app = app;
        this.menuEl = null;
    }

    init() {
        this.menuEl = document.getElementById('desktopContextMenu');
        if (!this.menuEl) {
            this.menuEl = document.createElement('div');
            this.menuEl.id = 'desktopContextMenu';
            document.body.appendChild(this.menuEl);
        } else if (this.menuEl.parentElement !== document.body) {
            document.body.appendChild(this.menuEl);
        }
        this.menuEl.classList.add('hidden');

        document.addEventListener('contextmenu', (e) => {
            if (e.target.closest('input, textarea, [contenteditable="true"]')) return;

            const iconEl = e.target.closest('.desktop-icon');
            if (iconEl) {
                e.preventDefault();
                e.stopPropagation();
                this.openForIcon(e.clientX, e.clientY, iconEl);
                return;
            }

            const tabRowEl = e.target.closest('#tabulatorGridContainer .tabulator-row');
            if (tabRowEl) {
                e.preventDefault();
                e.stopPropagation();
                const cellEl = e.target.closest('.tabulator-cell');
                this.openForGridRow(e.clientX, e.clientY, tabRowEl, cellEl);
                return;
            }

            if (e.target.closest('#taskbar') || e.target.closest('#osTopBar')) {
                e.preventDefault();
                e.stopPropagation();
                this.openForDock(e.clientX, e.clientY);
                return;
            }

            if (e.target.closest('#desktopArea') &&
                !e.target.closest('.os-window') &&
                !e.target.closest('.desktop-gadget')) {
                e.preventDefault();
                e.stopPropagation();
                this.openForDesktop(e.clientX, e.clientY);
            }
        });

        document.addEventListener('pointerdown', (e) => {
            if (!this.menuEl.classList.contains('hidden') && !this.menuEl.contains(e.target)) this.hide();
        });
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.hide();
        });
    }

    hide() {
        this.menuEl?.classList.add('hidden');
    }

    _showAt(x, y, items) {
        if (!this.menuEl) return;
        this.menuEl.innerHTML = items.map((item, idx) => {
            if (item.separator) return '<div class="ctx-menu-sep"></div>';
            if (item.header) return `<div class="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">${item.header}</div>`;
            return `<button type="button" data-ctx-idx="${idx}" class="${item.danger ? 'ctx-menu-item ctx-danger' : 'ctx-menu-item'}">
                <span class="flex items-center gap-2"><span class="w-4 text-center">${item.icon || ''}</span><span>${item.label}</span></span>
                ${item.shortcut ? `<span class="text-[10px] font-mono text-slate-400">${item.shortcut}</span>` : ''}
            </button>`;
        }).join('');

        this.menuEl.querySelectorAll('button[data-ctx-idx]').forEach(btn => {
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const idx = parseInt(btn.dataset.ctxIdx, 10);
                this.hide();
                this.app.crossPlatform?.playSound('click');
                items[idx]?.action?.();
            });
        });

        this.menuEl.classList.remove('hidden');
        const rect = this.menuEl.getBoundingClientRect();
        const left = Math.max(8, Math.min(window.innerWidth - rect.width - 10, x));
        const top = Math.max(8, Math.min(window.innerHeight - rect.height - 10, y));
        this.menuEl.style.left = `${left}px`;
        this.menuEl.style.top = `${top}px`;
    }

    openForDesktop(x, y) {
        const iconsHidden = document.body.classList.contains('desktop-icons-hidden');
        const lite = this.app.crossPlatform?.liteModeEnabled;
        this._showAt(x, y, [
            { header: 'Рабочий стол PharmaGate' },
            { icon: '📂', label: 'Открыть файл...', shortcut: 'Ctrl+O', action: () => this.app.crossPlatform?.openNativeFileDialog() },
            { icon: '🚀', label: 'Создать накладную', shortcut: 'Ctrl+N', action: () => this.app.openApp('winWizard') },
            { icon: '🏷️', label: 'Создать прайс PRICE.DBF', action: () => this.app.createPriceList() },
            { icon: '🎲', label: 'Демо-накладная (50 позиций)', action: () => this.app.crossPlatform?.generateDemoPharmaInvoice(50) },
            { separator: true },
            { icon: '📐', label: 'Выровнять ярлыки', action: () => this.app.crossPlatform?.arrangeIconsGrid() },
            { icon: iconsHidden ? '👁️' : '🙈', label: iconsHidden ? 'Показать ярлыки' : 'Скрыть ярлыки', action: () => this.app.crossPlatform?.toggleDesktopIcons(iconsHidden) },
            { icon: '📱', label: 'Сбросить позиции виджетов', action: () => document.getElementById('btnResetGadgetsPos')?.click() },
            { separator: true },
            { icon: '🎨', label: 'Персонализация...', action: () => this.app.openSettingsTab('tabPersonalization') },
            { icon: '⚡', label: lite ? 'Выключить Lite Speed' : 'Включить Lite Speed', action: () => this.app.toggleLiteMode() },
            { icon: '⛶', label: 'Полноэкранный режим', shortcut: 'F11', action: () => this.app.toggleFullscreen() },
            { icon: '⚙️', label: 'Параметры системы', action: () => this.app.openApp('winSettings') }
        ]);
    }

    openForIcon(x, y, iconEl) {
        const appId = iconEl.dataset.app;
        const title = iconEl.querySelector('span')?.innerText || 'Приложение';
        this._showAt(x, y, [
            { header: title },
            { icon: '🚀', label: 'Открыть', action: () => this.app.openApp(appId) },
            { icon: '⛶', label: 'Открыть на весь экран', action: () => {
                this.app.openApp(appId);
                if (!document.getElementById(appId)?.classList.contains('maximized')) this.app.maximizeApp(appId);
            }},
            { separator: true },
            { icon: '📐', label: 'Упорядочить ярлыки', action: () => this.app.crossPlatform?.arrangeIconsGrid() },
            { icon: '🔄', label: 'Сбросить позиции', action: () => this.app.crossPlatform?.resetIconsPosition() }
        ]);
    }

    openForDock(x, y) {
        this._showAt(x, y, [
            { header: 'Управление окнами' },
            { icon: '🪟', label: 'Каскад', action: () => this.app.applyWindowStrategy('cascade') },
            { icon: '◫', label: 'Сплит 50/50', action: () => this.app.applyWindowStrategy('split_lr') },
            { icon: '⊞', label: 'Сетка 2×2', action: () => this.app.applyWindowStrategy('grid_2x2') },
            { icon: '🔽', label: 'Свернуть все окна', action: () => document.querySelectorAll('.os-window:not(.minimized)').forEach(w => this.app.minimizeApp(w.id)) },
            { separator: true },
            { icon: '🎛️', label: 'Центр управления', action: () => document.getElementById('btnToggleQuickControlCenter')?.click() },
            { icon: '⚙️', label: 'Настройки Desktop', action: () => this.app.openSettingsTab('tabDesktop') }
        ]);
    }

    openForGridRow(x, y, rowEl, cellEl) {
        const tab = this.app.mainGrid?.tabulator;
        if (!tab) return;
        const rowComp = tab.getRow(rowEl);
        if (!rowComp) return;
        if (!rowComp.isSelected()) {
            tab.deselectRow();
            rowComp.select();
        }

        const rowData = rowComp.getData();
        const cellField = cellEl?.getAttribute('tabulator-field');
        const cellText = cellField ? String(rowData[cellField] ?? '') : '';
        const items = [
            { header: `Строка: ${String(rowData.NAME || rowData.CODEPST || 'Позиция').slice(0, 26)}` }
        ];
        if (cellField) items.push({ icon: '📋', label: `Копировать ячейку (${cellField})`, action: async () => {
            await navigator.clipboard?.writeText(cellText).catch(() => {});
            this.app._showToast(`📋 Скопировано: ${cellText.slice(0, 40)}`);
        }});
        items.push(
            { icon: '📄', label: 'Копировать выделенное (TSV)', action: () => this.app.mainGrid.copySelectionToClipboard() },
            { separator: true },
            { icon: '➕', label: 'Добавить пустую строку', action: () => this.app.mainGrid.addRow() },
            { icon: '🧬', label: 'Дублировать строку', action: () => this.app.mainGrid.addRow({ ...rowData }) }
        );
        if (this.app.driver?.id === 'nakl') {
            items.push(
                { separator: true },
                { icon: '🏷️', label: 'Установить НДС 10%', action: () => { this.app.mainGrid.applyVatToSelection(10); this.app._revalidateDocument(true); } },
                { icon: '🏷️', label: 'Установить НДС 0%', action: () => { this.app.mainGrid.applyVatToSelection(0); this.app._revalidateDocument(true); } },
                { icon: '⚡', label: 'Авто-ремонт ФЛК', shortcut: 'F5', action: () => this.app._revalidateDocument(true) }
            );
        }
        items.push({ separator: true }, { icon: '🗑️', label: 'Удалить выбранные строки', danger: true, action: () => {
            const removed = this.app.mainGrid.deleteSelectedRows();
            if (removed > 0) this.app._showToast(`🗑️ Удалено строк: ${removed} (Ctrl+Z для отмены)`);
        }});
        this._showAt(x, y, items);
    }
}
