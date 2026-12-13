/**
 * js/services/export_service.js - Генерация официальных печатных форм ТОРГ-12 Excel и XML УПД 970@.
 * 
 * Включает:
 * - Генератор денежных сумм и количеств прописью на русском языке до триллионов рублей;
 * - Промышленный генератор унифицированной формы ТОРГ-12 (ОКУД 0330212) в Excel через SheetJS;
 * - Генератор титула продавца СЧФДОП XML УПД (Приказ ФНС РФ № ЕД-7-26/970@, КНД 1115131) в Windows-1251;
 * - Сохранение регистра Base62 для КИЗов маркировки DataMatrix и упаковку фармацевтической матрицы <ТекстИнф>.
 * 
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { PharmaMath } from '../engine/pharma_math.js';
import { decimal, expiryDate, vatRate } from '../engine/edge_case_guard.js';
import { DateEngine } from '../engine/date_engine.js';
import { DataMatrixParser, EncodingGuard } from '../engine/text_engine.js';

function escapeXml(value) {
    return String(value ?? '')
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

// =========================================================================
// 1. ПЕРЕВОД ДЕНЕЖНЫХ СУММ И КОЛИЧЕСТВА В ПРОПИСЬ НА РУССКОМ ЯЗЫКЕ
// =========================================================================

/**
 * Преобразует денежную сумму в грамматически корректную пропись на русском языке
 * @param {number|string} amount - Денежная сумма (например, 17000.50)
 * @returns {string} - "Семнадцать тысяч рублей 50 копеек"
 */
export function amountInWordsRu(amount) {
    const num = Math.abs(parseFloat(amount) || 0);
    const rubles = Math.floor(num);
    const kopecks = Math.round((num - rubles) * 100);

    const units = [
        ["", ""], ["один", "одна"], ["два", "две"], ["три", "три"], ["четыре", "четыре"],
        ["пять", "пять"], ["шесть", "шесть"], ["семь", "семь"], ["восемь", "восемь"], ["девять", "девять"]
    ];
    const teens = [
        "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать",
        "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"
    ];
    const tens = [
        "", "", "двадцать", "тридцать", "сорок", "пятьдесят",
        "шестьдесят", "семьдесят", "восемьдесят", "девяносто"
    ];
    const hundreds = [
        "", "сто", "двести", "триста", "четыреста",
        "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"
    ];

    function declension(n, titles) {
        const absN = Math.abs(n) % 100;
        const n1 = absN % 10;
        if (absN > 10 && absN < 20) return titles[2];
        if (n1 > 1 && n1 < 5) return titles[1];
        if (n1 === 1) return titles[0];
        return titles[2];
    }

    if (rubles === 0) {
        return `Ноль рублей ${String(kopecks).padStart(2, '0')} копеек`;
    }

    const scales = [
        [1000000000000, ["триллион", "триллиона", "триллионов"], 0],
        [1000000000, ["миллиард", "миллиарда", "миллиардов"], 0],
        [1000000, ["миллион", "миллиона", "миллионов"], 0],
        [1000, ["тысяча", "тысячи", "тысяч"], 1]
    ];

    let val = rubles;
    const parts = [];

    scales.forEach(([scale, titles, gender]) => {
        if (val >= scale) {
            const count = Math.floor(val / scale);
            val %= scale;

            const h = Math.floor(count / 100);
            const t = Math.floor((count % 100) / 10);
            const u = count % 10;

            if (h) parts.push(hundreds[h]);
            if (t === 1) {
                parts.push(teens[u]);
            } else {
                if (t) parts.push(tens[t]);
                if (u) parts.push(units[u][gender]);
            }
            parts.push(declension(count, titles));
        }
    });

    const h = Math.floor(val / 100);
    const t = Math.floor((val % 100) / 10);
    const u = val % 10;

    if (h) parts.push(hundreds[h]);
    if (t === 1) {
        parts.push(teens[u]);
    } else {
        if (t) parts.push(tens[t]);
        if (u) parts.push(units[u][0]);
    }

    const rublesStr = parts.join(' ').trim();
    const capitalized = rublesStr.charAt(0).toUpperCase() + rublesStr.slice(1);
    const rubDecl = declension(rubles, ["рубль", "рубля", "рублей"]);
    const kopDecl = declension(kopecks, ["копейка", "копейки", "копеек"]);

    return `${capitalized} ${rubDecl} ${String(kopecks).padStart(2, '0')} ${kopDecl}`;
}

