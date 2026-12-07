/**
 * js/domain/formats/format_registry.js - Реестр стратегий DBF-форматов PharmaGate WebOS.
 * Developed by Alexander Talents Agency
 */

import { PriceFormatDriver } from './price_format.js';
import { OtkazFormatDriver } from './otkaz_format.js';
import { NaklFormatDriver } from './nakl_format.js';

const DRIVERS = [
    PriceFormatDriver,
    OtkazFormatDriver,
    NaklFormatDriver // Базовый формат по умолчанию
];

export const FormatRegistry = {
    detectByFields(fields) {
        if (!Array.isArray(fields) || fields.length === 0) return NaklFormatDriver;
        const names = fields.map(f => (typeof f === 'string' ? f : (f.name || '')));
        return DRIVERS.find(d => d.detect(names)) || NaklFormatDriver;
    },

    scoreFormat(headers = [], fileName = '', sampleRecords = []) {
        const rawList = (headers || []).map(h => String(h || '').trim().toUpperCase());
        const upperSet = new Set(rawList);
        const joined = rawList.join(' | ');
        const lowerFile = String(fileName || '').toLowerCase();

        let priceScore = 0;
        let otkazScore = 0;
        let naklScore = 0;

        // 1. Подсказка по имени файла
        if (/price|прайс|ost|остат/.test(lowerFile)) priceScore += 35;
        if (/otkaz|отказ|дефект/.test(lowerFile)) otkazScore += 45;
        if (/nakl|накл|upd|упд|torg|торг/.test(lowerFile)) naklScore += 25;

        // 2. Характерные колонки прайса
        const hasName = upperSet.has('NAME') || /НАИМЕН|ТОВАР|ПРЕПАРАТ/.test(joined);
        const hasPlainPrice = upperSet.has('PRICE') || (/(?:^|\|\s*)ЦЕНА(?:\s*\||$)/.test(joined) && !/НДС|ИЗГОТ|ПРОИЗВ/.test(joined));
        const hasNaklCols = upperSet.has('NDOC') || upperSet.has('DATEDOC') || upperSet.has('SUMSTR') || upperSet.has('BILLNUM') ||
                            /НОМЕР\s*НАКЛ|ДАТА\s*НАКЛ|СУММА\s*С\s*НДС|СЧЕТ|С\/Ф/.test(joined);
        const hasOtkazCols = upperSet.has('DATEEXP') || (upperSet.has('NUMZ') && upperSet.has('PODR') && !upperSet.has('NDOC')) ||
                             /ДАТА\s*ОТКАЗ|ОТКАЗ/.test(joined);

        if (hasOtkazCols) otkazScore += 60;
        if (hasNaklCols) naklScore += 60;
        if (hasName && hasPlainPrice && !hasNaklCols && !hasOtkazCols) priceScore += 55;
        else if (hasName && !hasNaklCols && !hasOtkazCols) priceScore += 30;

        // 3. Проверка содержимого первых строк
        if (Array.isArray(sampleRecords) && sampleRecords.length > 0 && !hasNaklCols) {
            const sample = sampleRecords.slice(0, 5);
            const noNdoc = sample.every(r => !r.NDOC && !r.SUMSTR);
            if (noNdoc) priceScore += 20;
        }

        if (otkazScore >= priceScore && otkazScore >= naklScore && otkazScore >= 50) {
            return {
                driverId: 'otkaz',
                confidence: Math.min(100, otkazScore),
                reason: 'обнаружены поля дефектуры/отказов (DATEEXP / отказ) без реквизитов накладной'
            };
        }

        if (priceScore > naklScore && priceScore >= 50) {
            return {
                driverId: 'price',
                confidence: Math.min(100, priceScore),
                reason: 'отсутствуют реквизиты накладной (NDOC / DATEDOC / SUMSTR), структура похожа на прайс-лист'
            };
        }

        return {
            driverId: 'nakl',
            confidence: Math.min(100, Math.max(naklScore, 60)),
            reason: 'стандартная структура накладной'
        };
    },

    getById(id) {
        return DRIVERS.find(d => d.id === id) || NaklFormatDriver;
    },

    getAll() {
        return [...DRIVERS];
    }
};