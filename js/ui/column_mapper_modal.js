import { decimal, vatRate, expiryDate } from '../engine/edge_case_guard.js';
import { FuzzyColumnMatcher } from '../domain/fuzzy_column_matcher.js';
import { ColumnPresetManager } from '../domain/column_presets.js';
import { DateEngine } from '../engine/date_engine.js';
import { EncodingGuard } from '../engine/text_engine.js';

export class ColumnMapperModal {
    static open({ rawHeaders, rawRecords, schema, fileName, preserveMissing = false, brain = globalThis.window?.PharmaGate?.resilience?.brain, scope = globalThis.window?.PharmaGate?.resilience?.scope("editor",fileName) }) {
        return new Promise((resolve) => {
            if (document.getElementById('columnMapperOverlay')) { resolve(null); return; }
            const opener = document.activeElement;

            const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
            const sampleRows = rawRecords.slice(0, 5);
            const learned=brain?.suggest(rawHeaders,scope,schema.fields.map(f=>f.name.toUpperCase()));
            const suggestions = rawHeaders.map(header => {
                const samples = sampleRows.map(row => row[header]);
                const suggestion = FuzzyColumnMatcher.matchColumn(header, samples, schema,{useLearned:!brain});
                suggestion.sourceHeader = header;
                const direct = schema.fields.find(f => f.name.toUpperCase() === String(header).trim().toUpperCase());
                if (direct) suggestion.suggestedTarget = direct.name.toUpperCase();
                if (!schema.fields.some(f => f.name.toUpperCase() === suggestion.suggestedTarget)) suggestion.suggestedTarget = 'SKIP';
                if (learned) suggestion.suggestedTarget = learned[header] || 'SKIP';
                return suggestion;
            });
            const presets = ColumnPresetManager.getAllPresets();
            const targetFields = schema.fields.map(field => ({
                name: field.name.toUpperCase(),
                label: field.userName || field.name,
                required: field.required
            }));

            const overlay = document.createElement('dialog');
            overlay.id = 'columnMapperOverlay';
            overlay.className = 'pg-os-dialog pg-column-mapper';
            overlay.setAttribute('aria-labelledby', 'columnMapperTitle');
            const presetOption = (key, preset) =>
                `<option value="${escapeHTML(key)}">${escapeHTML(preset.name)}</option>`;
            const initialPresetOptions = Object.entries(presets).map(([key, preset]) => presetOption(key, preset)).join('');
            overlay.innerHTML = `
                <header>
                    <div>
                        <h2 id="columnMapperTitle">Проверьте столбцы накладной</h2>
                        <p>${escapeHTML(fileName)} · Строк в файле: ${rawRecords.length}</p>
                    </div>
                    <button id="btnMapperCloseX" type="button" aria-label="Закрыть сопоставление">✕</button>
                </header>
                <p>Выберите, куда перенести значения из каждого столбца. Столбцы с отметкой «Пропустить» останутся в исходном файле.</p>
                <label class="pg-mapper-preset">Шаблон поставщика
                    <select id="mapperPresetSelect">
                        <option value="">Предложенные соответствия</option>
                        ${initialPresetOptions}
                    </select>
                </label>
                <div class="pg-mapper-table" tabindex="0" role="region" aria-label="Соответствия столбцов">
                    <table>
                        <thead><tr><th scope="col">Столбец в файле</th><th scope="col">Примеры из файла</th><th scope="col">Поле в накладной</th></tr></thead>
                        <tbody id="mapperRowsBody">
                            ${suggestions.map((suggestion, idx) => {
                                const source = escapeHTML(suggestion.sourceHeader);
                                const examples = sampleRows.map(row=>row[rawHeaders[idx]])
                                    .filter(value=>value!=null&&String(value).trim()!=='').slice(0,3);
                                return `<tr>
                                    <th scope="row">${source}</th>
                                    <td>${examples.length?examples.map(value=>`<div>${escapeHTML(value)}</div>`).join(''):'Нет значений в образце'}</td>
                                    <td><select aria-label="Поле для столбца ${source}" data-idx="${idx}" class="mapper-target-select">
                                        <option value="SKIP">Пропустить</option>
                                        ${targetFields.map(field=>`<option value="${escapeHTML(field.name)}" ${suggestion.suggestedTarget===field.name?'selected':''}>${escapeHTML(field.label)}</option>`).join('')}
                                    </select></td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
                <p class="pg-mapper-status" role="status"></p>
                <details>
                    <summary>Сохранить шаблон поставщика</summary>
                    <label>Название шаблона <input type="text" class="pg-mapper-name" maxlength="80"></label>
                    <button id="btnMapperSavePreset" type="button">Сохранить шаблон</button>
                    <p class="pg-mapper-template-status" role="status"></p>
                </details>
                <footer>
                    <label><input type="checkbox" class="pg-mapper-remember"> Запомнить соответствия для похожих файлов</label>
                    <button id="btnMapperCancel" type="button">Отмена</button>
                    <button id="btnMapperApply" type="button" class="pg-primary">Импортировать строки</button>
                </footer>`;

            document.body.appendChild(overlay);
            const selects = Array.from(overlay.querySelectorAll('.mapper-target-select'));

            const presetSelect = overlay.querySelector('#mapperPresetSelect');
            const status = overlay.querySelector('.pg-mapper-status');
            const templateStatus = overlay.querySelector('.pg-mapper-template-status');
            const apply = overlay.querySelector('#btnMapperApply');
            const save = overlay.querySelector('#btnMapperSavePreset');
            const readMapping = () => Object.fromEntries(selects.map((select, index)=>[rawHeaders[index],select.value]));
            const validate = () => {
                const counts = new Map();
                for (const select of selects) {
                    if (select.value !== 'SKIP') counts.set(select.value,(counts.get(select.value)||0)+1);
                }
                const duplicates = targetFields.filter(field=>(counts.get(field.name)||0)>1);
                const missing = targetFields.filter(field=>field.required&&!counts.has(field.name));
                for (const select of selects) {
                    if ((counts.get(select.value)||0)>1) select.setAttribute('aria-invalid','true');
                    else select.removeAttribute('aria-invalid');
                }
                apply.disabled = save.disabled = !counts.size || duplicates.length>0;
                status.dataset.error = String(apply.disabled);
                status.textContent = duplicates.length
                    ? `Один столбец на поле. Исправьте повтор: ${duplicates.map(field=>field.label).join(', ')}.`
                    : !counts.size ? 'Выберите хотя бы одно поле для импорта.'
                    : `Выбрано полей: ${counts.size}. Пропущено столбцов: ${selects.length-counts.size}.`+
                      (missing.length?` Нет соответствий для обязательных полей: ${missing.map(field=>field.label).join(', ')}. Заполните их в накладной перед проверкой.`:'');
            };
            for (const select of selects) select.addEventListener('change',validate);
            presetSelect.addEventListener('change', () => {
                const preset = Object.hasOwn(presets,presetSelect.value)?presets[presetSelect.value]:null;
                const mapping = Object.fromEntries(Object.entries(preset?.mapping||{}).map(([source,target])=>[source.trim().toUpperCase(),target.trim().toUpperCase()]));
                selects.forEach((select,index) => {
                    const target=mapping[String(rawHeaders[index]).trim().toUpperCase()];
                    select.value=target==='SKIP'||targetFields.some(field=>field.name===target)?target:suggestions[index].suggestedTarget;
                    if(!select.value)select.value='SKIP';
                });
                validate();
            });
            save.addEventListener('click', () => {
                const name = overlay.querySelector('.pg-mapper-name').value.trim();
                if (!name) { templateStatus.textContent='Введите название шаблона.';return; }
                const mapping=Object.fromEntries(Object.entries(readMapping()).map(([source,target])=>[source.trim().toUpperCase(),target]));
                const key=`custom_${Date.now()}`;
                const preset={name,supplier:name,mapping};
                if (!ColumnPresetManager.saveCustomPreset(key,name,name,mapping)) { templateStatus.textContent='Не удалось сохранить шаблон на этом устройстве.';return; }
                presets[key]=preset;
                presetSelect.insertAdjacentHTML('beforeend',presetOption(key,preset));
                presetSelect.value=key;
                templateStatus.textContent=`Шаблон «${name}» сохранён.`;
            });
            const remember=overlay.querySelector('.pg-mapper-remember');
            remember.closest('label').hidden=!brain || !scope;
            let result=null;
            overlay.addEventListener('close',()=>{
                overlay.remove();
                if (opener?.isConnected) opener.focus({preventScroll:true});
                resolve(result);
            },{once:true});
            overlay.querySelector('#btnMapperCloseX').addEventListener('click',()=>overlay.close());
            overlay.querySelector('#btnMapperCancel').addEventListener('click',()=>overlay.close());
            apply.addEventListener('click', () => {
                validate();
                if (apply.disabled) return;
                const mapping = readMapping();
                const fieldMap = new Map(schema.fields.map(field => [field.name.toUpperCase(), field]));
                const mappedRecords = rawRecords.map(row => {
                    const out = {};
                    Object.entries(mapping).forEach(([source, target]) => {
                        if (target === 'SKIP') return;
                        const value = row[source];
                        const rule = fieldMap.get(target);
                        if (!rule) {
                            out[target] = value;
                        } else if (rule.type === 'N' || rule.type === 'F') {
                            const n=target==='NDS'?vatRate(value):decimal(value);out[target]=Number.isFinite(n)?n:value??null;
                        } else if (rule.type === 'D') {
                            out[target]=target==='GDATE'?(expiryDate(value)||(value??null)):DateEngine.parseAnyDate(value);
                        } else if (rule.type === 'C') {
                            if (target === 'CODEPST') {
                                out[target] = String(value??'').trim();
                            } else if (['EAN13', 'GTIN'].includes(target)) {
                                out[target]=value==null?'':typeof value==='number'?value:String(value).trim();
                            } else if (target === 'SER') {
                                out[target]=String(value??'');
                            } else {
                                out[target] = EncodingGuard.sanitizeText366(String(preserveMissing ? (value ?? '') : (value || '')));
                            }
                        } else {
                            out[target] = value;
                        }
                    });
                    // Missing document numbers/dates stay missing; user supplies real requisites.
                    return out;
                });
                if (remember.checked) brain?.learnMapping(rawHeaders,mapping,scope);
                result=mappedRecords;
                overlay.close();
            });
            validate();
            overlay.showModal();
            (selects.find(select=>select.getAttribute('aria-invalid')==='true')||selects[0]||presetSelect).focus();
        });
    }
}
