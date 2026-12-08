import { FuzzyColumnMatcher } from '../domain/fuzzy_column_matcher.js';
import { ColumnPresetManager } from '../domain/column_presets.js';
import { DateEngine } from '../engine/date_engine.js';
import { PharmaMath } from '../engine/pharma_math.js';
import { EncodingGuard } from '../engine/text_engine.js';
import { FLKEngine } from '../domain/flk_engine.js';

export class ColumnMapperModal {
    static open({ rawHeaders, rawRecords, schema, fileName, preserveMissing = false }) {
        return new Promise((resolve) => {
            document.getElementById('columnMapperOverlay')?.remove();

            const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
            const sampleRows = rawRecords.slice(0, 5);
            const suggestions = rawHeaders.map(header => {
                const samples = sampleRows.map(row => row[header]);
                const suggestion = FuzzyColumnMatcher.matchColumn(header, samples, schema);
                suggestion.sourceHeader = header;
                const direct = schema.fields.find(f => f.name.toUpperCase() === String(header).trim().toUpperCase());
                if (direct) suggestion.suggestedTarget = direct.name.toUpperCase();
                if (!schema.fields.some(f => f.name.toUpperCase() === suggestion.suggestedTarget)) suggestion.suggestedTarget = 'SKIP';
                return suggestion;
            });
            const presets = ColumnPresetManager.getAllPresets();
            const targetFields = schema.fields.map(field => ({
                name: field.name.toUpperCase(),
                label: `${field.userName || field.name} (${field.name})`
            }));

            const overlay = document.createElement('div');
            overlay.id = 'columnMapperOverlay';
            overlay.className = 'fixed inset-0 z-[100010] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4';

            const badgeColor = level => {
                if (level === 'EXACT') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
                if (level === 'LEARNED') return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
                if (level === 'CONTENT') return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
                return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
            };

            overlay.innerHTML = `
                <div class="w-full max-w-4xl max-h-[88vh] bg-[#0b101d]/95 border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-white">
                    <div class="px-5 py-3.5 bg-slate-900/90 border-b border-white/10 flex items-center justify-between">
                        <div>
                            <h3 class="text-sm font-bold">🧩 Сопоставление колонок поставщика: <span class="text-blue-400 font-mono">${escapeHTML(fileName)}</span></h3>
                            <p class="text-[11px] text-slate-400 mt-0.5">Выбор сохраняется в памяти самообучения браузера.</p>
                        </div>
                        <button id="btnMapperCloseX" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-red-600 text-slate-300 hover:text-white text-xs font-bold cursor-pointer">✕</button>
                    </div>
                    <div class="px-5 py-2.5 bg-slate-950/60 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div class="flex items-center gap-2">
                            <span class="text-slate-400 font-semibold">📋 Шаблон поставщика:</span>
                            <select id="mapperPresetSelect" class="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-blue-500 cursor-pointer">
                                <option value="">— Автоподбор (Fuzzy AI) —</option>
                                ${Object.entries(presets).map(([key, preset]) => `<option value="${escapeHTML(key)}">${escapeHTML(preset.name)} (${escapeHTML(preset.supplier)})</option>`).join('')}
                            </select>
                        </div>
                        <button id="btnMapperSavePreset" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer">💾 Сохранить шаблон</button>
                    </div>
                    <div class="flex-1 overflow-y-auto p-4">
                        <table class="w-full text-left text-xs border-collapse">
                            <thead class="bg-slate-900/90 text-slate-400 uppercase font-mono text-[10px] sticky top-0 border-b border-slate-800">
                                <tr><th class="p-2.5">Колонка в файле</th><th class="p-2.5">Примеры</th><th class="p-2.5 text-center">Уверенность AI</th><th class="p-2.5">Поле PharmaGate</th></tr>
                            </thead>
                            <tbody id="mapperRowsBody" class="divide-y divide-slate-800/80">
                                ${suggestions.map((suggestion, idx) => `
                                    <tr class="hover:bg-white/5">
                                        <td class="p-2.5 font-bold text-white font-mono">${escapeHTML(suggestion.sourceHeader)}</td>
                                        <td class="p-2.5 text-slate-400 max-w-[240px] truncate">${escapeHTML(suggestion.sampleValues.filter(Boolean).slice(0, 3).join(' · ')) || '<span class="italic text-slate-600">пусто</span>'}</td>
                                        <td class="p-2.5 text-center"><span class="px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${badgeColor(suggestion.confidenceLevel)}">${suggestion.confidencePercent}% ${suggestion.confidenceLevel}</span></td>
                                        <td class="p-2.5">
                                            <select data-src="${escapeHTML(suggestion.sourceHeader)}" data-idx="${idx}" class="mapper-target-select w-full bg-[#030712] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500 cursor-pointer">
                                                <option value="SKIP" ${suggestion.suggestedTarget === 'SKIP' ? 'selected' : ''}>— Пропустить —</option>
                                                ${targetFields.map(field => `<option value="${field.name}" ${suggestion.suggestedTarget === field.name ? 'selected' : ''}>${field.label}</option>`).join('')}
                                            </select>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                    <div class="px-5 py-3 bg-slate-900/90 border-t border-white/10 flex items-center justify-between text-xs">
                        <span class="text-slate-400">Строк к импорту: <b class="text-white font-mono">${rawRecords.length}</b></span>
                        <div class="flex items-center gap-2">
                            <button id="btnMapperCancel" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer">Отмена</button>
                            <button id="btnMapperApply" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold shadow-lg shadow-blue-600/30 cursor-pointer">✅ Применить</button>
                        </div>
                    </div>
                </div>`;

            document.body.appendChild(overlay);
            const selects = Array.from(overlay.querySelectorAll('.mapper-target-select'));

            overlay.querySelector('#mapperPresetSelect')?.addEventListener('change', event => {
                const preset = presets[event.target.value];
                if (!preset) return;
                const mapping = Object.create(null);
                Object.entries(preset.mapping).forEach(([source, target]) => {
                    mapping[source.trim().toUpperCase()] = target.trim().toUpperCase();
                });
                selects.forEach(select => {
                    const source = select.dataset.src.trim().toUpperCase();
                    if (mapping[source]) select.value = mapping[source];
                });
            });

            overlay.querySelector('#btnMapperSavePreset')?.addEventListener('click', () => {
                const name = prompt('Название шаблона поставщика:');
                if (!name?.trim()) return;
                const mapping = Object.create(null);
                selects.forEach(select => {
                    if (select.value !== 'SKIP') mapping[select.dataset.src.trim().toUpperCase()] = select.value;
                });
                ColumnPresetManager.saveCustomPreset(`custom_${Date.now()}`, name.trim(), name.trim(), mapping);
                alert(`Шаблон "${name.trim()}" сохранён.`);
            });

            const close = result => {
                overlay.remove();
                resolve(result);
            };
            overlay.querySelector('#btnMapperCloseX')?.addEventListener('click', () => close(null));
            overlay.querySelector('#btnMapperCancel')?.addEventListener('click', () => close(null));

            overlay.querySelector('#btnMapperApply')?.addEventListener('click', () => {
                const mapping = Object.create(null);
                if (preserveMissing) {
                    const targets = selects.map(s => s.value).filter(v => v !== 'SKIP');
                    if (!targets.length || new Set(targets).size !== targets.length) { alert('Выберите хотя бы одно уникальное соответствие: один целевой столбец на одно исходное поле.'); return; }
                }
                selects.forEach(select => {
                    const source = rawHeaders[Number(select.dataset.idx)];
                    const target = select.value;
                    mapping[source] = target;
                    if (target !== 'SKIP') FuzzyColumnMatcher.learnMapping(source, target);
                });

                const fieldMap = new Map(schema.fields.map(field => [field.name.toUpperCase(), field]));
                const padCodes = FLKEngine.getActiveRules().chkPadZeros;
                const todayIso = new Date().toISOString().split('T')[0];
                const mappedRecords = rawRecords.map(row => {
                    const out = {};
                    Object.entries(mapping).forEach(([source, target]) => {
                        if (target === 'SKIP') return;
                        const value = row[source];
                        const rule = fieldMap.get(target);
                        if (!rule) {
                            out[target] = value;
                        } else if (rule.type === 'N' || rule.type === 'F') {
                            out[target] = preserveMissing && (value == null || value === '') ? null : PharmaMath.cleanDecimal(value);
                        } else if (rule.type === 'D') {
                            out[target] = DateEngine.parseAnyDate(value);
                        } else if (rule.type === 'C') {
                            if (target === 'CODEPST') {
                                let cleaned = EncodingGuard.sanitizeCodepstProtek(String(preserveMissing ? (value ?? '') : (value || '')));
                                if (padCodes && /^\d+$/.test(cleaned) && cleaned.length < 6) cleaned = cleaned.padStart(6, '0');
                                out[target] = cleaned;
                            } else if (['EAN13', 'GTIN'].includes(target)) {
                                out[target] = EncodingGuard.sanitizeBarcode(value);
                            } else if (target === 'SER') {
                                out[target] = EncodingGuard.sanitizeSerial(value);
                            } else {
                                out[target] = EncodingGuard.sanitizeText366(String(preserveMissing ? (value ?? '') : (value || '')));
                            }
                        } else {
                            out[target] = value;
                        }
                    });
                    if (!preserveMissing) {
                    if (!out.NDOC) out.NDOC = '1';
                    if (!out.DATEDOC) out.DATEDOC = todayIso;
                    if (!out.PODRCD) out.PODRCD = '001';
                    if (!out.BILLNUM) out.BILLNUM = out.NDOC;
                    if (!out.BILLDT) out.BILLDT = out.DATEDOC;
                    if (!out.NUMZ) out.NUMZ = parseInt(out.NDOC, 10) || 1;
                    if (!out.DATEZ) out.DATEZ = out.DATEDOC;
                    }
                    return out;
                });
                close(mappedRecords);
            });
        });
    }
}

