/**
 * js/domain/models.js - Канонические структуры данных, схемы NAKL, ORDER, OTKAZ, UPD.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

export class FieldRule {
    constructor(name, type, length, decimal = 0, required = false, userName = "", defaultValue = null, synonyms = []) {
        this.name = name.toUpperCase();
        this.type = type.toUpperCase();
        this.length = length;
        this.decimal = decimal;
        this.required = required;
        this.userName = userName || name;
        this.defaultValue = defaultValue;
        this.synonyms = synonyms.map(s => s.toUpperCase());
    }
}

export class DocumentSchema {
    constructor(name, title, headerFields, fields) {
        this.name = name;
        this.title = title;
        this.headerFields = headerFields;
        this.fields = fields;
    }
}

export class ValidationIssue {
    constructor(severity, field, rowIndex, userText, techText, code = "ERR_GENERAL", fixable = true) {
        this.severity = severity; // 'CRITICAL', 'WARNING', 'INFO'
        this.field = field;
        this.rowIndex = rowIndex;
        this.userText = userText;
        this.techText = techText;
        this.code = code;
        this.fixable = fixable;
    }
}

/**
 * Эталонная структура прайс-листа PRICE.DBF (dBase III, CP866).
 * ВАЖНО: в реальных прайсах QNT / PRICE / RATEPACK хранятся как ТЕКСТ (C 254),
 * поэтому не приводим их к Numeric — иначе 1С/АРМ аптеки прочитает файл неверно.
 */
export const PRICE_REFERENCE_FIELDS = Object.freeze([
    { name: "CODEPST", type: "C", length: 254, decimal: 0, userName: "Артикул поставщика" },
    { name: "NAME", type: "C", length: 254, decimal: 0, userName: "Наименование препарата" },
    { name: "CNTR", type: "C", length: 254, decimal: 0, userName: "Страна происхождения" },
    { name: "FIRM", type: "C", length: 254, decimal: 0, userName: "Фирма-изготовитель" },
    { name: "QNTPACK", type: "C", length: 254, decimal: 0, userName: "Количество в упаковке" },
    { name: "EAN13", type: "C", length: 254, decimal: 0, userName: "Штрихкод EAN-13" },
    { name: "GTIN", type: "C", length: 254, decimal: 0, userName: "GTIN" },
    { name: "GDATE", type: "D", length: 8, decimal: 0, userName: "Срок годности" },
    { name: "QNT", type: "C", length: 254, decimal: 0, userName: "Количество" },
    { name: "PRICE", type: "C", length: 254, decimal: 0, userName: "Цена" },
    { name: "RATEPACK", type: "C", length: 254, decimal: 0, userName: "Кратность упаковки" }
]);

/** Колонки, по которым прайс отличается от накладной. */
export const PRICE_SIGNATURE = Object.freeze(["CODEPST", "NAME", "FIRM", "QNT", "PRICE"]);

/** Колонки накладной, которых в прайсе быть не должно. */
export const NAKL_EXCLUSIVE_COLUMNS = Object.freeze(["NDOC", "DATEDOC", "SUMSTR", "SUMSNDS", "BILLNUM", "NUMZ", "PODRCD", "SERTIF"]);

/**
 * Строгая схема прайс-листа с типами/длинами эталонного файла.
 * @returns {DocumentSchema}
 */
export function getPriceSchema() {
    return new DocumentSchema(
        "price",
        "Прайс-лист поставщика (PRICE.DBF)",
        ["CODEPST", "NAME", "GDATE"],
        PRICE_REFERENCE_FIELDS.map(f => new FieldRule(
            f.name, f.type, f.length, f.decimal,
            ["CODEPST", "NAME", "PRICE"].includes(f.name),
            f.userName,
            f.type === "D" ? null : "",
            [f.name, f.userName]
        ))
    );
}

/**
 * Собирает схему по фактическому заголовку импортированного DBF,
 * сохраняя длины/типы исходного файла (а не эталонные).
 * @param {Array<{name:string,type:string,length:number,decimal:number}>} dbfFields
 */
export function buildSchemaFromDbfFields(dbfFields, name = "price", title = "Прайс-лист (PRICE.DBF)") {
    const fields = (dbfFields || []).map(f => {
        const ref = PRICE_REFERENCE_FIELDS.find(r => r.name === String(f.name).toUpperCase());
        return new FieldRule(
            f.name,
            f.type || "C",
            f.length || 1,
            f.decimal || 0,
            false,
            ref ? ref.userName : f.name,
            f.type === "D" ? null : "",
            [f.name]
        );
    });
    return new DocumentSchema(name, title, fields.slice(0, 3).map(f => f.name), fields);
}

/**
 * Определяет, является ли набор колонок прайс-листом (а не накладной).
 * @param {string[]} columnNames
 */
export function isPriceColumns(columnNames) {
    const cols = (columnNames || []).map(c => String(c).trim().toUpperCase());
    if (cols.length === 0) return false;
    const hasSignature = PRICE_SIGNATURE.every(sig => cols.includes(sig));
    const hasNaklOnly = NAKL_EXCLUSIVE_COLUMNS.some(col => cols.includes(col));
    return hasSignature && !hasNaklOnly;
}

