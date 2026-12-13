

export const guideSandbox = {
    renderSandbox() {
        const container = document.getElementById('guideSandboxContainer');
        if (!container) return;

        const isRu = this.lang === 'ru';
        const flk = this.sandboxState.flkRow;
        const flkFixed = this.sandboxState.flkFixed;
        const jnvlp = this.sandboxState.jnvlpCalc;

        container.innerHTML = `
            <div class="space-y-6 max-w-4xl">
                <!-- Описание песочницы -->
                <div class="p-3.5 bg-[#090d16] rounded-xl border border-slate-800">
                    <h3 class="text-sm font-bold text-white flex items-center gap-2">
                        <span>🧪</span>
                        <span>${isRu ? 'Интерактивная песочница и симуляторы PharmaGate' : 'PharmaGate Interactive Live Sandbox & Simulators'}</span>
                    </h3>
                    <p class="text-xs text-slate-400 mt-1">
                        ${isRu 
                            ? 'Протестируйте алгоритмы валидации ФЛК, калькулятор ЖНВЛП и разбор кодов маркировки прямо здесь без изменения боевых документов.' 
                            : 'Test FLC validation algorithms, VED margin formulas, and DataMatrix scanning right here without modifying production documents.'}
                    </p>
                </div>

                <!-- Симулятор 1: Валидатор ФЛК и 1-Click Ремонт -->
                <div class="p-4 bg-[#090d16] rounded-xl border border-slate-800 space-y-3">
                    <div class="flex items-center justify-between">
                        <div class="font-bold text-xs text-white flex items-center gap-2">
                            <span>🛡️</span>
                            <span>${isRu ? 'Симулятор 1: Проверка и авто-ремонт строки накладной' : 'Simulator 1: FLC Row Inspection & Auto-Repair'}</span>
                        </div>
                        <span class="px-2 py-0.5 rounded text-[10px] font-mono border ${flkFixed ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}">
                            ${flkFixed ? (isRu ? '✓ 100% ФЛК Пройдено' : '✓ 100% FLC Compliant') : (isRu ? '⚠️ Обнаружено 3 ошибки ФЛК' : '⚠️ 3 FLC Issues Found')}
                        </span>
                    </div>

                    <!-- Таблица симулируемой строки -->
                    <div class="overflow-x-auto border border-slate-800 rounded-lg">
                        <table class="w-full text-left text-xs text-slate-200">
                            <thead class="bg-slate-900/90 text-[10px] uppercase font-mono text-slate-400">
                                <tr>
                                    <th class="p-2">Товар</th>
                                    <th class="p-2">Штрихкод</th>
                                    <th class="p-2 text-right">Кол-во</th>
                                    <th class="p-2 text-right">Цена</th>
                                    <th class="p-2 text-right">Сумма строки</th>
                                    <th class="p-2 text-center">ГТД / РУ</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-800 bg-[#030712]">
                                <tr>
                                    <td class="p-2 font-medium">${flk.name}</td>
                                    <td class="p-2 font-mono ${!flkFixed ? 'text-rose-400 bg-rose-950/20 font-bold' : 'text-emerald-400'}">${flk.barcode}</td>
                                    <td class="p-2 text-right font-mono">${flk.qnt}</td>
                                    <td class="p-2 text-right font-mono">${flk.price.toFixed(2)} ₽</td>
                                    <td class="p-2 text-right font-mono ${!flkFixed ? 'text-rose-400 bg-rose-950/20 font-bold' : 'text-emerald-400 font-bold'}">${flk.sumStr.toFixed(2)} ₽</td>
                                    <td class="p-2 text-center font-mono ${!flkFixed ? 'text-amber-400 bg-amber-950/20' : 'text-slate-300'}">${flk.gtd}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <!-- Список ошибок или подтверждение -->
                    <div class="text-xs">
                        ${!flkFixed ? `
                            <div class="p-2.5 bg-rose-950/20 rounded-lg border border-rose-500/30 space-y-1 text-[11px] text-rose-300">
                                <div>• <b>Ошибка расчета:</b> Сумма строки 1800.00 ₽ не равна QNT (10) * PRICE (185.50) = 1855.00 ₽ (расхождение 55.00 ₽).</div>
                                <div>• <b>Невалидный EAN-13:</b> Штрихкод ${flk.barcode} содержит всего 12 цифр вместо 13.</div>
                                <div>• <b>Неполный номер ГТД:</b> Номер таможенной декларации не соответствует маске ФТС РФ.</div>
                            </div>
                        ` : `
                            <div class="p-2.5 bg-emerald-950/20 rounded-lg border border-emerald-500/30 space-y-1 text-[11px] text-emerald-300">
                                <div>✓ <b>Сумма сбалансирована:</b> 10 * 185.50 = 1855.00 ₽.</div>
                                <div>✓ <b>Штрихкод нормализован:</b> Дополнен валидный контрольный разряд GS1 Modulo-10 (4601669001235).</div>
                                <div>✓ <b>ГТД исправлен:</b> Подставлен зарегистрированный номер РУ Минздрава РФ.</div>
                            </div>
                        `}
                    </div>

                    <div class="flex items-center gap-2 pt-1">
                        <button id="btnSandboxAutoRepair" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer shadow-md shadow-emerald-600/30">
                            <span>⚡</span> ${isRu ? 'Выполнить Авто-Ремонт 1-Click' : 'Execute 1-Click Auto-Repair'}
                        </button>
                        <button id="btnSandboxResetFlk" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs cursor-pointer">
                            <span>🔄</span> ${isRu ? 'Сбросить в исходное состояние' : 'Reset Sample'}
                        </button>
                    </div>
                </div>

                <!-- Симулятор 2: Калькулятор ЖНВЛП -->
                <div class="p-4 bg-[#090d16] rounded-xl border border-slate-800 space-y-3">
                    <div class="font-bold text-xs text-white flex items-center gap-2">
                        <span>💊</span>
                        <span>${isRu ? 'Симулятор 2: Калькулятор предельных надбавок ЖНВЛП (ПП РФ №865)' : 'Simulator 2: VED Margin & Price Cap Calculator'}</span>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                            <label class="text-[11px] text-slate-400 block mb-1">${isRu ? 'Цена производителя (без НДС):' : 'Manufacturer Price (w/o VAT):'}</label>
                            <input type="number" id="sandboxJnvlpPrice" value="${jnvlp.prodPrice}" class="w-full bg-[#030712] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono">
                        </div>
                        <div>
                            <label class="text-[11px] text-slate-400 block mb-1">${isRu ? 'Субъект РФ:' : 'Russian Region:'}</label>
                            <select id="sandboxJnvlpRegion" class="w-full bg-[#030712] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white">
                                <option value="msk">г. Москва (15% опт / 28% розн)</option>
                                <option value="mo">Московская область (14% опт / 26% розн)</option>
                                <option value="spb">г. Санкт-Петербург (13% опт / 25% розн)</option>
                                <option value="nsk">Новосибирская обл. (16% опт / 29% розн)</option>
                            </select>
                        </div>
                        <div>
                            <label class="text-[11px] text-slate-400 block mb-1">${isRu ? 'Тип надбавки:' : 'Margin Type:'}</label>
                            <select id="sandboxJnvlpType" class="w-full bg-[#030712] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white">
                                <option value="wholesale">Оптовая надбавка (дистрибьютор)</option>
                                <option value="retail">Розничная надбавка (аптека)</option>
                            </select>
                        </div>
                    </div>

                    <div class="p-3 bg-[#030712] rounded-xl border border-slate-800 grid grid-cols-3 gap-2 text-center text-xs">
                        <div>
                            <div class="text-[10px] text-slate-400">${isRu ? 'Предельная надбавка:' : 'Max Legal Margin:'}</div>
                            <div id="sandboxJnvlpMarkupVal" class="text-sm font-bold text-purple-400 font-mono">${jnvlp.resMarkupPct}%</div>
                        </div>
                        <div>
                            <div class="text-[10px] text-slate-400">${isRu ? 'Макс. цена без НДС:' : 'Max Price w/o VAT:'}</div>
                            <div id="sandboxJnvlpMaxVal" class="text-sm font-bold text-white font-mono">${jnvlp.resMaxPrice.toFixed(2)} ₽</div>
                        </div>
                        <div>
                            <div class="text-[10px] text-slate-400">${isRu ? 'Итого с НДС 10%:' : 'Total with 10% VAT:'}</div>
                            <div id="sandboxJnvlpTotalVal" class="text-sm font-bold text-emerald-400 font-mono">${jnvlp.resWithVat.toFixed(2)} ₽</div>
                        </div>
                    </div>
                </div>

                <!-- Симулятор 3: Парсер маркировки GS1 DataMatrix (Честный ЗНАК) -->
                <div class="p-4 bg-[#090d16] rounded-xl border border-slate-800 space-y-3">
                    <div class="font-bold text-xs text-white flex items-center gap-2">
                        <span>📦</span>
                        <span>${isRu ? 'Симулятор 3: Сканер и парсер маркировки GS1 DataMatrix' : 'Simulator 3: GS1 DataMatrix Scanner & Parser'}</span>
                    </div>

                    <div>
                        <label class="text-[11px] text-slate-400 block mb-1">${isRu ? 'Строка со сканера 2D-штрихкода (GS1 Raw):' : 'Raw Scanner 2D Barcode String:'}</label>
                        <input type="text" id="sandboxDataMatrixInput" value="${this.sandboxState.dataMatrixRaw}" class="w-full bg-[#030712] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono">
                    </div>

                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <div class="p-2 rounded bg-[#030712] border border-slate-800">
                            <span class="text-[10px] text-slate-400 block">AI 01 (GTIN):</span>
                            <span id="dmGtinVal" class="text-blue-400 font-bold">04601669001234</span>
                        </div>
                        <div class="p-2 rounded bg-[#030712] border border-slate-800">
                            <span class="text-[10px] text-slate-400 block">AI 21 (Серия/SN):</span>
                            <span id="dmSerialVal" class="text-purple-400 font-bold">5ABC123</span>
                        </div>
                        <div class="p-2 rounded bg-[#030712] border border-slate-800">
                            <span class="text-[10px] text-slate-400 block">AI 91 (Ключ):</span>
                            <span id="dmKeyVal" class="text-amber-400 font-bold">FFD0</span>
                        </div>
                        <div class="p-2 rounded bg-[#030712] border border-slate-800">
                            <span class="text-[10px] text-slate-400 block">AI 92 (Криптохвост):</span>
                            <span id="dmCryptoVal" class="text-emerald-400 font-bold truncate block">dGVzdG...</span>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Слушатели для симулятора ФЛК
        document.getElementById('btnSandboxAutoRepair')?.addEventListener('click', () => {
            this.sandboxState.flkFixed = true;
            this.sandboxState.flkRow.sumStr = 1855.00;
            this.sandboxState.flkRow.barcode = '4601669001235';
            this.sandboxState.flkRow.gtd = 'РУ ФСР 2012/13420';
            this.renderSandbox();
            this.app.crossPlatform?.playSound('success');
        });

        document.getElementById('btnSandboxResetFlk')?.addEventListener('click', () => {
            this.sandboxState.flkFixed = false;
            this.sandboxState.flkRow.sumStr = 1800.00;
            this.sandboxState.flkRow.barcode = '460166900123';
            this.sandboxState.flkRow.gtd = '10130010/220524/001';
            this.renderSandbox();
            this.app.crossPlatform?.playSound('click');
        });

        // Слушатели для калькулятора ЖНВЛП
        const calcJnvlp = () => {
            const price = parseFloat(document.getElementById('sandboxJnvlpPrice')?.value || '150');
            const reg = document.getElementById('sandboxJnvlpRegion')?.value || 'msk';
            const type = document.getElementById('sandboxJnvlpType')?.value || 'wholesale';

            let pct = 15;
            if (reg === 'msk') pct = type === 'wholesale' ? 15 : 28;
            else if (reg === 'mo') pct = type === 'wholesale' ? 14 : 26;
            else if (reg === 'spb') pct = type === 'wholesale' ? 13 : 25;
            else if (reg === 'nsk') pct = type === 'wholesale' ? 16 : 29;

            const maxPrice = price * (1 + pct / 100);
            const total = maxPrice * 1.10;

            const mkEl = document.getElementById('sandboxJnvlpMarkupVal');
            const mxEl = document.getElementById('sandboxJnvlpMaxVal');
            const ttEl = document.getElementById('sandboxJnvlpTotalVal');

            if (mkEl) mkEl.textContent = `${pct}%`;
            if (mxEl) mxEl.textContent = `${maxPrice.toFixed(2)} ₽`;
            if (ttEl) ttEl.textContent = `${total.toFixed(2)} ₽`;
        };

        document.getElementById('sandboxJnvlpPrice')?.addEventListener('input', calcJnvlp);
        document.getElementById('sandboxJnvlpRegion')?.addEventListener('change', calcJnvlp);
        document.getElementById('sandboxJnvlpType')?.addEventListener('change', calcJnvlp);

        // Слушатели для DataMatrix
        document.getElementById('sandboxDataMatrixInput')?.addEventListener('input', (e) => {
            const raw = e.target.value;
            // Простое извлечение для интерактивности
            const gtinMatch = raw.match(/01(\d{14})/);
            const gtin = gtinMatch ? gtinMatch[1] : (raw.slice(2, 16) || '—');
            const el = document.getElementById('dmGtinVal');
            if (el) el.textContent = gtin;
        });
    }
};