/**
 * Перевод целого количества порядковых номеров строк в пропись
 * @param {number} countNum 
 * @returns {string}
 */
export function quantityInWordsRu(countNum) {
    const num = parseInt(countNum, 10) || 0;
    if (num === 0) return "ноль";

    const numMap = {
        1: "одно", 2: "два", 3: "три", 4: "четыре", 5: "пять",
        6: "шесть", 7: "семь", 8: "восемь", 9: "девять", 10: "десять",
        11: "одиннадцать", 12: "двенадцать", 13: "тринадцать", 14: "четырнадцать", 15: "пятнадцать",
        16: "шестнадцать", 17: "семнадцать", 18: "восемнадцать", 19: "девятнадцать",
        20: "двадцать", 30: "тридцать", 40: "сорок", 50: "пятьдесят"
    };

    if (numMap[num]) return numMap[num];
    return String(num);
}

// =========================================================================
// 2. ГЕНЕРАТОР ОФИЦИАЛЬНОЙ НАКЛАДНОЙ ТОРГ-12 В EXCEL (ОКУД 0330212)
// =========================================================================

export class Torg12ExcelGenerator {
    /**
     * Формирует и инициирует прямое скачивание официального Excel-файла ТОРГ-12
     * @param {Array<Object>} records - Строки номенклатуры
     * @param {Object} headerInfo - Реквизиты шапки (поставщик, покупатель, договор, дата)
     * @param {string} fileName - Имя выходного файла
     */
    static async generate(records, headerInfo = {}, fileName = "", archive = null) {
        if (!window.XLSX) {
            throw new Error("Библиотека SheetJS (xlsx.full.min.js) не подключена.");
        }

        const supplierName = headerInfo.supplierName || 'ООО «Поставщик»';
        const buyerName = headerInfo.buyerName || 'ООО «Аптечная Сеть»';
        const ndoc = String(headerInfo.ndoc || (records[0] ? records[0].NDOC : '1') || '1').trim();
        const datedoc = headerInfo.datedoc || (records[0] ? records[0].DATEDOC : new Date()) || new Date();
        const dateFormatted = DateEngine.formatForUI(datedoc);
        const contractNum = headerInfo.contractNum || 'ДОГ-2026/01';

        const wsData = [
            ["", "", "", "", "", "", "", "", "", "Унифицированная форма № ТОРГ-12"],
            ["", "", "", "", "", "", "", "", "", "Утверждена постановлением Госкомстата России"],
            ["", "", "", "", "", "", "", "", "", "от 25.12.98 № 132 | Код по ОКУД 0330212"],
            [],
            [`Грузоотправитель: ${supplierName}`],
            [`Поставщик: ${supplierName}`],
            [`Грузополучатель: ${buyerName}`],
            [`Плательщик: ${buyerName}`],
            [`Основание: Договор поставки № ${contractNum} от ${dateFormatted}`],
            [],
            [`ТОВАРНАЯ НАКЛАДНАЯ (ТОРГ-12) № ${ndoc} от ${dateFormatted}`],
            [],
            [
                "№", "Код товара", "Наименование медикамента, характеристика", "Серия",
                "Срок годн.", "Кол-во (шт)", "Цена без НДС", "Цена с НДС", "Ставка НДС", "Сумма НДС", "Всего с НДС"
            ]
        ];

        let totalSum = 0.0;
        let totalNds = 0.0;
        let totalSumNoNds = 0.0;
        let totalQnt = 0.0;

        records.forEach((r, idx) => {
            const qnt = PharmaMath.cleanDecimal(r.QNT, 1.0);
            const p2 = PharmaMath.cleanDecimal(r.PRICE2, 0.0);
            const p2n = PharmaMath.cleanDecimal(r.PRICE2N, 0.0);
            const ndsVal = r.NDS !== undefined ? r.NDS : 10;

            let sumstr = PharmaMath.cleanDecimal(r.SUMSTR, 0.0);
            let sumsnds = PharmaMath.cleanDecimal(r.SUMSNDS, 0.0);

            if (sumstr <= 0 && qnt > 0 && p2 > 0) {
                const fin = PharmaMath.calculateLine(qnt, p2, ndsVal);
                sumstr = fin.sumstr;
                sumsnds = fin.sumsnds;
            }

            const sumNoNds = PharmaMath.roundMoney(sumstr - sumsnds);

            totalQnt += qnt;
            totalSum += sumstr;
            totalNds += sumsnds;
            totalSumNoNds += sumNoNds;

            const gDateFormatted = DateEngine.formatForUI(r.GDATE, "б/срок");

            wsData.push([
                idx + 1,
                EncodingGuard.sanitizeCodepstProtek(r.CODEPST),
                EncodingGuard.sanitizeText366(r.NAME || `Товар ${idx + 1}`),
                String(r.SER || 'б/с').trim(),
                gDateFormatted,
                qnt,
                p2n,
                p2,
                `${ndsVal}%`,
                sumsnds,
                sumstr
            ]);
        });

        // Строка Итого
        wsData.push([
            "", "", "ИТОГО ПО НАКЛАДНОЙ:", "", "",
            PharmaMath.roundMoney(totalQnt),
            "", "", "",
            PharmaMath.roundMoney(totalNds),
            PharmaMath.roundMoney(totalSum)
        ]);

        wsData.push([]);
        const sumInWords = amountInWordsRu(totalSum);
        const qntInWords = quantityInWordsRu(records.length);

        wsData.push([`Товарная накладная содержит ${records.length} (${qntInWords}) порядковых номеров записей.`]);
        wsData.push([`Всего отпущено наименований ${records.length}, на сумму: ${sumInWords}`]);
        wsData.push([]);
        wsData.push(["Отпуск груза разрешил: ___________________ (Руководитель)", "", "", "", "", "", "Груз принял (Аптека): ___________________ (МОЛ)"]);
        wsData.push(["Главный бухгалтер: ___________________", "", "", "", "", "", "Груз получил грузополучатель: ___________________"]);
        wsData.push(["Отпуск груза произвел: ___________________ (Зав. складом)", "", "", "", "", "", `М.П. от «___» ____________ 2026 г.`]);

        // Создание рабочей книги SheetJS
        const wb = window.XLSX.utils.book_new();
        const ws = window.XLSX.utils.aoa_to_sheet(wsData);

        // Настройка ширины колонок
        ws['!cols'] = [
            { wch: 5 },  // №
            { wch: 14 }, // Код товара
            { wch: 46 }, // Наименование
            { wch: 14 }, // Серия
            { wch: 12 }, // Срок
            { wch: 12 }, // Кол-во
            { wch: 14 }, // Цена без НДС
            { wch: 14 }, // Цена с НДС
            { wch: 12 }, // Ставка НДС
            { wch: 14 }, // Сумма НДС
            { wch: 16 }  // Всего с НДС
        ];

        const sheetTitle = `ТОРГ-12 №${ndoc}`.slice(0, 31);
        window.XLSX.utils.book_append_sheet(wb, ws, sheetTitle);

        const outName = fileName || `ТОРГ12_№${ndoc}_${DateEngine.formatForDBF(datedoc)}.xlsx`;
        if(archive)await archive(wb,outName);
        window.XLSX.writeFile(wb, outName);
        return true;
    }
}

