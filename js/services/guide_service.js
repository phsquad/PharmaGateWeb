import { GuideQuests } from "../ui/guide_quests.js";
import { guideContent } from "./guide_content.js";
import { guideSandbox } from "./guide_sandbox.js";
/**
 * js/services/guide_service.js
 * Интерактивный гид и пошаговое руководство пользователя PharmaGate EDI Studio 2026.
 * Bilingual: Russian / English.
 * 
 * Включает:
 * - 10 подробных иллюстрированных модулей пошагового обучения
 * - Интерактивную песочницу (Live EDI Sandbox): ФЛК-валидатор, калькулятор ЖНВЛП, сканер DataMatrix, конвертер кодировок
 * - Шпаргалку оператора (Cheat sheet): спецификации DBF, ставки НДС, статусы, горячие клавиши
 * - Интерактивный FAQ с поиском и аккордеоном
 * - Кликабельную навигацию: переходы между шагами, быстрый запуск функций в окнах WebOS
 * - Сохранение прогресса изучения и выбранного языка в localStorage
 */

export class GuideService {
    constructor(app) {
        this.app = app;
        this.quests = new GuideQuests(app);
        this.lang = localStorage.getItem('pharmagate_guide_lang') || 'ru';
        this.activeTab = 'tutorial'; // 'tutorial' | 'sandbox' | 'cheatsheet' | 'faq'
        this.currentStepIndex = 0;
        this.searchQuery = '';
        this.activeCategory = 'all';
        this.completedSteps = JSON.parse(localStorage.getItem('pharmagate_guide_completed') || '[]');
        this.faqQuery = '';
        this.openFaqId = null;

        // Инициализация симуляторов песочницы
        this.sandboxState = {
            flkRow: {
                name: 'Амоксициллин 500мг №20 капс.',
                producer: 'Фармстандарт-Лексредства',
                series: '40822',
                expDate: '2027-04-01',
                barcode: '460166900123', // Намеренно неверная длина или чек-сумма для демонстрации
                qnt: 10,
                price: 185.50,
                sumStr: 1800.00, // Намеренное расхождение: должно быть 1855.00
                vat: 10,
                isJnvlp: true,
                regPrice: 195.00,
                gtd: '10130010/220524/001' // Неполный номер ГТД
            },
            flkFixed: false,
            flkIssues: [],
            jnvlpCalc: {
                prodPrice: 150.00,
                region: 'msk',
                type: 'wholesale',
                vatRate: 10,
                resMarkupPct: 15,
                resMaxPrice: 172.50,
                resWithVat: 189.75
            },
            dataMatrixRaw: '0104601669001234215ABC12391FFD092dGVzdGNyeXB0bzEyMzQ1Njc4OQ==',
            dataMatrixParsed: null,
            encodingSample: 'DOS_CP866'
        };

        this._initStepDefinitions();
    }

    _initStepDefinitions() { return guideContent._initStepDefinitions.apply(this, arguments); }

    setLanguage(lang) {
        if (lang !== 'ru' && lang !== 'en') return;
        this.lang = lang;
        localStorage.setItem('pharmagate_guide_lang', lang);
        this.render();
        this.app._showToast?.(
            lang === 'ru' ? '🇷🇺 Язык гида переключен на русский' : '🇬🇧 Guide language switched to English'
        );
    }

    switchTab(tabId) {
        this.activeTab = tabId;
        this.render();
    }

    selectStep(index) {
        if (index < 0 || index >= this.steps.length) return;
        this.currentStepIndex = index;
        this.renderTutorialStep();
        this.app.crossPlatform?.playSound('click');
    }

    toggleStepCompletion(stepId) {
        const idx = this.completedSteps.indexOf(stepId);
        if (idx === -1) {
            this.completedSteps.push(stepId);
            this.app.crossPlatform?.playSound('success');
        } else {
            this.completedSteps.splice(idx, 1);
            this.app.crossPlatform?.playSound('click');
        }
        localStorage.setItem('pharmagate_guide_completed', JSON.stringify(this.completedSteps));
        this.render();
    }

