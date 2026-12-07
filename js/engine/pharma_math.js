/**
 * js/engine/pharma_math.js - Финансово-фармацевтический модуль расчетов и GS1 Modulo-10.
 * Реализует:
 * - Банковское округление (ROUND_HALF_UP);
 * - Дельта-расчет НДС (SUMSTR = SUM_NO_NDS + SUMSNDS);
 * - Вспомогательные финансовые расчеты (юридические пределы проверяет региональный движок);
 * - Универсальный алгоритм контрольных сумм GS1 Modulo-10.
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

export class PharmaMath {
    static cleanDecimal(val, defaultVal = 0.0) {
        if (val === null || val === undefined) return defaultVal;
        if (typeof val === 'number') return isNaN(val) ? defaultVal : val;

        let s = String(val).trim();
        if (!s || /^(none|null|nan|-|б\/ц|бесплатно)$/i.test(s)) return defaultVal;

        // Защита от дат
        if (/\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/.test(s)) return defaultVal;

        s = s.replace(/[₽$€]|руб\.?|kop\.?/gi, '')
             .replace(/[\s\xa0\u200b']/g, '')
             .replace(',', '.');

        s = s.replace(/[^\d.-]/g, '');
        if (s.indexOf('.') !== s.lastIndexOf('.')) {
            const parts = s.split('.');
            s = parts.slice(0, -1).join('') + '.' + parts[parts.length - 1];
        }

        const num = parseFloat(s);
        return isNaN(num) ? defaultVal : num;
    }

    static roundMoney(val) {
        const num = this.cleanDecimal(val);
        return Math.round((num + Number.EPSILON) * 100) / 100;
    }

    static calculateLine(qnt, price2, ndsPercent = 10) {
        const q = this.cleanDecimal(qnt, 1.0);
        const p2 = this.roundMoney(price2);
        const nds = this.cleanDecimal(ndsPercent, 10.0);

        if (q <= 0 || p2 <= 0) {
            return { price2n: 0.0, sumstr: 0.0, sumsnds: 0.0 };
        }

        const sumstr = this.roundMoney(q * p2);

        if (nds === 0) {
            return { price2n: p2, sumstr: sumstr, sumsnds: 0.0 };
        }

        const ndsRate = 1.0 + (nds / 100.0);
        const price2n = this.roundMoney(p2 / ndsRate);
        const sumNoNds = this.roundMoney(sumstr / ndsRate);
        const sumsnds = this.roundMoney(sumstr - sumNoNds);

        return { price2n, sumstr, sumsnds };
    }

    static checkJnvlpCeiling(price2n, regprc, maxMarkupPercent) {
        if (!Number.isFinite(maxMarkupPercent) || maxMarkupPercent < 0) {
            throw new RangeError('Для расчета ЖНВЛП требуется явно заданная подтвержденная надбавка.');
        }

        const p2n = this.cleanDecimal(price2n);
        const reg = this.cleanDecimal(regprc);
        if (reg <= 0 || p2n <= 0) return { isExceeded: false, message: "" };

        const ceiling = this.roundMoney(reg * (1.0 + maxMarkupPercent / 100.0));
        if (p2n > ceiling) {
            const diff = this.roundMoney(p2n - ceiling);
            return {
                isExceeded: true,
                message: `Превышение цены ЖНВЛП на ${diff.toFixed(2)} руб. (Лимит: ${ceiling.toFixed(2)} руб.)`
            };
        }
        return { isExceeded: false, message: "" };
    }
}

export class GS1BarcodeValidator {
    static cleanBarcodeToken(value) {
        return String(value === null || value === undefined ? '' : value).trim().replace(/\.0$/, '');
    }

    static splitBarcodes(value) {
        const raw = String(value === null || value === undefined ? '' : value).trim();
        if (!raw) return [];
        if (this.isPlaceholderBarcode(raw)) return [this.cleanBarcodeToken(raw)];
        return raw.split(/[,;|\/\\\s]+/).map(token => this.cleanBarcodeToken(token)).filter(Boolean);
    }

    static isPlaceholderBarcode(value) {
        const token = this.cleanBarcodeToken(value).toLowerCase();
        if (!token || /^(?:0|нет|none|null|n\/a|na|[-—]+|б\/к|без штрихкода|нет штрихкода|нет данных|не указан|отсутствует)$/.test(token)) return true;
        if (!/^\d+$/.test(token)) return false;
        return /^0+$/.test(token) ||
            (/^(\d)\1+$/.test(token) && token.length >= 8) ||
            /^(?:12345678|1234567890123|12345678901234)$/.test(token);
    }

    static calculateModulo10(digitsStr) {
        const clean = String(digitsStr || '').replace(/\D/g, '');
        if (!clean) return "";

        let sum = 0;
        const len = clean.length;
        for (let i = 0; i < len; i++) {
            const d = parseInt(clean[len - 1 - i], 10);
            const weight = (i % 2 === 0) ? 3 : 1;
            sum += d * weight;
        }

        const checkDigit = (10 - (sum % 10)) % 10;
        return String(checkDigit);
    }

    static validateEan13(ean) {
        const clean = this.cleanBarcodeToken(ean);
        if (!/^\d+$/.test(clean)) return false;
        if (clean.length !== 13) return false;
        return clean[12] === this.calculateModulo10(clean.slice(0, 12));
    }

    static validateEan8(ean) {
        const clean = this.cleanBarcodeToken(ean);
        if (!/^\d{8}$/.test(clean)) return false;
        return clean[7] === this.calculateModulo10(clean.slice(0, 7));
    }

    static validateGtin14(gtin) {
        const clean = this.cleanBarcodeToken(gtin);
        if (!/^\d{14}$/.test(clean)) return false;
        return clean[13] === this.calculateModulo10(clean.slice(0, 13));
    }

    static validateBarcode(value) {
        const clean = this.cleanBarcodeToken(value);
        if (this.isPlaceholderBarcode(clean)) return true;
        if (!/^\d+$/.test(clean)) return false;
        if (clean.length === 8) return this.validateEan8(clean);
        if (clean.length === 13) return this.validateEan13(clean);
        if (clean.length === 14) return this.validateGtin14(clean);
        return false;
    }

    static getBarcodeType(value) {
        const length = this.cleanBarcodeToken(value).length;
        if (length === 8) return 'EAN-8';
        if (length === 13) return 'EAN-13';
        if (length === 14) return 'GTIN-14';
        return 'GS1';
    }

    static repairBarcode(value) {
        const raw = String(value === null || value === undefined ? '' : value).trim();
        const clean = this.cleanBarcodeToken(raw);
        if (this.isPlaceholderBarcode(clean) || !/^\d+$/.test(clean)) {
            return { barcode: raw, isModified: false, desc: '' };
        }
        if (this.validateBarcode(clean)) {
            return { barcode: clean, isModified: clean !== raw, desc: 'Штрихкод GS1 валиден' };
        }

        let repaired = clean;
        let desc = '';
        if (clean.length === 7) {
            repaired = `${clean}${this.calculateModulo10(clean)}`;
            desc = 'Рассчитана контрольная сумма EAN-8';
        } else if (clean.length === 8) {
            repaired = `${clean.slice(0, 7)}${this.calculateModulo10(clean.slice(0, 7))}`;
            desc = 'Исправлена контрольная сумма EAN-8';
        } else if (clean.length === 12) {
            repaired = `${clean}${this.calculateModulo10(clean)}`;
            desc = 'Рассчитана контрольная сумма EAN-13';
        } else if (clean.length === 13) {
            repaired = `${clean.slice(0, 12)}${this.calculateModulo10(clean.slice(0, 12))}`;
            desc = 'Исправлена контрольная сумма EAN-13';
        } else if (clean.length === 14) {
            repaired = `${clean.slice(0, 13)}${this.calculateModulo10(clean.slice(0, 13))}`;
            desc = 'Исправлена контрольная сумма GTIN-14';
        } else if (clean.length > 0 && clean.length < 12) {
            const padded = clean.padStart(12, '0');
            repaired = `${padded}${this.calculateModulo10(padded)}`;
            desc = 'Дополнен нулями до EAN-13';
        } else {
            return { barcode: raw, isModified: false, desc: '' };
        }

        return { barcode: repaired, isModified: repaired !== raw, desc };
    }

    static repairEan13(val) {
        const raw = String(val === null || val === undefined ? '' : val).trim();
        const parts = raw.split(/([,;|\/\\\s]+)/);
        let isModified = false;
        const descriptions = [];
        const repairedValue = parts.map(part => {
            if (/^[,;|\/\\\s]+$/.test(part)) return part;
            const result = this.repairBarcode(part);
            if (result.isModified) isModified = true;
            if (result.desc && !descriptions.includes(result.desc)) descriptions.push(result.desc);
            return result.barcode;
        }).join('');
        return { ean13: repairedValue, isModified, desc: descriptions.join('; ') };
    }
}