/**
 * Детектор по первой записи (для случаев, когда заголовок потерян/переименован).
 */
export function isPriceLikeRecord(record) {
    if (!record || typeof record !== "object") return false;
    return isPriceColumns(Object.keys(record));
}

export function getNaklSchema() {
    return new DocumentSchema(
        "nakl",
        "Приходная накладная поставщика (NAKL)",
        ["NDOC", "DATEDOC", "PODRCD", "BILLNUM", "BILLDT", "DATEZ", "NUMZ"],
        [
            new FieldRule("NDOC", "C", 20, 0, true, "Номер накладной", "1", ["NDOC", "НОМЕР НАКЛАДНОЙ", "№ ДОК"]),
            new FieldRule("DATEDOC", "D", 8, 0, true, "Дата накладной", null, ["DATEDOC", "ДАТА НАКЛАДНОЙ"]),
            new FieldRule("CODEPST", "C", 36, 0, true, "Артикул поставщика", "000001", ["CODEPST", "АРТИКУЛ", "КОД ТОВАРА"]),
            new FieldRule("EAN13", "C", 13, 0, true, "Штрихкод EAN-13", "", ["EAN13", "ШТРИХКОД", "BARCODE"]),
            new FieldRule("PRICE1", "N", 15, 2, true, "Цена изготовителя", 0.0, ["PRICE1", "ЦЕНА ИЗГОТОВИТЕЛЯ"]),
            new FieldRule("PRICE2", "N", 15, 2, true, "Цена отпускная с НДС", 0.0, ["PRICE2", "ЦЕНА С НДС", "ЦЕНА"]),
            new FieldRule("PRICE2N", "N", 15, 2, true, "Цена без НДС", 0.0, ["PRICE2N", "ЦЕНА БЕЗ НДС"]),
            new FieldRule("QNT", "N", 9, 2, true, "Количество", 1.0, ["QNT", "КОЛИЧЕСТВО", "КОЛ-ВО"]),
            new FieldRule("SER", "C", 25, 0, true, "Серия партии", "б/с", ["SER", "СЕРИЯ", "ПАРТИЯ"]),
            new FieldRule("GDATE", "D", 8, 0, true, "Срок годности", null, ["GDATE", "СРОК ГОДНОСТИ", "ГОДЕН ДО"]),
            new FieldRule("DATEMADE", "D", 8, 0, false, "Дата выпуска", null, ["DATEMADE", "ДАТА ВЫПУСКА"]),
            new FieldRule("NAME", "C", 250, 0, true, "Наименование препарата", "", ["NAME", "НАИМЕНОВАНИЕ", "ТОВАР"]),
            new FieldRule("CNTR", "C", 150, 0, true, "Страна происхождения", "Россия", ["CNTR", "СТРАНА"]),
            new FieldRule("FIRM", "C", 250, 0, false, "Фирма-изготовитель", "-", ["FIRM", "ПРОИЗВОДИТЕЛЬ"]),
            new FieldRule("NDS", "N", 3, 0, false, "Ставка НДС %", 10, ["NDS", "НДС", "СТАВКА НДС"]),
            new FieldRule("REGPRC", "N", 9, 2, false, "Реестровая цена ЖНВЛП", 0.0, ["REGPRC", "ЖНВЛП"]),
            new FieldRule("NUMGTD", "C", 30, 0, true, "Номер ГТД / РУ", "б/гтд", ["NUMGTD", "ГТД", "РУ"]),
            new FieldRule("SERTIF", "C", 180, 0, false, "Сертификат / РУ", "-", ["SERTIF", "СЕРТИФИКАТ"]),
            new FieldRule("SUMSTR", "N", 15, 2, true, "Сумма с НДС", 0.0, ["SUMSTR", "СУММА С НДС", "ВСЕГО"]),
            new FieldRule("PODRCD", "C", 25, 0, true, "Код аптеки", "001", ["PODRCD", "КОД АПТЕКИ"]),
            new FieldRule("BILLNUM", "C", 20, 0, true, "Номер с/ф", "1", ["BILLNUM", "НОМЕР С/Ф"]),
            new FieldRule("BILLDT", "D", 8, 0, true, "Дата с/ф", null, ["BILLDT", "ДАТА С/Ф"]),
            new FieldRule("NUMZ", "N", 12, 0, true, "Номер заказа", 1, ["NUMZ", "НОМЕР ЗАКАЗА"]),
            new FieldRule("DATEZ", "D", 8, 0, true, "Дата заказа", null, ["DATEZ", "ДАТА ЗАКАЗА"]),
            new FieldRule("SUMSNDS", "N", 15, 2, true, "Сумма НДС", 0.0, ["SUMSNDS", "СУММА НДС"]),
            new FieldRule("MARK", "N", 1, 0, false, "Маркировка (0/1)", 0, ["MARK", "МДЛП"]),
            new FieldRule("GTIN", "C", 14, 0, false, "GTIN-14", "", ["GTIN", "ГТИН"]),
            new FieldRule("SUBJID", "C", 36, 0, false, "SUBJID МДЛП", "", ["SUBJID", "СУБЪЕКТ МДЛП"])
        ]
    );
}