// =========================================================================
// 3. ГЕНЕРАТОР XML УПД 970@ (ПРИКАЗ ФНС № ЕД-7-26/970@, WINDOWS-1251)
// =========================================================================

const UPD_PARTY_FIELDS = [
    { name: 'SENDER_NAME', label: 'Продавец · наименование' },
    { name: 'SENDER_INN', label: 'Продавец · ИНН (10 цифр)' },
    { name: 'SENDER_KPP', label: 'Продавец · КПП (9 цифр)' },
    { name: 'RCV_NAME', label: 'Покупатель · наименование' },
    { name: 'RCV_INN', label: 'Покупатель · ИНН (10 цифр)' },
    { name: 'RCV_KPP', label: 'Покупатель · КПП (9 цифр)' }
];

const UPD_DOCUMENT_FIELDS = [
    ['NDOC', 'Номер документа', v => v.length > 0 && v.length <= 1000],
    ['DATEDOC', 'Дата документа', v => Boolean(expiryDate(DateEngine.parseAnyDate(v)))],
    ['TRANSFER_DATE', 'Дата отгрузки', v => Boolean(expiryDate(DateEngine.parseAnyDate(v)))],
    ['SENDER_EDO_ID', 'Идентификатор отправителя ЭДО', v => /^[A-Za-z0-9@.-]{4,46}$/.test(v)],
    ['RCV_EDO_ID', 'Идентификатор получателя ЭДО', v => /^[A-Za-z0-9@.-]{4,46}$/.test(v)],
    ['SENDER_ADDRESS', 'Адрес продавца', v => v.length > 0 && v.length <= 1000],
    ['RCV_ADDRESS', 'Адрес покупателя', v => v.length > 0 && v.length <= 1000],
    ['SIGNER_LAST', 'Подписант · фамилия', v => v.length > 0 && v.length <= 60],
    ['SIGNER_FIRST', 'Подписант · имя', v => v.length > 0 && v.length <= 60]
];
const UPD_OPTIONAL_FIELDS = [
    ['CONTRACT_NUM','Номер договора'],['CONTRACT_DATE','Дата договора'],
    ['SIGNER_MIDDLE','Подписант · отчество'],['SIGNER_POSITION','Подписант · должность']
];

