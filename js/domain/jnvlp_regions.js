/**
 * js/domain/jnvlp_regions.js - Региональные надбавки ЖНВЛП.
 *
 * Ставки и пороги ниже пока не подтверждены актуальными нормативными источниками.
 * До проверки источников они не используются для выводов о нарушении; для каждой
 * записи требуются sourceVerified, calculationVerified, ссылка на акт и период
 * его действия. calculationVerified охватывает ценовые пороги, базу расчета и НДС.
 *
 * Предполагаемая трехступенчатая шкала (также требует проверки):
 * - Категория 1: до 100 руб. включительно
 * - Категория 2: свыше 100 до 500 руб. включительно
 * - Категория 3: свыше 500 руб.
 * 
 * Developed by Alexander Talents Agency
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { PharmaMath } from '../engine/pharma_math.js';

export const JNVLP_REGIONAL_REGISTRY = {
    // 77 — г. Москва
    "77": {
        regionCode: "77",
        name: "г. Москва",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 15.0, tier2: 13.0, tier3: 10.0 },
        retail:    { tier1: 28.0, tier2: 24.0, tier3: 16.0 }
    },
    // 50 — Московская область
    "50": {
        regionCode: "50",
        name: "Московская область",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 14.0, tier2: 12.0, tier3: 9.5 },
        retail:    { tier1: 26.0, tier2: 22.0, tier3: 15.0 }
    },
    // 78 — г. Санкт-Петербург
    "78": {
        regionCode: "78",
        name: "г. Санкт-Петербург",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 13.5, tier2: 11.5, tier3: 9.0 },
        retail:    { tier1: 25.0, tier2: 21.0, tier3: 14.0 }
    },
    // 23 — Краснодарский край
    "23": {
        regionCode: "23",
        name: "Краснодарский край",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 14.5, tier2: 12.0, tier3: 9.0 },
        retail:    { tier1: 27.0, tier2: 23.0, tier3: 16.0 }
    },
    // 66 — Свердловская область
    "66": {
        regionCode: "66",
        name: "Свердловская область",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 15.0, tier2: 12.5, tier3: 9.5 },
        retail:    { tier1: 28.0, tier2: 23.5, tier3: 16.5 }
    },
    // 54 — Новосибирская область
    "54": {
        regionCode: "54",
        name: "Новосибирская область",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 16.0, tier2: 13.0, tier3: 10.0 },
        retail:    { tier1: 29.0, tier2: 24.0, tier3: 17.0 }
    },
    // 63 — Самарская область
    "63": {
        regionCode: "63",
        name: "Самарская область",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 15.0, tier2: 12.0, tier3: 9.0 },
        retail:    { tier1: 27.0, tier2: 22.0, tier3: 15.5 }
    },
    // 16 — Республика Татарстан
    "16": {
        regionCode: "16",
        name: "Республика Татарстан",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 14.0, tier2: 11.5, tier3: 9.0 },
        retail:    { tier1: 26.0, tier2: 21.5, tier3: 15.0 }
    },
    // 24 — Красноярский край (базовые районы без крайнего севера)
    "24": {
        regionCode: "24",
        name: "Красноярский край",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 17.0, tier2: 14.0, tier3: 11.0 },
        retail:    { tier1: 30.0, tier2: 25.0, tier3: 18.0 }
    },
    // 89 — ЯНАО (Район Крайнего Севера с повышенным коэффициентом)
    "89": {
        regionCode: "89",
        name: "Ямало-Ненецкий АО (Крайний Север)",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 24.0, tier2: 20.0, tier3: 16.0 },
        retail:    { tier1: 42.0, tier2: 36.0, tier3: 28.0 }
    },
    // Усредненный профиль-заглушка; не используется для юридической проверки.
    "default": {
        regionCode: "default",
        name: "РФ (Базовый усредненный)",
        sourceVerified: false,
        calculationVerified: false,
        wholesale: { tier1: 15.0, tier2: 12.5, tier3: 9.5 },
        retail:    { tier1: 27.0, tier2: 23.0, tier3: 16.0 }
    }
};

export class JnvlpRegulatoryEngine {
    /**
     * Определение ценовой ступени ЖНВЛП (1, 2 или 3) по зарегистрированной цене производителя
     * @param {number} registeredPrice 
     * @returns {number} 1 | 2 | 3
     */
    static getPriceTier(registeredPrice) {
        const p = PharmaMath.cleanDecimal(registeredPrice, 0.0);
        if (p <= 100.00) return 1;
        if (p <= 500.00) return 2;
        return 3;
    }

    /**
     * Поиск региона только по явно заданному коду субъекта РФ.
     * ИНН и PODRCD сами по себе не подтверждают место реализации.
     * @param {string} [regionCode]
     * @returns {Object|null} Конфигурация региона
     */
    static resolveRegion(regionCode = '') {
        const code = String(regionCode || '').trim();
        return JNVLP_REGIONAL_REGISTRY[code] || null;
    }

    /**
     * Расчет предельной надбавки и максимальной отпускной цены
     * @param {number} regPrice - Зарегистрированная цена производителя
     * @param {string} [regionKey='default'] - Код региона (77, 50, 78 и т.д.)
     * @param {'wholesale'|'retail'} [channel='wholesale'] - Канал сбыта
     * @param {number} [producerActualPrice=null] - Фактическая цена производителя в накладной
     * @returns {{ isSupported: boolean, tier: number, maxMarkupPct: number, maxPriceNoVat: number, maxPriceWithVat: number, regionName: string }}
     */
    static calculatePriceCeiling(regPrice, regionKey = 'default', channel = 'wholesale', producerActualPrice = null) {
        const reg = PharmaMath.cleanDecimal(regPrice, 0.0);
        if (reg <= 0) {
            return {
                isSupported: false,
                tier: 1,
                maxMarkupPct: 0,
                maxPriceNoVat: 0,
                maxPriceWithVat: 0,
                regionName: 'Не ЖНВЛП'
            };
        }

        const region = this.resolveRegion(regionKey);
        const isIsoDate = value => {
            if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
            const [year, month, day] = value.split('-').map(Number);
            const parsed = new Date(year, month - 1, day);
            return parsed.getFullYear() === year &&
                parsed.getMonth() === month - 1 &&
                parsed.getDate() === day;
        };
        const now = new Date();
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const hasCurrentSource = region &&
            region.sourceVerified === true &&
            region.calculationVerified === true &&
            typeof region.sourceUrl === 'string' &&
            region.sourceUrl.startsWith('https://') &&
            typeof region.sourceAct === 'string' &&
            Boolean(region.sourceAct.trim()) &&
            isIsoDate(region.validFrom) &&
            region.validFrom <= today &&
            Object.prototype.hasOwnProperty.call(region, 'validTo') &&
            (region.validTo === null || (
                isIsoDate(region.validTo) &&
                region.validTo >= today
            ));
        if (!hasCurrentSource) {
            return {
                isSupported: false,
                tier: this.getPriceTier(reg),
                maxMarkupPct: 0,
                maxPriceNoVat: 0,
                maxPriceWithVat: 0,
                regionName: region ? region.name : 'Регион не указан'
            };
        }

        const tier = this.getPriceTier(reg);
        const tierKey = `tier${tier}`;
        const maxMarkupPct = region[channel]?.[tierKey];
        if (!Number.isFinite(maxMarkupPct)) {
            return {
                isSupported: false,
                tier,
                maxMarkupPct: 0,
                maxPriceNoVat: 0,
                maxPriceWithVat: 0,
                regionName: region.name
            };
        }

        // Расчетная модель должна быть отдельно подтверждена для применимого порядка.
        const maxMarkupRub = PharmaMath.roundMoney(reg * (maxMarkupPct / 100.0));

        const baseProducer = producerActualPrice && producerActualPrice > 0 
            ? Math.min(producerActualPrice, reg) 
            : reg;

        const maxPriceNoVat = PharmaMath.roundMoney(baseProducer + maxMarkupRub);
        const maxPriceWithVat = PharmaMath.roundMoney(maxPriceNoVat * 1.10);

        return {
            isSupported: true,
            tier,
            maxMarkupPct,
            maxPriceNoVat,
            maxPriceWithVat,
            regionName: region.name
        };
    }

    /**
     * Построчная проверка превышения оптовой цены в накладной
     * @param {number} price2n - Отпускная цена оптовика без НДС
     * @param {number} regprc - Зарегистрированная цена производителя
     * @param {string} [regionKey='default'] - Код региона
     * @param {number} [price1=null] - Фактическая цена производителя
     * @returns {{ isSupported: boolean, isExceeded: boolean, diffRub: number, limitPrice: number, message: string }}
     */
    static auditRowPrice(price2n, regprc, regionKey = 'default', price1 = null) {
        const p2n = PharmaMath.cleanDecimal(price2n, 0.0);
        const reg = PharmaMath.cleanDecimal(regprc, 0.0);

        if (reg <= 0 || p2n <= 0) {
            return { isSupported: false, isExceeded: false, diffRub: 0, limitPrice: 0, message: "" };
        }

        const ceiling = this.calculatePriceCeiling(reg, regionKey, 'wholesale', price1);
        if (!ceiling.isSupported) {
            return {
                isSupported: false,
                isExceeded: false,
                diffRub: 0,
                limitPrice: 0,
                message: `Нет подтвержденного регионального лимита для ${ceiling.regionName}.`
            };
        }

        if (p2n > ceiling.maxPriceNoVat) {
            const diff = PharmaMath.roundMoney(p2n - ceiling.maxPriceNoVat);
            return {
                isSupported: true,
                isExceeded: true,
                diffRub: diff,
                limitPrice: ceiling.maxPriceNoVat,
                message: `Превышение ЖНВЛП (${ceiling.regionName}): +${diff.toFixed(2)} ₽ к лимиту ${ceiling.maxPriceNoVat.toFixed(2)} ₽ (Ступень ${ceiling.tier}, надбавка макс. ${ceiling.maxMarkupPct}%)`
            };
        }

        return { isSupported: true, isExceeded: false, diffRub: 0, limitPrice: ceiling.maxPriceNoVat, message: "" };
    }
}