    render() {
        const win = document.getElementById('winGuide');
        if (!win) return;

        // Обновление заголовка окна и языкового переключателя
        const titleEl = document.getElementById('guideWinTitle');
        if (titleEl) {
            titleEl.textContent = this.lang === 'ru' 
                ? 'Дружелюбный гид 2.0' 
                : 'Friendly Guide 2.0';
        }

        const btnRu = document.getElementById('btnGuideLangRu');
        const btnEn = document.getElementById('btnGuideLangEn');
        if (btnRu) {
            btnRu.className = this.lang === 'ru'
                ? 'px-2 py-0.5 rounded text-white bg-blue-600 transition-colors cursor-pointer'
                : 'px-2 py-0.5 rounded text-slate-400 hover:text-white transition-colors cursor-pointer';
        }
        if (btnEn) {
            btnEn.className = this.lang === 'en'
                ? 'px-2 py-0.5 rounded text-white bg-blue-600 transition-colors cursor-pointer'
                : 'px-2 py-0.5 rounded text-slate-400 hover:text-white transition-colors cursor-pointer';
        }

        // Обновление текста на вкладках тулбара
        const lblTut = document.querySelector('.guide-label-tab-tut');
        const lblSand = document.querySelector('.guide-label-tab-sand');
        const lblCheat = document.querySelector('.guide-label-tab-cheat');
        const lblFaq = document.querySelector('.guide-label-tab-faq');
        if (lblTut) lblTut.textContent = this.lang === 'ru' ? 'Пошаговый гид' : 'Step-by-Step Tutorial';
        if (lblSand) lblSand.textContent = this.lang === 'ru' ? 'Песочница EDI' : 'Live Sandbox';
        if (lblCheat) lblCheat.textContent = this.lang === 'ru' ? 'Шпаргалка' : 'Cheat Sheet';
        if (lblFaq) lblFaq.textContent = this.lang === 'ru' ? 'Вопросы и ответы (FAQ)' : 'FAQ & Help';

        // Обновление прогресс-бейджа
        const badgeEl = document.getElementById('guideProgressBadge');
        const completedCount = this.completedSteps.length;
        const pct = Math.round((completedCount / this.steps.length) * 100);
        if (badgeEl) {
            badgeEl.textContent = this.lang === 'ru'
                ? `${completedCount} / ${this.steps.length} пройдено (${pct}%)`
                : `${completedCount} / ${this.steps.length} completed (${pct}%)`;
        }

        const pctSidebar = document.getElementById('guideSidebarPct');
        const barSidebar = document.getElementById('guideSidebarBar');
        if (pctSidebar) pctSidebar.textContent = `${pct}%`;
        if (barSidebar) barSidebar.style.width = `${pct}%`;

        // Обновление кнопок вкладок
        const navContainer = document.getElementById('guideNavTabs');
        if (navContainer) {
            navContainer.querySelectorAll('.guide-tab-btn').forEach(btn => {
                const tab = btn.getAttribute('data-tab');
                if (tab === this.activeTab) {
                    btn.className = 'guide-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white shadow-sm border border-blue-500 cursor-pointer';
                } else {
                    btn.className = 'guide-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800/80 border border-transparent cursor-pointer';
                }
            });
        }

        // Скрытие / показ панелей
        const pTutorial = document.getElementById('guidePanelTutorial');
        const pSandbox = document.getElementById('guidePanelSandbox');
        const pCheatsheet = document.getElementById('guidePanelCheatsheet');
        const pFaq = document.getElementById('guidePanelFaq');

        if (pTutorial) pTutorial.classList.toggle('hidden', this.activeTab !== 'tutorial');
        if (pSandbox) pSandbox.classList.toggle('hidden', this.activeTab !== 'sandbox');
        if (pCheatsheet) pCheatsheet.classList.toggle('hidden', this.activeTab !== 'cheatsheet');
        if (pFaq) pFaq.classList.toggle('hidden', this.activeTab !== 'faq');

        if (this.activeTab === 'tutorial') {
            this.renderTutorialList();
            this.renderTutorialStep();
            if(pTutorial)this.quests.render(pTutorial,this.lang);
        } else if (this.activeTab === 'sandbox') {
            this.renderSandbox();
        } else if (this.activeTab === 'cheatsheet') {
            this.renderCheatsheet();
        } else if (this.activeTab === 'faq') {
            this.renderFaq();
        }
    }