function documentHeader(header, firstRow) {
    return { ...header, NDOC: header?.NDOC || firstRow?.NDOC, DATEDOC: header?.DATEDOC || firstRow?.DATEDOC };
}

export function updHeaderFields(header, firstRow) {
    const values = documentHeader(header, firstRow);
    return [
        ...UPD_PARTY_FIELDS.map(field => ({ ...field, value: values[field.name] })),
        ...UPD_DOCUMENT_FIELDS.map(([name, label]) => ({ name, label, value: values[name], required: true })),
        ...UPD_OPTIONAL_FIELDS.map(([name, label]) => ({ name, label, value: values[name], required: false }))
    ];
}

export function validateUpdParties(header) {
    const parties=Object.fromEntries(UPD_PARTY_FIELDS.map(({name})=>[name,String(header?.[name]??'').trim()]));
    const invalid=UPD_PARTY_FIELDS.filter(({name})=>{
        if(name.endsWith('_INN'))return !/^\d{10}$/.test(parties[name]);
        if(name.endsWith('_KPP'))return !/^\d{9}$/.test(parties[name]);
        return !parties[name] || parties[name].length > 1000;
    });
    if(invalid.length)throw Error('Заполните реквизиты УПД: '+invalid.map(field=>field.label).join('; ')+'.');
    return parties;
}

export function validateUpdHeader(header, firstRow) {
    const values = documentHeader(header, firstRow);
    const parties = validateUpdParties(values);
    const details = Object.fromEntries(UPD_DOCUMENT_FIELDS.map(([key]) => [key, String(values[key] ?? '').trim()]));
    const missing = UPD_DOCUMENT_FIELDS.filter(([key, , valid]) => !valid(details[key]));
    if (missing.length) throw Error('Заполните реквизиты УПД 5.03: ' + missing.map(([, label]) => label).join(', ') + '.');
    if (values.CONTRACT_DATE && !expiryDate(DateEngine.parseAnyDate(values.CONTRACT_DATE))) throw Error('Проверьте дату договора для УПД.');
    if (String(values.SIGNER_MIDDLE ?? '').trim().length > 60 || String(values.SIGNER_POSITION ?? '').trim().length > 255)
        throw Error('Проверьте отчество и должность подписанта УПД.');
    return { ...values, ...parties, ...details };
}

