/**
 * js/domain/flk_engine.js - 10-пассовый конвейер автоматического ремонта накладных (RulesEngine 99%).
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { EncodingGuard } from '../engine/text_engine.js';
import { PharmaMath, GS1BarcodeValidator } from '../engine/pharma_math.js';
import { DateEngine } from '../engine/date_engine.js';
import { ValidationIssue } from './models.js';
import { ProfileManager } from './network_profiles.js';
import { PharmaVocabulary } from './pharma_vocab.js';

export class FLKEngine {
    static RU_REG_PATTERNS = /^(?:рзн|фср|фс|ру)\s*№?\s*[а-яА-Я0-9/]+/i;
    static DUMMY_SERIES = /^(?:000000|123456|тест|test|xxxxx|000|---|null|none)$/i;

    static getActiveRules() {
        const defaults = {
            chkAutoMath: true,
            chkZeroVat: true,
            chkPadZeros: true,
            chkGtdRu: true,
            chkEan13: true,
            chkExpDate: true,
            chkCryptoDataMatrix: true
        };

        try {
            if (typeof localStorage === 'undefined') return defaults;
            const rawRules = localStorage.getItem('pharmagate_flk_rules');
            if (!rawRules) return defaults;
            const savedRules = JSON.parse(rawRules);
            if (!savedRules || typeof savedRules !== 'object' || Array.isArray(savedRules)) {
                throw new TypeError('Ожидался объект настроек ФЛК');
            }
            Object.keys(defaults).forEach(rule => {
                if (typeof savedRules[rule] === 'boolean') defaults[rule] = savedRules[rule];
            });
        } catch (error) {
            console.warn('[FLKEngine] Не удалось загрузить настройки ФЛК; применены значения по умолчанию.', error);
        }
        return defaults;
    }

    /**
     * Валидация массива строк накладной по правилам ФЛК
     * @param {Object} schema 
     * @param {Array<Object>} records 
     * @param {string} profileKey 
     * @returns {Array<ValidationIssue>}
     */
    static validateDocument(schema, records, profileKey = "neofarm") {
        const issues = [];
        const rules = this.getActiveRules();
        if (!records || records.length === 0) {
            issues.push(new ValidationIssue("CRITICAL", "GLOBAL", 0, "Документ пуст: нет строк номенклатуры!", "EMPTY_DOC", "ERR_EMPTY_DOCUMENT", false));
            return issues;
        }

        const profile = ProfileManager.getProfile(profileKey);
        const firstRow = records[0];
        const masterDate = DateEngine.parseAnyDate(firstRow.DATEDOC);
        const masterNdoc = String(firstRow.NDOC || '').trim();
        const masterPodrcd = String(firstRow.PODRCD || '').trim();
        const seenCombos = new Map();

        records.forEach((rec, idx) => {
            const rowNum = idx + 1;
            const codepst = String(rec.CODEPST || '').trim();
            const ser = String(rec.SER || '').trim().toUpperCase();
            const name = String(rec.NAME || '').trim();

            const qnt = PharmaMath.cleanDecimal(rec.QNT);
            const p1 = PharmaMath.cleanDecimal(rec.PRICE1);
            const p2 = PharmaMath.cleanDecimal(rec.PRICE2);
            const p2n = PharmaMath.cleanDecimal(rec.PRICE2N);
            const sumstr = PharmaMath.cleanDecimal(rec.SUMSTR);
            const gDate = DateEngine.parseAnyDate(rec.GDATE);
            const dMade = DateEngine.parseAnyDate(rec.DATEMADE);

            // 1. Проверка синхронизации шапки
            if (masterDate && DateEngine.parseAnyDate(rec.DATEDOC) !== masterDate) {
                issues.push(new ValidationIssue("CRITICAL", "DATEDOC", rowNum, `Рассинхронизация даты накладной в строке ${rowNum}`, "HEADER_DESYNC", "ERR_HEADER_DESYNC", true));
            }
            if (masterNdoc && String(rec.NDOC || '').trim() !== masterNdoc) {
                issues.push(new ValidationIssue("CRITICAL", "NDOC", rowNum, `Рассинхронизация номера накладной в строке ${rowNum}`, "HEADER_DESYNC", "ERR_HEADER_DESYNC", true));
            }
            if (masterPodrcd && String(rec.PODRCD || '').trim() !== masterPodrcd) {
                issues.push(new ValidationIssue("CRITICAL", "PODRCD", rowNum, `Рассинхронизация кода аптеки в строке ${rowNum}`, "HEADER_DESYNC", "ERR_HEADER_DESYNC", true));
            }

            // 2. Дубликаты строк (CODEPST + SER)
            if (codepst && ser && ser !== "Б/С") {
                const comboKey = JSON.stringify([
                    String(rec.NDOC || '').trim(),
                    String(rec.PODRCD || '').trim(),
                    codepst,
                    ser
                ]);
                if (seenCombos.has(comboKey)) {
                    issues.push(new ValidationIssue("CRITICAL", "CODEPST", rowNum, `Дубликат позиции: артикул '${codepst}' с серией '${ser}' уже в строке ${seenCombos.get(comboKey)}`, "DUPLICATE_ITEM", "ERR_DUPLICATE_ROW", false));
                } else {
                    seenCombos.set(comboKey, rowNum);
                }
            }

            // 3. Числовые и финансовые проверки
            if (qnt <= 0) {
                issues.push(new ValidationIssue("CRITICAL", "QNT", rowNum, `Нулевое или отрицательное количество (${qnt})`, "ZERO_QNT", "ERR_INVALID_QUANTITY", false));
            }
            if (qnt > 0 && p2 <= 0) {
                issues.push(new ValidationIssue("CRITICAL", "PRICE2", rowNum, `Нулевая цена при наличии количества товара`, "ZERO_PRICE", "ERR_ZERO_PRICE", false));
            }
            if (qnt > 0 && p2 > 0) {
                const expectedSum = PharmaMath.roundMoney(qnt * p2);
                const differenceInCents = Math.abs(Math.round(expectedSum * 100) - Math.round(sumstr * 100));
                if (rules.chkAutoMath && differenceInCents > 1) {
                    issues.push(new ValidationIssue("WARNING", "SUMSTR", rowNum, `Расхождение сумм: расчет QNT*PRICE2 = ${expectedSum.toFixed(2)}, в файле = ${sumstr.toFixed(2)}`, "MATH_MISMATCH", "ERR_MATH_BALANCE", true));
                }
            }

            // 4. Сроки годности
            if (!gDate) {
                issues.push(new ValidationIssue("CRITICAL", "GDATE", rowNum, `Не указан или поврежден срок годности`, "EMPTY_GDATE", "ERR_REQUIRED_FIELD_EMPTY", false));
            } else {
                const daysLeft = DateEngine.getDaysLeft(gDate);
                if (daysLeft <= 0) {
                    issues.push(new ValidationIssue("CRITICAL", "GDATE", rowNum, `Просроченный препарат! Срок истёк (${DateEngine.formatForUI(gDate)})`, "EXPIRED", "ERR_EXPIRED_DRUG", false));
                } else if (rules.chkExpDate && daysLeft < 180) {
                    issues.push(new ValidationIssue("WARNING", "GDATE", rowNum, `Остаточный срок менее 180 дней: осталось ${daysLeft} дн.`, "SHORT_SHELF_LIFE", "ERR_SHORT_SHELF_LIFE", true));
                }
                if (dMade && new Date(dMade) >= new Date(gDate)) {
                    issues.push(new ValidationIssue("CRITICAL", "DATEMADE", rowNum, `Дата выпуска (${DateEngine.formatForUI(dMade)}) позже или равна сроку годности (${DateEngine.formatForUI(gDate)})`, "DATE_ANOMALY", "ERR_DATEMADE_AFTER_GDATE", false));
                }
            }

            // 5. Штрихкод EAN-13
            if (rules.chkEan13) {
                ['EAN13', 'GTIN'].forEach(field => {
                    if (!rec[field]) return;
                    GS1BarcodeValidator.splitBarcodes(rec[field]).forEach(barcode => {
                        if (!GS1BarcodeValidator.isPlaceholderBarcode(barcode) &&
                            !GS1BarcodeValidator.validateBarcode(barcode)) {
                            const type = GS1BarcodeValidator.getBarcodeType(barcode);
                            issues.push(new ValidationIssue("WARNING", field, rowNum, `Некорректный контрольный разряд ${type} (${barcode})`, "INVALID_EAN", "ERR_INVALID_EAN13", true));
                        }
                    });
                });
            }

            // 6. Правила Триады Катрена
            if (profile.requireTriad) {
                if (!ser || this.DUMMY_SERIES.test(ser)) {
                    issues.push(new ValidationIssue("CRITICAL", "SER", rowNum, `Катрен: Не указана обязательная заводская серия (SER)`, "KATREN_TRIAD", "ERR_KATREN_SER_MISSING", true));
                }
                if (p1 <= 0) {
                    issues.push(new ValidationIssue("CRITICAL", "PRICE1", rowNum, `Катрен: Не указана обязательная цена производителя (PRICE1)`, "KATREN_TRIAD", "ERR_KATREN_PRICE1_MISSING", true));
                }
            }

            // 7. Правила НЕО-ФАРМ (SUBJID)
            if (profile.cleanSubjidGuid && rec.SUBJID && String(rec.SUBJID).includes('00000000')) {
                issues.push(new ValidationIssue("CRITICAL", "SUBJID", rowNum, `НЕО-ФАРМ: Фиктивный нулевой GUID в SUBJID. Требуется пустое поле при отсутствии МДЛП.`, "NEOFARM_SUBJID", "ERR_MDLP_SUBJID_GUID", true));
            }

            // 8. ГТД для товаров РФ
            const isRussia = PharmaVocabulary.normalizeCountry(rec.CNTR) === "Россия";
            const gtd = String(rec.NUMGTD || '').trim();
            if (rules.chkGtdRu && isRussia && gtd && gtd.toLowerCase() !== 'б/гтд' && this.RU_REG_PATTERNS.test(gtd)) {
                issues.push(new ValidationIssue("WARNING", "NUMGTD", rowNum, `Номер РУ ('${gtd}') в поле ГТД для товара РФ. Должно стоять 'б/гтд'.`, "GTD_RU_MISMATCH", "ERR_GTD_VS_RU_CLASSIFICATION", true));
            }

            // 9. Обязательные поля
            if (!name) {
                issues.push(new ValidationIssue("CRITICAL", "NAME", rowNum, `Не заполнено обязательное наименование медикамента`, "EMPTY_NAME", "ERR_REQUIRED_FIELD_EMPTY", false));
            }
        });

        return issues;
    }

    /**
     * Разрешённые точечные исправления. Не используем массовый авто-ремонт:
     * он может подставлять неизвестные даты, цены и серии.
     * Возвращает только изменяемые поля одной записи или null.
     */
    static getSafeIssueRepair(issue, records, schema) {
        if (issue?.fixable !== true || !Number.isInteger(issue.rowIndex) || issue.rowIndex < 1) return null;
        const index = issue.rowIndex - 1;
        const row = records[index];
        if (!row) return null;
        const field = String(issue.field || '').trim().toUpperCase();
        const hasField = key => schema?.fields?.some(rule => String(rule.name).toUpperCase() === key);
        if (!hasField(field)) return null;
        let changes = null;
        switch (issue.code) {
            case 'ERR_HEADER_DESYNC': {
                if (index === 0 || !['DATEDOC', 'NDOC', 'PODRCD'].includes(field)) return null;
                const value = field === 'DATEDOC' ? DateEngine.parseAnyDate(records[0]?.[field]) : String(records[0]?.[field] ?? '').trim();
                if (value) changes = { [field]: value };
                break;
            }
            case 'ERR_MATH_BALANCE': {
                if (field !== 'SUMSTR') return null;
                const qnt = PharmaMath.cleanDecimal(row.QNT, NaN);
                const price = PharmaMath.cleanDecimal(row.PRICE2, NaN);
                if (!Number.isFinite(qnt) || !Number.isFinite(price) || qnt <= 0 || price <= 0) return null;
                // Точно та же формула, что в проверке MATH_MISMATCH. Ставку НДС не угадываем.
                const sum = PharmaMath.roundMoney(qnt * price);
                if (!Number.isFinite(sum)) return null;
                changes = { SUMSTR: sum };
                // Если ставка явно задана, синхронизируем производную сумму НДС.
                // Не меняем цену производителя, отпускную цену или ставку.
                const rawRate = String(row.NDS ?? '').trim();
                if (/^\d+(?:[.,]\d+)?$/.test(rawRate)) {
                    const rate = Number(rawRate.replace(',', '.'));
                    if (Number.isFinite(rate) && rate >= 0 && rate <= 100 && hasField('SUMSNDS')) {
                        changes.SUMSNDS = PharmaMath.roundMoney(sum - PharmaMath.roundMoney(sum / (1 + rate / 100)));
                    }
                }
                break;
            }
            case 'ERR_INVALID_EAN13': {
                if (!['EAN13', 'GTIN'].includes(field)) return null;
                const original = String(row[field] ?? '');
                const tokens = GS1BarcodeValidator.splitBarcodes(original);
                // Только контрольный разряд существующего EAN/GTIN полной длины.
                // Не дополняем неизвестные цифры и не трогаем криптографические коды.
                if (!tokens.length || tokens.some(token => !GS1BarcodeValidator.validateBarcode(token) && !/^(?:\d{8}|\d{13}|\d{14})$/.test(token))) return null;
                // Маркированный GTIN должен совпадать с фактическим кодом упаковки.
                if (field === 'GTIN' && (/^(?:1(?:[.,]0+)?|true|t|y|yes|да)$/i.test(String(row.MARK ?? '').trim()) || String(row.SGTIN ?? '').trim() || (Array.isArray(row.RAW_CIS_ARRAY) && row.RAW_CIS_ARRAY.some(code => String(code ?? '').trim())))) return null;
                const fixed = original.replace(/[^,;|/\\\s]+/g, token => {
                    if (GS1BarcodeValidator.validateBarcode(token)) return token;
                    return GS1BarcodeValidator.repairBarcode(token).barcode;
                });
                if (!GS1BarcodeValidator.splitBarcodes(fixed).every(token => GS1BarcodeValidator.validateBarcode(token))) return null;
                changes = { [field]: fixed };
                break;
            }
            case 'ERR_MDLP_SUBJID_GUID': {
                if (field === 'SUBJID' && /^(?:\{00000000-0000-0000-0000-000000000000\}|00000000-0000-0000-0000-000000000000|0{32})$/.test(String(row.SUBJID ?? '').trim())) changes = { SUBJID: '' };
                break;
            }
            case 'ERR_GTD_VS_RU_CLASSIFICATION': {
                if (field !== 'NUMGTD' || !hasField('SERTIF') || PharmaVocabulary.normalizeCountry(row.CNTR) !== 'Россия') return null;
                const registration = String(row.NUMGTD ?? '').trim();
                const existing = String(row.SERTIF ?? '').trim();
                if (!this.RU_REG_PATTERNS.test(registration) || (existing && existing !== '-' && existing !== registration)) return null;
                changes = { NUMGTD: 'б/гтд', SERTIF: registration };
                break;
            }
            default: return null; // Сроки, серии, количества, рыночные цены требуют первичного документа.
        }
        if (!changes) return null;
        const diff = Object.fromEntries(Object.entries(changes).filter(([key, value]) => hasField(key) && !Object.is(row[key], value)));
        // Не создаём отсутствующее поле неявно в произвольной структуре DBF.
        if (!Object.hasOwn(diff, field)) return null;
        return diff;
    }

    /**
     * Расчет индекса готовности документа (0 - 100%)
     */
    static calculateReadinessScore(issues, recordsCount = 1) {
        const criticals = issues.filter(i => i.severity === 'CRITICAL');
        const warnings = issues.filter(i => i.severity === 'WARNING');

        let score = 100;
        if (criticals.length > 0) {
            score = Math.max(0, 100 - (criticals.length * 25) - (warnings.length * 5));
        } else if (warnings.length > 0) {
            score = Math.max(50, 100 - (warnings.length * 5));
        }

        let status = 'GREEN';
        let statusText = '🟢 100% ГОТОВ К ОТПРАВКЕ';

        if (criticals.length > 0) {
            status = 'RED';
            statusText = '🔴 БЛОКИРОВКА ПРИЁМКИ';
        } else if (warnings.length > 0) {
            status = 'YELLOW';
            statusText = '🟡 ЕСТЬ ПРЕДУПРЕЖДЕНИЯ';
        }

        return {
            score,
            status,
            statusText,
            criticalCount: criticals.length,
            warningCount: warnings.length,
            infoCount: issues.length - criticals.length - warnings.length
        };
    }

    /**
     * Фабрика 10-пассового авторемонта накладных 99%
     */
    static autoRepairRecords(schema, records, profileKey = "neofarm", aggressive = true, mathPolicy = "strict") {
        let fixedCount = 0;
        const logs = [];
        const rules = this.getActiveRules();

        if (!records || records.length === 0) {
            return { repairedRecords: [], fixedCount: 0, logs: [] };
        }

        const firstRow = records[0];
        const isUpd = firstRow.UPD_IMPORTED === true;
        const masterDate = DateEngine.parseAnyDate(firstRow.DATEDOC) || (isUpd ? null : new Date().toISOString().split('T')[0]);
        const masterNdoc = String(firstRow.NDOC || (isUpd ? '' : '1')).trim();
        const masterPodrcd = String(firstRow.PODRCD || '001').trim();

        const repairedRecords = records.map((rec, idx) => {
            const out = { ...rec };
            const rowNum = idx + 1;

            // ПАСС 1: Синхронизация реквизитов шапки
            if (masterNdoc && (!out.NDOC || out.NDOC !== masterNdoc)) { out.NDOC = masterNdoc; fixedCount++; }
            if (masterDate && (!out.DATEDOC || out.DATEDOC !== masterDate)) { out.DATEDOC = masterDate; fixedCount++; }
            if (!out.PODRCD || out.PODRCD !== masterPodrcd) { out.PODRCD = masterPodrcd; fixedCount++; }
            if (!out.BILLNUM) { out.BILLNUM = masterNdoc; fixedCount++; }
            if (!out.BILLDT) { out.BILLDT = masterDate; fixedCount++; }
            if (!out.NUMZ) { out.NUMZ = parseInt(masterNdoc, 10) || 1; fixedCount++; }
            if (!out.DATEZ) { out.DATEZ = masterDate; fixedCount++; }

            // ПАСС 2: Очистка артикулов и zfill нулей (6 -> 000006)
            if (out.CODEPST) {
                const origCode = String(out.CODEPST);
                let cleanCode = EncodingGuard.sanitizeCodepstProtek(origCode);
                if (rules.chkPadZeros && /^\d+$/.test(cleanCode) && cleanCode.length < 6) {
                    cleanCode = cleanCode.padStart(6, '0');
                    logs.push(`Строка ${rowNum}: Артикул дополнен нулями ➔ '${cleanCode}'`);
                }
                if (cleanCode !== origCode) {
                    out.CODEPST = cleanCode;
                    fixedCount++;
                }
            }

            // ПАСС 3: Санация наименований по стандарту 36.6 / Протек
            if (out.NAME) {
                const origName = String(out.NAME);
                const cleanName = EncodingGuard.sanitizeText366(origName);
                if (cleanName !== origName) {
                    out.NAME = cleanName;
                    fixedCount++;
                }
            }
            if (out.FIRM) out.FIRM = EncodingGuard.sanitizeText366(out.FIRM);
            if (out.CNTR) out.CNTR = PharmaVocabulary.normalizeCountry(out.CNTR);

            // ПАСС 4: Реклассификация РУ и ГТД для товаров РФ
            const isRussia = PharmaVocabulary.normalizeCountry(out.CNTR) === "Россия";
            if (rules.chkGtdRu && isRussia) {
                const gtdStr = String(out.NUMGTD || '').trim();
                if (this.RU_REG_PATTERNS.test(gtdStr)) {
                    if (!out.SERTIF || out.SERTIF === '-') out.SERTIF = gtdStr;
                    out.NUMGTD = "б/гтд";
                    fixedCount++;
                    logs.push(`Строка ${rowNum}: Номер РУ '${gtdStr}' перенесен в сертификаты, в NUMGTD установлено 'б/гтд'`);
                } else if (!gtdStr || ['none', 'null', '-', '0', 'б/н'].includes(gtdStr.toLowerCase())) {
                    out.NUMGTD = "б/гтд";
                    fixedCount++;
                }
            }

            // ПАСС 5: Серии и восстановление Триады Катрена
            if (!out.SER || this.DUMMY_SERIES.test(String(out.SER).trim())) {
                out.SER = "б/с";
                fixedCount++;
            }

            // ПАСС 6: Финансовая математика, дельта-НДС и умный 0% НДС
            const qnt = PharmaMath.cleanDecimal(out.QNT, 1.0);
            const p2 = PharmaMath.cleanDecimal(out.PRICE2, 0.0);
            const p2n = PharmaMath.cleanDecimal(out.PRICE2N, 0.0);
            const sumsnds = PharmaMath.cleanDecimal(out.SUMSNDS, 0.0);
            const ndsRaw = out.NDS;

            const parsedNds = parseInt(ndsRaw, 10);
            const exempt = /^без\s*ндс$/i.test(String(ndsRaw ?? '').trim());
            const explicitNds = Number.isInteger(parsedNds) && String(ndsRaw ?? '').trim() !== '';
            let nds = explicitNds ? parsedNds : 10;
            if (!explicitNds && rules.chkZeroVat && ((p2 > 0 && Math.abs(p2 - p2n) < 0.01) || (sumsnds === 0 && p2 > 0))) {
                nds = 0;
            }

            out.QNT = qnt;
            out.PRICE2 = p2;
            const unresolvedXml = out.UPD_IMPORTED === true && !exempt && ![0, 5, 7, 10, 18, 20, 22].includes(parsedNds);
            out.NDS = exempt || unresolvedXml ? ndsRaw : nds;
            if (exempt) nds = 0;

            if (!unresolvedXml && rules.chkAutoMath && mathPolicy === "strict" && p2 > 0) {
                const fin = PharmaMath.calculateLine(qnt, p2, nds);
                out.PRICE2N = fin.price2n;
                out.SUMSTR = fin.sumstr;
                out.SUMSNDS = fin.sumsnds;
            }

            // Восстановление цены изготовителя PRICE1 (для Триады Катрена)
            const p1 = PharmaMath.cleanDecimal(out.PRICE1, 0.0);
            if (!unresolvedXml && rules.chkAutoMath && p1 <= 0 && p2 > 0) {
                const ndsRate = 1.0 + (nds / 100.0);
                out.PRICE1 = PharmaMath.roundMoney(p2 / ndsRate);
                fixedCount++;
            }

            // ПАСС 7: Штрихкоды EAN-13 (GS1 Modulo-10) и генерация GTIN-14
            if (rules.chkEan13) {
                ['EAN13', 'GTIN'].forEach(field => {
                    if (!out[field]) return;
                    const repaired = GS1BarcodeValidator.repairEan13(out[field]);
                    if (repaired.isModified) {
                        out[field] = repaired.ean13;
                        fixedCount++;
                    }
                });
                const eanTokens = GS1BarcodeValidator.splitBarcodes(out.EAN13);
                if (!out.GTIN && eanTokens.length === 1 && GS1BarcodeValidator.validateEan13(eanTokens[0])) {
                    out.GTIN = `0${eanTokens[0]}`;
                    out.MARK = 1;
                    fixedCount++;
                }
            }

            // ПАСС 8: Очистка фиктивных GUID в SUBJID для НЕО-ФАРМ
            if (profileKey === "neofarm" || aggressive) {
                if (out.SUBJID && String(out.SUBJID).includes('00000000')) {
                    out.SUBJID = "";
                    fixedCount++;
                    logs.push(`Строка ${rowNum}: Поле SUBJID очищено от нулевого GUID`);
                }
            }

            // ПАСС 9: Strict Null для дат (аннулирование заглушек 1990 года)
            ['GDATE', 'DATEMADE', 'BILLDT', 'DATEZ', 'SERTDATE', 'PAYDATE', 'DATESALE'].forEach(dKey => {
                if (out[dKey]) {
                    const parsed = DateEngine.parseAnyDate(out[dKey]);
                    if (parsed !== out[dKey]) {
                        out[dKey] = parsed;
                        fixedCount++;
                    }
                }
            });

            // ПАСС 10: Безопасная байтовая обрезка текста под dBase III
            if (out.NAME && out.NAME.length > 250) {
                out.NAME = out.NAME.slice(0, 250).trim();
                fixedCount++;
            }

            return out;
        });

        logs.push(`Авторемонт: успешно обработано ${records.length} строк, устранено ${fixedCount} замечаний.`);
        return { repairedRecords, fixedCount, logs };
    }
}