    renderTutorialList() {
        const listEl = document.getElementById('guideStepList');
        if (!listEl) return;

        const q = this.searchQuery.trim().toLowerCase();
        const filtered = this.steps.map((st, i) => ({ step: st, originalIndex: i })).filter(item => {
            if (this.activeCategory !== 'all' && item.step.category !== this.activeCategory) return false;
            if (!q) return true;
            const t = item.step.title[this.lang].toLowerCase();
            const s = item.step.subtitle[this.lang].toLowerCase();
            return t.includes(q) || s.includes(q);
        });

        if (filtered.length === 0) {
            listEl.innerHTML = `
                <div class="p-4 text-center text-xs text-slate-500">
                    ${this.lang === 'ru' ? 'Темы не найдены' : 'No topics found'}
                </div>
            `;
            return;
        }

        listEl.innerHTML = filtered.map(item => {
            const isSelected = item.originalIndex === this.currentStepIndex;
            const isDone = this.completedSteps.includes(item.step.id);
            const activeClass = isSelected 
                ? 'bg-blue-600/20 text-white border-blue-500/60 shadow-sm' 
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border-slate-800/60';

            return `
                <button onclick="window.PharmaGate.guideService.selectStep(${item.originalIndex})"
                        class="w-full p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2.5 cursor-pointer ${activeClass}">
                    <div class="flex items-center gap-2 min-w-0">
                        <span class="text-base shrink-0">${item.step.icon}</span>
                        <div class="min-w-0">
                            <div class="font-semibold text-xs truncate leading-snug ${isSelected ? 'text-white' : 'text-slate-200'}">
                                ${item.step.title[this.lang]}
                            </div>
                            <div class="text-[10px] text-slate-400 truncate">
                                ${item.step.time}
                            </div>
                        </div>
                    </div>
                    <div onclick="event.stopPropagation(); window.PharmaGate.guideService.toggleStepCompletion('${item.step.id}')" 
                         class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${isDone ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-slate-700 bg-slate-900/80 text-transparent hover:border-slate-500'}"
                         title="${this.lang === 'ru' ? 'Отметить как пройденное' : 'Mark as completed'}">
                        ✓
                    </div>
                </button>
            `;
        }).join('');
    }