function updTaxAmounts(row, rowNum) {
    const rate=vatRate(row.NDS);
    if (rate === 18) throw Error(`УПД, строка ${rowNum}: историческая ставка 18% отсутствует в схеме 5.03.`);
    if(rate===null || (rate!=='exempt' && !Number.isFinite(rate)))
        throw Error(`УПД, строка ${rowNum}: укажите ставку НДС 0, 5, 7, 10, 20, 22 или «без НДС».`);
    const qnt=decimal(row.QNT);
    const price=decimal(row.PRICE2);
    const sum=decimal(row.SUMSTR);
    const tax=decimal(row.SUMSNDS);
    if(!Number.isFinite(qnt)||qnt<=0||qnt!==Number(qnt.toFixed(11))||
       [price,sum,tax].some(value=>value!==null&&(!Number.isFinite(value)||value<0))||
       (price===null&&sum===null))
        throw Error(`УПД, строка ${rowNum}: проверьте количество, цену и суммы.`);
    const gross=PharmaMath.roundMoney(sum??qnt*price);
    // An imported gross unit price is rounded to cents. Its maximum unit-rounding drift scales with quantity.
    if(sum!==null&&price!==null&&Math.abs(qnt*price-gross)>0.005*qnt+0.005+1e-8)
        throw Error(`УПД, строка ${rowNum}: количество, цена с НДС и сумма строки не согласованы.`);
    if(!Number.isSafeInteger(Math.round(gross*100)))
        throw Error(`УПД, строка ${rowNum}: сумма выходит за диапазон точного расчёта.`);
    const net=PharmaMath.roundMoney(gross/(1+(rate==='exempt'?0:rate)/100));
    const expected=PharmaMath.roundMoney(gross-net);
    if(tax!==null&&PharmaMath.roundMoney(tax)!==expected)
        throw Error(`УПД, строка ${rowNum}: НДС ${tax.toFixed(2)} не соответствует ставке и сумме строки (ожидается ${expected.toFixed(2)}). Исправьте сумму НДС.`);
    return {qnt, gross, net, tax:expected, netPrice:net/qnt, label:rate==='exempt'?'без НДС':rate+'%'};
}

