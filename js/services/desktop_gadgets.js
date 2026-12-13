

export const gadgetActions = {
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
    },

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
};