    renderTutorialStep() {
        const step = this.steps[this.currentStepIndex];
        const container = document.getElementById('guideStepContentContainer');
        if (!container || !step) return;

        const isDone = this.completedSteps.includes(step.id);
        const hasPrev = this.currentStepIndex > 0;
        const hasNext = this.currentStepIndex < this.steps.length - 1;

        container.innerHTML = `
            <div class="space-y-4 max-w-3xl">
                <!-- Заголовок шага -->
                <div class="border-b border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                        <div class="text-[11px] font-mono text-blue-400 uppercase tracking-wider mb-0.5">
                            ${this.lang === 'ru' ? `Шаг ${this.currentStepIndex + 1} из ${this.steps.length}` : `Step ${this.currentStepIndex + 1} of ${this.steps.length}`} · ${step.time}
                        </div>
                        <h2 class="text-lg font-bold text-white flex items-center gap-2">
                            <span>${step.icon}</span>
                            <span>${step.title[this.lang]}</span>
                        </h2>
                        <p class="text-xs text-slate-400 mt-0.5">${step.subtitle[this.lang]}</p>
                    </div>

                    <button onclick="window.PharmaGate.guideService.toggleStepCompletion('${step.id}')"
                            class="px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto ${isDone ? 'bg-emerald-600/20 text-emerald-400 border-emerald-500/50' : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'}">
                        <span>${isDone ? '✓' : '○'}</span>
                        <span>${isDone ? (this.lang === 'ru' ? 'Пройдено' : 'Completed') : (this.lang === 'ru' ? 'Отметить пройденным' : 'Mark as complete')}</span>
                    </button>
                </div>

                <!-- Быстрое интерактивное действие ("Попробуйте прямо сейчас") -->
                ${step.action ? `
                    <div class="p-3 bg-gradient-to-r from-blue-900/30 to-indigo-900/30 rounded-xl border border-blue-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div class="text-xs">
                            <div class="font-bold text-blue-300 flex items-center gap-1.5">
                                <span>⚡</span> ${this.lang === 'ru' ? 'Интерактивное действие шага:' : 'Interactive step action:'}
                            </div>
                            <div class="text-slate-300 text-[11px]">${this.lang === 'ru' ? 'Нажмите кнопку для мгновенного выполнения в системе' : 'Click to immediately test this feature in the system'}</div>
                        </div>
                        <button id="btnGuideActionTrigger" 
                                class="px-3 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md shadow-blue-600/30 shrink-0">
                            ${step.action.btnText[this.lang]}
                        </button>
                    </div>
                ` : ''}

                <!-- Основной обучающий контент -->
                <div class="guide-prose">
                    ${step.content[this.lang]}
                </div>

                <!-- Экспертная подсказка -->
                ${step.proTip ? `
                    <div class="p-3 bg-slate-900/90 rounded-xl border border-slate-800 text-xs text-slate-300 leading-relaxed">
                        ${step.proTip[this.lang]}
                    </div>
                ` : ''}

                <!-- Навигационные кнопки Вперед / Назад -->
                <div class="pt-4 border-t border-slate-800 flex items-center justify-between">
                    <button onclick="window.PharmaGate.guideService.selectStep(${this.currentStepIndex - 1})"
                            ${!hasPrev ? 'disabled' : ''}
                            class="px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 transition-colors ${hasPrev ? 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700 cursor-pointer' : 'opacity-40 text-slate-500 border-slate-800 cursor-not-allowed'}">
                        <span>←</span>
                        <span>${this.lang === 'ru' ? 'Предыдущий шаг' : 'Previous Step'}</span>
                    </button>

                    <div class="text-[11px] text-slate-500 font-mono">
                        ${this.currentStepIndex + 1} / ${this.steps.length}
                    </div>

                    <button onclick="window.PharmaGate.guideService.selectStep(${this.currentStepIndex + 1})"
                            ${!hasNext ? 'disabled' : ''}
                            class="px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 transition-colors ${hasNext ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500 cursor-pointer shadow-md shadow-blue-600/30' : 'opacity-40 text-slate-500 border-slate-800 cursor-not-allowed'}">
                        <span>${this.lang === 'ru' ? 'Следующий шаг' : 'Next Step'}</span>
                        <span>→</span>
                    </button>
                </div>
            </div>
        `;

        // Привязка клика к действию шага
        const actionBtn = document.getElementById('btnGuideActionTrigger');
        if (actionBtn && step.action?.handler) {
            actionBtn.addEventListener('click', () => {
                step.action.handler(this.app, this);
            });
        }
    }

    renderSandbox() { return guideSandbox.renderSandbox.apply(this, arguments); }

