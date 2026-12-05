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

    getById(id) {
        return DRIVERS.find(d => d.id === id) || NaklFormatDriver;
    },

    getAll() {
        return [...DRIVERS];
    }
};