export class UpdFns970Generator {
    /**
     * Генерация канонического XML-файла УПД (функция СЧФДОП, КНД 1115131)
     * @param {Array<Object>} records - Строки накладной
     * @param {Object} metaHeader - Реквизиты продавца и покупателя
     * @returns {{ xmlString: string, fileId: string, arrayBuffer: ArrayBuffer }}
     */
    static generateXml(records, metaHeader = {}) {
        if (!records || records.length === 0) {
            throw new Error("Невозможно сформировать XML УПД: список строк номенклатуры пуст.");
        }

        const header = validateUpdHeader(metaHeader, records[0]);
        const ndoc = escapeXml(header.NDOC);
        const docDate = DateEngine.formatForUI(header.DATEDOC);
        const transferDate = DateEngine.formatForUI(header.TRANSFER_DATE);
        const buyerPodrcd = String(header.PODRCD ?? records[0]?.PODRCD ?? '').trim();
        const addressXml = value => `<Адрес><АдрИнф КодСтр="643" НаимСтран="Россия" АдрТекст="${escapeXml(value)}"/></Адрес>`;
        const contractNum = String(header.CONTRACT_NUM ?? '').trim();
        const contractDate = header.CONTRACT_DATE ? DateEngine.formatForUI(header.CONTRACT_DATE) : '';
        const signer = ['SIGNER_LAST','SIGNER_FIRST','SIGNER_MIDDLE','SIGNER_POSITION']
            .map(key => escapeXml(String(header[key] ?? '').trim()));

        const now = new Date();
        const parts = new Intl.DateTimeFormat('ru-RU', {
            timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
        }).formatToParts(now);
        const { day, month, year, hour, minute, second } = Object.fromEntries(parts.map(({type, value}) => [type, value]));
        const guid = crypto.randomUUID();
        const markingFlag = records.some(r => Array.isArray(r.RAW_CIS_ARRAY) && r.RAW_CIS_ARRAY.length) ? 1 : 0;
        const fileId = `ON_NSCHFDOPPR_${header.RCV_EDO_ID}_${header.SENDER_EDO_ID}_${year}${month}${day}_${guid}_0_${markingFlag}_0_0_0_00`;

        let totalGrossCents = 0;
        let totalTaxCents = 0;
        let totalNetCents = 0;
        let allExempt = true;
        const taxXml = (tax, exempt) => exempt ? '<БезНДС>без НДС</БезНДС>' : `<СумНал>${tax.toFixed(2)}</СумНал>`;
        const formatDecimal = n => n.toFixed(11).replace(/\.?0+$/, '');

        let tableRowsXml = '';

        records.forEach((r, idx) => {
            const rowNum = idx + 1;
            const {qnt,gross:sumstr,net:sumNoNds,tax:sumsnds,netPrice:p2n,label:ndsRateStr}=updTaxAmounts(r,rowNum);
            totalGrossCents += Math.round(sumstr * 100);
            totalTaxCents += Math.round(sumsnds * 100);
            totalNetCents += Math.round(sumNoNds * 100);
            const exempt = ndsRateStr === 'без НДС';
            allExempt &&= exempt;

            const nameXml = escapeXml(String(r.NAME || `Товар ${rowNum}`).trim());
            const codePst = escapeXml(EncodingGuard.sanitizeCodepstProtek(r.CODEPST || `${rowNum}`));
            const serVal = String(r.SER || 'б/с').trim();
            const gDateIso = DateEngine.parseAnyDate(r.GDATE) || "";
            const dMadeIso = DateEngine.parseAnyDate(r.DATEMADE) || "";
            const numGtdVal = String(r.NUMGTD || 'б/гтд').trim();
            const regPrcVal = PharmaMath.cleanDecimal(r.REGPRC, 0.0);
            const p1Val = PharmaMath.cleanDecimal(r.PRICE1, 0.0);

            const sourceCodes = r.RAW_CIS_ARRAY ?? [];
            if(!Array.isArray(sourceCodes))
                throw Error(`УПД, строка ${rowNum}: проверьте список кодов маркировки.`);
            const codes = sourceCodes.map(code=>{
                const parsed = DataMatrixParser.parse(code);
                if(!parsed.isValid||!parsed.fullKiz)
                    throw Error(`УПД, строка ${rowNum}: исправьте исходный код маркировки.`);
                return `<КИЗ>${escapeXml(parsed.fullKiz)}</КИЗ>`;
            });
            const kizXml = codes.length ? `<НомСредИдентТов>${codes.join('')}</НомСредИдентТов>` : '';
            const info = [['PRICE1', p1Val.toFixed(2)], ['SER', serVal], ['GDATE', gDateIso], ['PODRCD', buyerPodrcd],
                ['DATEMADE', dMadeIso], ['NUMGTD', numGtdVal === 'б/гтд' ? '' : numGtdVal],
                ['PRICE_REG', regPrcVal > 0 ? regPrcVal.toFixed(2) : '']]
                .filter(([, value]) => value)
                .map(([key, value]) => `<ИнфПолФХЖ2 Идентиф="${key}" Значен="${escapeXml(value)}"/>`).join('');

            tableRowsXml += `
      <СведТов НомСтр="${rowNum}" НаимТов="${nameXml}" ОКЕИ_Тов="796" НаимЕдИзм="шт" КолТов="${formatDecimal(qnt)}" ЦенаТов="${formatDecimal(p2n)}" СтТовБезНДС="${sumNoNds.toFixed(2)}" НалСт="${ndsRateStr}" СтТовУчНал="${sumstr.toFixed(2)}">
        <ДопСведТов ПрТовРаб="1" КодТов="${codePst}">${kizXml}</ДопСведТов>
        <Акциз><БезАкциз>без акциза</БезАкциз></Акциз>
        <СумНал>${taxXml(sumsnds, exempt)}</СумНал>
        ${info}
      </СведТов>`;
        });

        if (![totalGrossCents, totalNetCents, totalTaxCents].every(Number.isSafeInteger))
            throw Error('Итог УПД выходит за диапазон точного расчёта.');

        const xmlString = `<?xml version="1.0" encoding="windows-1251"?>
<Файл ИдФайл="${fileId}" ВерсПрог="PharmaGate Studio 2026.8.2" ВерсФорм="5.03">
  <Документ КНД="1115131" Функция="СЧФДОП" ДатаИнфПр="${day}.${month}.${year}" ВремИнфПр="${hour}.${minute}.${second}" НаимЭконСубСост="${escapeXml(header.SENDER_NAME)}">
    <СвСчФакт НомерДок="${ndoc}" ДатаДок="${docDate}">
      <СвПрод>
        <ИдСв><СвЮЛУч НаимОрг="${escapeXml(header.SENDER_NAME)}" ИННЮЛ="${header.SENDER_INN}" КПП="${header.SENDER_KPP}"/></ИдСв>
        ${addressXml(header.SENDER_ADDRESS)}
      </СвПрод>
      <ДокПодтвОтгрНом РеквНаимДок="Универсальный передаточный документ" РеквНомерДок="${ndoc}" РеквДатаДок="${docDate}"/>
      <СвПокуп>
        <ИдСв><СвЮЛУч НаимОрг="${escapeXml(header.RCV_NAME)}" ИННЮЛ="${header.RCV_INN}" КПП="${header.RCV_KPP}"/></ИдСв>
        ${addressXml(header.RCV_ADDRESS)}
      </СвПокуп>
      <ДенИзм КодОКВ="643" НаимОКВ="Российский рубль"/>
    </СвСчФакт>
    <ТаблСчФакт>${tableRowsXml}
      <ВсегоОпл СтТовБезНДСВсего="${(totalNetCents / 100).toFixed(2)}" СтТовУчНалВсего="${(totalGrossCents / 100).toFixed(2)}">
        <СумНалВсего>${taxXml(totalTaxCents / 100, allExempt)}</СумНалВсего>
      </ВсегоОпл>
    </ТаблСчФакт>
    <СвПродПер><СвПер СодОпер="Товары переданы" ДатаПер="${transferDate}">
      ${contractNum ? `<ОснПер РеквНаимДок="Договор поставки" РеквНомерДок="${escapeXml(contractNum)}"${contractDate ? ` РеквДатаДок="${contractDate}"` : ''}/>`
        : '<БезДокОснПер>1</БезДокОснПер>'}
    </СвПер></СвПродПер>
    <Подписант СпосПодтПолном="1"${signer[3] ? ` Должн="${signer[3]}"` : ''}>
      <ФИО Фамилия="${signer[0]}" Имя="${signer[1]}"${signer[2] ? ` Отчество="${signer[2]}"` : ''}/>
    </Подписант>
  </Документ>
</Файл>`;

        return {
            xmlString,
            fileId,
            arrayBuffer: this.encodeToWindows1251(xmlString)
        };
    }