    renderCheatsheet() {
        const container = document.getElementById('guideCheatsheetContainer');
        if (!container) return;

        const isRu = this.lang === 'ru';

        container.innerHTML = `
            <div class="space-y-6 max-w-4xl">
                <!-- Заголовок шпаргалки -->
                <div class="p-3.5 bg-[#090d16] rounded-xl border border-slate-800">
                    <h3 class="text-sm font-bold text-white flex items-center gap-2">
                        <span>⚡</span>
                        <span>${isRu ? 'Оперативная шпаргалка фармацевта и оператора EDI' : 'Operator Cheat Sheet: Formats, DBF Fields & Tax Codes'}</span>
                    </h3>
                    <p class="text-xs text-slate-400 mt-1">
                        ${isRu 
                            ? 'Справочная таблица основных полей таблиц DBF, правил применения ставок НДС и системных горячих клавиш.' 
                            : 'Quick reference guide of dBase schema column names, Russian VAT taxation tiers, and keyboard shortcuts.'}
                    </p>
                </div>

                <!-- 1. Спецификация стандартных колонок DBF накладной -->
                <div class="p-4 bg-[#090d16] rounded-xl border border-slate-800 space-y-2.5">
                    <div class="font-bold text-xs text-white flex items-center gap-2">
                        <span>📋</span>
                        <span>${isRu ? 'Стандартные поля DBF накладной (dBase III / FoxPro)' : 'Standard DBF Invoice Schema Fields'}</span>
                    </div>

                    <div class="overflow-x-auto border border-slate-800 rounded-lg">
                        <table class="w-full text-left text-xs">
                            <thead class="bg-slate-900 text-[10px] uppercase font-mono text-slate-400">
                                <tr>
                                    <th class="p-2">Поле DBF</th>
                                    <th class="p-2">Тип</th>
                                    <th class="p-2">${isRu ? 'Назначение' : 'Purpose'}</th>
                                    <th class="p-2">${isRu ? 'Правило ФЛК' : 'FLC Rule'}</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-800 font-mono text-[11px] text-slate-300">
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">NAME</td>
                                    <td class="p-2 text-slate-400">C (120)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Торговое наименование препарата' : 'Commercial medicine brand name'}</td>
                                    <td class="p-2 font-sans text-emerald-400">${isRu ? 'Обязательное (NOT NULL)' : 'Mandatory (NOT NULL)'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">PROIZV</td>
                                    <td class="p-2 text-slate-400">C (80)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Завод-производитель и страна' : 'Manufacturer and manufacturing country'}</td>
                                    <td class="p-2 font-sans text-slate-400">${isRu ? 'Рекомендуемое' : 'Recommended'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">BARCODE</td>
                                    <td class="p-2 text-slate-400">C (13)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Штрихкод потребительской упаковки EAN-13' : 'Package EAN-13 barcode'}</td>
                                    <td class="p-2 font-sans text-amber-400">${isRu ? 'Контрольный разряд Modulo-10' : 'Modulo-10 Checksum'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">SERIA</td>
                                    <td class="p-2 text-slate-400">C (20)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Производственная серия партии' : 'Production lot / batch series'}</td>
                                    <td class="p-2 font-sans text-emerald-400">${isRu ? 'Обязательное' : 'Mandatory'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">EXP_DATE</td>
                                    <td class="p-2 text-slate-400">D (8)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Срок годности препарата (ГГГГММДД)' : 'Expiration date (YYYYMMDD)'}</td>
                                    <td class="p-2 font-sans text-amber-400">${isRu ? 'Остаточный срок > 180 дней' : 'Remaining shelf life > 180 d'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">PRICE2</td>
                                    <td class="p-2 text-slate-400">N (12, 2)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Оптовая цена поставщика без НДС' : 'Distributor price w/o VAT'}</td>
                                    <td class="p-2 font-sans text-emerald-400">${isRu ? 'Положительное число > 0' : 'Positive number > 0'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">QNT</td>
                                    <td class="p-2 text-slate-400">N (10, 0)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Количество упаковок' : 'Package quantity'}</td>
                                    <td class="p-2 font-sans text-emerald-400">${isRu ? 'Целое число > 0' : 'Integer > 0'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">SUMSTR</td>
                                    <td class="p-2 text-slate-400">N (14, 2)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Сумма строки (QNT * PRICE2)' : 'Row line total'}</td>
                                    <td class="p-2 font-sans text-rose-400">${isRu ? 'Строго равен QNT * PRICE2' : 'Must strictly match product'}</td>
                                </tr>
                                <tr>
                                    <td class="p-2 text-blue-400 font-bold">NDS</td>
                                    <td class="p-2 text-slate-400">N (4, 1)</td>
                                    <td class="p-2 font-sans">${isRu ? 'Ставка НДС (0%, 10%, 20%)' : 'VAT rate (0%, 10%, 20%)'}</td>
                                    <td class="p-2 font-sans text-emerald-400">${isRu ? 'Только 0, 10, 20' : 'Strictly 0, 10, 20'}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- 2. Ставки НДС и формулы -->
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div class="p-3 bg-[#090d16] rounded-xl border border-slate-800">
                        <div class="text-xs font-bold text-emerald-400 mb-1">Ставка НДС 10% (Льготная)</div>
                        <p class="text-[11px] text-slate-400 leading-tight">Применяется к лекарственным средствам из перечня Правительства РФ (ст. 164 НК РФ).</p>
                    </div>
                    <div class="p-3 bg-[#090d16] rounded-xl border border-slate-800">
                        <div class="text-xs font-bold text-blue-400 mb-1">Ставка НДС 20% (Базовая)</div>
                        <p class="text-[11px] text-slate-400 leading-tight">Применяется к БАДам, лечебной косметике, средствам гигиены и сопутствующим товарам.</p>
                    </div>
                    <div class="p-3 bg-[#090d16] rounded-xl border border-slate-800">
                        <div class="text-xs font-bold text-purple-400 mb-1">Ставка НДС 0% (Освобождение)</div>
                        <p class="text-[11px] text-slate-400 leading-tight">Применяется к важнейшим медицинским изделиям по списку Минпромторга при наличии РУ.</p>
                    </div>
                </div>

                <!-- 3. Живые горячие клавиши системы -->
                <div class="p-4 bg-[#090d16] rounded-xl border border-slate-800 space-y-3">
                    <div class="flex items-center justify-between">
                        <div class="font-bold text-xs text-white">${isRu ? '⌨️ Актуальные горячие клавиши:' : '⌨️ Active System Hotkeys:'}</div>
                        <button onclick="window.PharmaGate.openSettingsTab('tabShortcuts')" class="text-[11px] text-blue-400 hover:text-blue-300 underline cursor-pointer">${isRu ? 'Настроить →' : 'Customize →'}</button>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        ${(this.app.shortcuts ? this.app.shortcuts.getAll() : []).map(sc => `
                            <div class="p-2.5 bg-[#030712] rounded-lg border border-slate-800 flex items-start justify-between gap-2.5">
                                <div class="min-w-0">
                                    <div class="font-semibold text-slate-200 text-[11px]">${sc.title}</div>
                                    <div class="text-[10px] text-slate-400 mt-0.5 leading-snug">${sc.why}</div>
                                </div>
                                <span class="font-mono text-blue-400 font-bold text-[10px] px-2 py-1 rounded bg-slate-900 border border-slate-700 shrink-0">${sc.formatted}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
        `;
    }

    renderFaq() {
        const container = document.getElementById('guideFaqContainer');
        if (!container) return;

        const isRu = this.lang === 'ru';
        const q = this.faqQuery.trim().toLowerCase();

        const filtered = this.faqItems.filter(item => {
            if (!q) return true;
            const question = item.q[this.lang].toLowerCase();
            const answer = item.a[this.lang].toLowerCase();
            return question.includes(q) || answer.includes(q);
        });

        container.innerHTML = `
            <div class="space-y-4 max-w-3xl">
                <!-- Поиск по FAQ -->
                <div class="flex items-center gap-2">
                    <input type="text" id="guideFaqSearchInput" value="${this.faqQuery}" 
                           placeholder="${isRu ? '🔍 Поиск по вопросам и ответам (НДС, кодировка, кракозябры, Диадок)...' : '🔍 Search FAQ topics...'}"
                           class="flex-1 bg-[#090d16] border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500">
                </div>

                <!-- Список вопросов-аккордеонов -->
                <div class="space-y-2">
                    ${filtered.length === 0 ? `
                        <div class="p-6 text-center text-xs text-slate-500 bg-[#090d16] rounded-xl border border-slate-800">
                            ${isRu ? 'По вашему запросу вопросов не найдено' : 'No matching questions found'}
                        </div>
                    ` : filtered.map(item => {
                        const isOpen = this.openFaqId === item.id;
                        return `
                            <div class="border border-slate-800/80 rounded-xl overflow-hidden bg-[#090d16] transition-colors">
                                <button onclick="window.PharmaGate.guideService.toggleFaq('${item.id}')"
                                        class="w-full px-4 py-3 text-left font-semibold text-xs flex items-center justify-between gap-3 text-slate-200 hover:text-white cursor-pointer">
                                    <span class="flex items-center gap-2">
                                        <span class="text-blue-400">❓</span>
                                        <span>${item.q[this.lang]}</span>
                                    </span>
                                    <span class="text-slate-500 font-mono text-sm shrink-0">${isOpen ? '▲' : '▼'}</span>
                                </button>
                                ${isOpen ? `
                                    <div class="px-4 pb-3.5 pt-1 text-xs text-slate-300 leading-relaxed border-t border-slate-800/60 bg-[#060a12]">
                                        ${item.a[this.lang]}
                                    </div>
                                ` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        document.getElementById('guideFaqSearchInput')?.addEventListener('input', (e) => {
            this.faqQuery = e.target.value;
            this.renderFaq();
        });
    }

    toggleFaq(faqId) {
        this.openFaqId = this.openFaqId === faqId ? null : faqId;
        this.renderFaq();
    }
}
