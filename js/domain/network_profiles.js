/**
 * js/domain/network_profiles.js - Профили сетей РФ и многофакторный скоринг.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { getNaklSchema } from './models.js';

const field = (name, type, length, decimal = 0) => ({ name, type, length, decimal });

const STOLICHKI_DBF_FIELDS = Object.freeze(
    getNaklSchema().fields.map(field => Object.freeze({
        name: field.name,
        type: field.type,
        length: field.length,
        decimal: field.decimal
    }))
);

const STOLETOV_DBF_FIELDS = Object.freeze([
    field('NDOC', 'C', 254),
    field('DATEDOC', 'D', 8),
    field('CODEPST', 'C', 13),
    field('EAN13', 'C', 13),
    field('PRICE1', 'C', 10),
    field('PRICE1N', 'C', 10),
    field('PRICE2', 'C', 10),
    field('PRICE2N', 'C', 10),
    field('QNT', 'C', 10),
    field('SER', 'C', 20),
    field('GDATE', 'D', 8),
    field('DATEMADE', 'D', 8),
    field('NAME', 'C', 80),
    field('CNTR', 'C', 40),
    field('FIRM', 'C', 40),
    field('QNTPACK', 'C', 8),
    field('NDS', 'C', 10),
    field('GNVLS', 'C', 1),
    field('REGPRC', 'C', 10),
    field('DATEPRC', 'D', 8),
    field('NUMGTD', 'C', 30),
    field('SERTIF', 'C', 80),
    field('SERTDATE', 'D', 8),
    field('SERTORG', 'C', 40),
    field('SUMPAY', 'N', 19, 5),
    field('PODRCD', 'C', 12),
    field('NUMZ', 'C', 12),
    field('DATEZ', 'D', 8),
    field('BILLNUM', 'N', 19, 5),
    field('BILLDT', 'D', 8),
    field('DCONCEPT', 'D', 8),
    field('SERTDATV', 'D', 8),
    field('SERTTIP', 'C', 40),
    field('SERTVLAD', 'C', 80),
    field('MDLP', 'C', 1),
    field('GTIN', 'C', 14),
    field('SUBID', 'C', 14),
    field('DATESALE', 'D', 8)
].map(Object.freeze));

export const NETWORK_PROFILES = {
    "stolichki": {
        title: "🏥 АС «Столички»",
        targetEncoding: "cp866",
        langByte: 0x26,
        description: "DBF-структура по рабочему файлу 712.dbf.",
        filenamePattern: "{NDOC}.dbf",
        fileNameFromInvoiceNumber: true,
        dbfFields: STOLICHKI_DBF_FIELDS
    },
    "doctor_stoletov": {
        title: "🏥 Доктор Столетов / Самсон-Фарма",
        targetEncoding: "cp866",
        langByte: 0x00,
        description: "DBF-структура по рабочему файлу 702.DBF.",
        filenamePattern: "{NDOC}.dbf",
        fileNameFromInvoiceNumber: true,
        dbfFields: STOLETOV_DBF_FIELDS,
        dbfAliases: { SUMPAY: 'SUMSTR' }
    },
    "neofarm": {
        title: "🏥 НЕО-ФАРМ / Солнечные Аптеки",
        targetEncoding: "cp866",
        langByte: 0x26,
        description: "Пустой SUBJID при отсутствии МДЛП, автозамена пустых ГТД на 'б/гтд'.",
        filenamePattern: "nakl_{NDOC}_{DATEDOC}.dbf",
        cleanSubjidGuid: true,
        gtdDomesticFallback: true
    },
    "rigla": {
        title: "🏥 Ригла / Будь Здоров / Живика",
        targetEncoding: "cp866",
        langByte: 0x26,
        description: "Точность сумм SUMSTR = QNT * PRICE2 строго 2 знака, синхронизация шапки.",
        filenamePattern: "nakl_{NDOC}_{DATEDOC}.dbf",
        strictMath: true
    },
    "katren": {
        title: "🏥 Катрен / Аптека.ру",
        targetEncoding: "cp866",
        langByte: 0x26,
        description: "Обязательное присутствие Триады Катрена: серия SER, срок GDATE и цена изготовителя PRICE1.",
        filenamePattern: "nakl_{NDOC}_{DATEDOC}.dbf",
        requireTriad: true
    },
    "pharm366": {
        title: "🏥 36.6 / Горздрав / A.v.e",
        targetEncoding: "cp866",
        langByte: 0x26,
        description: "Формат дат строго YYYYMMDD, проверка контрольных сумм GTIN-14, санация кавычек.",
        filenamePattern: "nakl_{NDOC}_{DATEDOC}.dbf"
    },
    "april": {
        title: "🏥 Аптечная Сеть «Апрель»",
        targetEncoding: "cp866",
        langByte: 0x26,
        description: "Строгий формат имени файла {PODRCD}_{NDOC}.dbf.",
        filenamePattern: "{PODRCD}_{NDOC}.dbf"
    },
    "universal_1251": {
        title: "🌐 Универсальный (Windows CP1251)",
        targetEncoding: "windows-1251",
        langByte: 0x25,
        description: "Кодировка ANSI (CP1251) для прямого импорта в 1С:Предприятие 7.7 / 8.3.",
        filenamePattern: "nakl_{NDOC}_{DATEDOC}.dbf"
    }
};

export class ProfileManager {
    static getProfile(key = "neofarm") {
        return NETWORK_PROFILES[key] || NETWORK_PROFILES["neofarm"];
    }

    static getDbfFields(key, schema) {
        const profile = this.getProfile(key);
        const fields = profile.dbfFields || schema.fields;
        return fields.map(field => ({
            name: field.name,
            type: field.type,
            length: field.length,
            decimal: field.decimal
        }));
    }

    static serializeRecords(key, records) {
        const profile = this.getProfile(key);
        if (!profile.dbfAliases && key !== 'doctor_stoletov') return records;

        return records.map(record => {
            const serialized = { ...record };
            Object.entries(profile.dbfAliases || {}).forEach(([target, source]) => {
                if (serialized[target] === undefined) serialized[target] = record[source];
            });
            if (serialized.MDLP === undefined && record.MARK !== undefined) {
                serialized.MDLP = Number(record.MARK) > 0 ? String(record.MARK) : '';
            }
            return serialized;
        });
    }

    static getOutputFileName(key, fallback, records) {
        const profile = this.getProfile(key);
        if (!profile.fileNameFromInvoiceNumber || !records.length) return fallback;
        const documentNumber = String(records[0].NDOC || '').trim();
        const safeNumber = documentNumber.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
        return safeNumber ? `${safeNumber}.dbf` : fallback;
    }

    static detectBestProfile(headers, records, metaHeader = {}) {
        const fieldNames = new Set((headers || []).map(field => String(field).trim().toUpperCase()));
        if (fieldNames.has('PRICE1N') && fieldNames.has('SUMPAY') && fieldNames.has('DCONCEPT')) {
            return "doctor_stoletov";
        }

        const rcvInn = String(metaHeader.RCV_INN || (records[0] ? records[0].RCV_INN : '') || '').trim();
        const rcvName = String(metaHeader.RCV_NAME || (records[0] ? records[0].RCV_NAME : '') || '').toLowerCase();

        if (rcvName.includes("столички")) return "stolichki";
        if (rcvName.includes("столетов") || rcvName.includes("самсон")) return "doctor_stoletov";
        if (rcvInn === "7734123456" || rcvName.includes("нео-фарм") || rcvName.includes("солнечные")) return "neofarm";
        if (rcvInn === "7724211234" || rcvName.includes("ригла") || rcvName.includes("живика")) return "rigla";
        if (rcvInn === "7705123456" || rcvName.includes("36.6") || rcvName.includes("горздрав")) return "pharm366";
        if (rcvName.includes("апрель")) return "april";
        if (rcvName.includes("катрен")) return "katren";

        const podrcd = String(records[0] ? records[0].PODRCD : '').toUpperCase();
        if (podrcd === '77216') return "stolichki";
        if (podrcd.startsWith('APR_')) return "april";
        if (podrcd.startsWith('366_') || podrcd.startsWith('GZ_')) return "pharm366";

        return "neofarm";
    }
}