    /**
     * Кодирует Юникод-строку XML в бинарный буфер Windows-1251
     * @param {string} str 
     * @returns {ArrayBuffer}
     */
    static encodeToWindows1251(str) {
        const decoder = new TextDecoder('windows-1251');
        const alphabet = Array.from({length:256},(_,byte)=>decoder.decode(Uint8Array.of(byte)));
        const map = new Map(alphabet.map((char,byte)=>[char,byte]));
        map.delete('�');
        const encoded = str.replace(/[^\x00-\x7f]/gu,char=>map.has(char)?char:`&#${char.codePointAt(0)};`);
        const bytes = new Uint8Array(encoded.length);
        for(let i=0;i<encoded.length;i++)bytes[i]=map.get(encoded[i]);
        return bytes.buffer;
    }

    /**
     * Запуск скачивания сгенерированного XML УПД 970@ в браузере
     */
    static async downloadXml(records, metaHeader = {}, archive = null) {
        const { arrayBuffer, fileId } = this.generateXml(records, metaHeader);
        const blob = new Blob([arrayBuffer], { type: 'application/xml;charset=windows-1251' });
        if(archive)await archive(`${fileId}.xml`,blob);
        const link = document.createElement('a');
        const blobUrl = URL.createObjectURL(blob);
        link.href = blobUrl;
        link.download = `${fileId}.xml`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    }
}
