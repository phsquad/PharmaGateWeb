/** Импорт XML УПД 970@ / 820@ в браузере, Worker и Node. */
import { DateEngine } from '../engine/date_engine.js';
import { PharmaMath } from '../engine/pharma_math.js';
import { decimal, expiryDate, vatRate } from '../engine/edge_case_guard.js';
import { DataMatrixParser, EncodingGuard } from '../engine/text_engine.js';

const entities = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
const xmlChar = n => n === 9 || n === 10 || n === 13 ||
    n >= 32 && n <= 0xd7ff || n >= 0xe000 && n <= 0xfffd || n >= 0x10000 && n <= 0x10ffff;

function decode(text, fail) {
    return text.replace(/&(?:(quot|apos|lt|gt|amp|#\d+|#x[0-9a-fA-F]+);)?/g, (_, entity) => {
        if (!entity) fail('неизвестная ссылка на сущность');
        if (Object.hasOwn(entities, entity)) return entities[entity];
        const hex = entity.startsWith('#x');
        const code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
        if (!xmlChar(code)) fail('недопустимый символ');
        return String.fromCodePoint(code);
    });
}

// A single, bounded tree parser is shared by the worker and fallback; DTDs are not part of УПД.
function readXml(xml) {
    const stack = [];
    let root;
    let pos = xml.startsWith('\uFEFF') ? 1 : 0;
    const start = pos;
    const fail = message => { throw Error('Некорректный XML УПД: ' + message + ' (позиция ' + (pos + 1) + ')'); };
    const ws = /[ \t\r\n]*/y;
    const skipSpace = () => { ws.lastIndex = pos; pos += ws.exec(xml)[0].length; };
    const nameRule = /[\p{L}_:][\p{L}\p{M}\p{N}_.:\-]*/uy;
    const name = () => {
        nameRule.lastIndex = pos;
        const match = nameRule.exec(xml);
        if (!match) fail('ожидается имя элемента или атрибута');
        pos = nameRule.lastIndex;
        return match[0];
    };
    const endOf = (marker, from) => {
        const end = xml.indexOf(marker, from);
        if (end < 0) fail('не завершена конструкция ' + marker);
        return end;
    };
    if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(xml))
        fail('недопустимый символ');
    while (pos < xml.length) {
        const parent = stack.at(-1);
        if (xml[pos] !== '<') {
            const end = xml.indexOf('<', pos);
            const text = xml.slice(pos, end < 0 ? xml.length : end);
            if (!parent && /[^ \t\r\n]/.test(text)) fail('текст вне корневого элемента');
            if (text.includes(']]>')) fail('неожиданное окончание CDATA');
            if (parent) parent.text += decode(text, fail);
            pos += text.length;
        } else if (xml.startsWith('<!--', pos)) {
            const end = endOf('-->', pos + 4);
            if (xml.slice(pos + 4, end).includes('--')) fail('некорректный комментарий');
            pos = end + 3;
        } else if (xml.startsWith('<?', pos)) {
            const instructionStart = pos;
            pos += 2;
            const target = name();
            const end = endOf('?>', pos);
            if (target.toLowerCase() === 'xml') {
                const declaration = xml.slice(pos, end);
                if (instructionStart !== start || target !== 'xml' ||
                    !/^\s+version\s*=\s*(['"])1\.0\1(?:\s+encoding\s*=\s*(['"])[A-Za-z][A-Za-z0-9._-]*\2)?(?:\s+standalone\s*=\s*(['"])(?:yes|no)\3)?\s*$/.test(declaration))
                    fail('некорректная декларация XML');
            } else if (pos !== end && !/[ \t\r\n]/.test(xml[pos])) fail('некорректная инструкция XML');
            pos = end + 2;
        } else if (xml.startsWith('<![CDATA[', pos)) {
            if (!parent) fail('CDATA вне элемента');
            const end = endOf(']]>', pos + 9);
            parent.text += xml.slice(pos + 9, end);
            pos = end + 3;
        } else if (xml.startsWith('</', pos)) {
            pos += 2;
            const closing = name();
            if (!parent || parent.name !== closing) fail('неожиданный закрывающий тег ' + closing);
            skipSpace();
            if (xml[pos++] !== '>') fail('некорректный закрывающий тег');
            stack.pop();
        } else {
            if (xml.startsWith('<!', pos)) fail('декларации DTD не поддерживаются');
            pos++;
            const node = { name: name(), attrs: Object.create(null), children: [], text: '' };
            while (true) {
                const beforeSpace = pos;
                skipSpace();
                if (xml[pos] === '>' || xml.startsWith('/>', pos)) break;
                if (pos === beforeSpace) fail('нет пробела перед атрибутом');
                const key = name();
                if (Object.hasOwn(node.attrs, key)) fail('повтор атрибута ' + key);
                skipSpace();
                if (xml[pos++] !== '=') fail('ожидается знак равенства');
                skipSpace();
                const quote = xml[pos++];
                if (quote !== '"' && quote !== "'") fail('значение атрибута должно быть в кавычках');
                const end = endOf(quote, pos);
                const value = xml.slice(pos, end);
                if (value.includes('<')) fail('недопустимый символ в атрибуте');
                node.attrs[key] = decode(value, fail);
                pos = end + 1;
            }
            if (parent) parent.children.push(node);
            else {
                if (root) fail('несколько корневых элементов');
                root = node;
            }
            if (xml[pos] === '/') pos += 2;
            else {
                pos++;
                if (stack.length >= 128) fail('слишком глубокая вложенность');
                stack.push(node);
            }
        }
    }
    if (stack.length) fail('не закрыт тег ' + stack.at(-1).name);
    if (!root) fail('нет корневого элемента');
    return root;
}

const localName = node => node?.name.split(':').at(-1);
const child = (node, name) => node?.children.find(n => localName(n) === name);
function* descendants(node, name) {
    for (const n of node?.children ?? []) {
        if (localName(n) === name) yield n;
        yield* descendants(n, name);
    }
}
const first = (node, name) => descendants(node, name).next().value;
const attributes = node => node?.attrs ?? Object.create(null);
const numberOrNull = value => {
    const n = decimal(value);
    return Number.isFinite(n) ? n : null;
};

function decodeInput(input) {
    if (typeof input === 'string') return { xml: input, encoding: 'utf-8' };
    const bytes = ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : new Uint8Array(input);
    const prolog = new TextDecoder('windows-1252').decode(bytes.subarray(0, 256));
    const declared = prolog.match(/^(?:ï»¿)?<\?xml\s+[^?]*?\bencoding\s*=\s*['"]([^'"]+)/i)?.[1]?.toLowerCase();
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
        : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be'
        : /1251/.test(declared ?? '') ? 'windows-1251' : 'utf-8';
    try { return { xml: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding }; }
    catch { throw Error('Некорректный XML УПД: ошибка декодирования ' + encoding); }
}

function partyHeader(scope, tag, prefix, header) {
    const party = first(scope, tag);
    const company = first(party, 'СвЮЛУч');
    const person = first(party, 'СвИП') ?? first(party, 'СвФЛУч');
    const a = attributes(company ?? person);
    if (company || person) {
        const fio = attributes(first(person, 'ФИО'));
        header[prefix + '_NAME'] = a.НаимОрг || [fio.Фамилия, fio.Имя, fio.Отчество].filter(Boolean).join(' ') || '';
        header[prefix + '_INN'] = a.ИННЮЛ || a.ИННФЛ || '';
        header[prefix + '_KPP'] = a.КПП || '';
    }
    const foreign = attributes(first(party, 'АдрИнф'));
    const address = attributes(first(party, 'АдрРФ'));
    if (address.АдрТекст || foreign.АдрТекст) header[prefix + '_ADDRESS'] = address.АдрТекст || foreign.АдрТекст;
    if (address.КодРегион) header[prefix + '_REGION'] = address.КодРегион;
}

function readTax(row, attrs, rate, warn) {
    const container = child(row, 'СумНал');
    if (child(container, 'БезНДС')) {
        if (rate !== 'exempt') warn('пометка «без НДС» противоречит ставке');
        return 0;
    }
    const raw = child(container, 'СумНал')?.text.trim() || container?.text.trim() || attrs.СумНал;
    if (/^без\s*ндс$/i.test(raw ?? '')) return 0;
    const tax = numberOrNull(raw?.replace(/\s*(?:₽|руб\.?)\s*$/i, ''));
    if (tax !== null && tax >= 0) {
        if (tax > 0 && (rate === 'exempt' || rate === 0)) warn('сумма НДС противоречит ставке');
        return tax;
    }
    if (raw) warn('не распознана сумма НДС');
    return rate === 'exempt' || rate === 0 ? 0 : null;
}

export class UpdXmlImporter {
    static parse(input) {
        const { xml, encoding } = decodeInput(input);
        const root = readXml(xml);
        const document = localName(root) === 'Документ' ? root : localName(root) === 'Файл' ? child(root, 'Документ') : null;
        if (!document) throw Error('XML УПД: не найден элемент «Документ»');
        const invoice = child(document, 'СвСчФакт') ?? child(document, 'СвСчФ');
        const docAttrs = attributes(document), invoiceAttrs = attributes(invoice);
        const ndoc = String(invoiceAttrs.НомерДок || docAttrs.ПорядНомСчФ || docAttrs.НомерСчФ || '').trim();
        const datedoc = expiryDate(DateEngine.parseAnyDate(invoiceAttrs.ДатаДок || docAttrs.ДатаСчФ || docAttrs.ДатаДок || ''));
        const metaHeader = { NDOC: ndoc, DATEDOC: datedoc };
        const edi = localName(root) === 'Файл'
            ? root.attrs.ИдФайл?.match(/^ON_NSCHFDOPPR_([A-Za-z0-9@.-]{4,46})_([A-Za-z0-9@.-]{4,46})_/)
            : null;
        if (edi && root.attrs.ВерсФорм === '5.03') {
            metaHeader.RCV_EDO_ID = edi[1];
            metaHeader.SENDER_EDO_ID = edi[2];
        }
        const transfer = DateEngine.parseAnyDate(first(document, 'СвПер')?.attrs.ДатаПер);
        if (transfer) metaHeader.TRANSFER_DATE = transfer;
        const warnings = [];
        const missing = [!ndoc && 'номер', !datedoc && 'дата'].filter(Boolean);
        if (missing.length) warnings.push('УПД: не заполнены или некорректны реквизиты шапки — ' + missing.join(', ') + '.');
        partyHeader(invoice ?? document, 'СвПрод', 'SENDER', metaHeader);
        partyHeader(invoice ?? document, 'СвПокуп', 'RCV', metaHeader);

        const signer = first(document, 'Подписант');
        const fio = attributes(first(signer, 'ФИО'));
        for (const [field, key] of [['Фамилия', 'LAST'], ['Имя', 'FIRST'], ['Отчество', 'MIDDLE']])
            if (fio[field]) metaHeader['SIGNER_' + key] = fio[field];
        const position = signer?.attrs.Должн || attributes(first(signer, 'ЮЛ')).Должн;
        if (position) metaHeader.SIGNER_POSITION = position;
        const contract = attributes(first(document, 'ОснПер') ?? first(document, 'ОснСчФ'));
        if (contract.РеквНомерДок || contract.НомОсн) metaHeader.CONTRACT_NUM = contract.РеквНомерДок || contract.НомОсн;
        if (contract.РеквДатаДок || contract.ДатаОсн) metaHeader.CONTRACT_DATE = DateEngine.parseAnyDate(contract.РеквДатаДок || contract.ДатаОсн);

        const records = [];
        for (const row of descendants(child(document, 'ТаблСчФакт') ?? document, 'СведТов')) {
            const index = records.length + 1;
            const warn = msg => { if (warnings.length < 100) warnings.push('УПД, строка ' + index + ': ' + msg + '.'); };
            const a = row.attrs, dop = attributes(child(row, 'ДопСведТов'));
            const customs = attributes(child(row, 'СвДТ') ?? child(row, 'СвТД'));
            const qnt = numberOrNull(a.КолТов), netPrice = numberOrNull(a.ЦенаТов);
            const rate = vatRate(a.НалСт);
            if (rate === null || Number.isNaN(rate)) warn('не заполнена или не распознана ставка НДС');
            const tax = readTax(row, a, rate, warn);
            const net = numberOrNull(a.СтТовБезНДС);
            const gross = numberOrNull(a.СтТовУчНал) ??
                (net !== null && tax !== null ? PharmaMath.roundMoney(net + tax) : null);
            const grossPrice = gross !== null && qnt > 0 ? PharmaMath.roundMoney(gross / qnt) : null;
            const info = Object.create(null);
            for (const tag of descendants(row, 'ТекстИнф')) {
                const { ИдентТекст, ЗначТекст } = tag.attrs;
                if (ИдентТекст) info[ИдентТекст.toUpperCase()] = ЗначТекст ?? '';
            }
            for (const tag of descendants(row, 'ИнфПолФХЖ2')) {
                const { Идентиф, Значен } = tag.attrs;
                if (Идентиф) info[Идентиф.toUpperCase()] = Значен ?? '';
            }
            const rawCisArray = [...descendants(row, 'КИЗ')].map(n => n.text.trim()).filter(Boolean);
            const gtin = rawCisArray.map(code => DataMatrixParser.parse(code).gtin).find(Boolean) || dop.ГТИН || '';
            const podrcd = String(info.PODRCD || metaHeader.PODRCD || '').trim();
            if (!metaHeader.PODRCD && podrcd) metaHeader.PODRCD = podrcd;
            const orderNumber = /^\d+$/.test(ndoc) && Number.isSafeInteger(Number(ndoc)) ? Number(ndoc) : null;
            records.push({
                NDOC: ndoc, DATEDOC: datedoc,
                CODEPST: EncodingGuard.sanitizeCodepstProtek(dop.КодТов || a.НомСтр || String(index).padStart(6, '0')),
                EAN13: /^0\d{13}$/.test(gtin) ? gtin.slice(1) : '',
                NAME: EncodingGuard.sanitizeText366(a.НаимТов || dop.НаимТов || 'Позиция ' + index),
                SER: String(info.SER || dop.СерияТов || 'б/с').trim(),
                GDATE: DateEngine.parseAnyDate(info.GDATE), DATEMADE: DateEngine.parseAnyDate(info.DATEMADE),
                QNT: qnt, PRICE1: numberOrNull(info.PRICE1) ?? netPrice, PRICE2: grossPrice,
                PRICE2N: netPrice ?? (net !== null && qnt > 0 ? PharmaMath.roundMoney(net / qnt) : null),
                NDS: rate === 'exempt' ? 'без НДС' : Number.isFinite(rate) ? rate : (a.НалСт?.trim() || null),
                SUMSTR: gross, SUMSNDS: tax,
                CNTR: customs.КодПроисх === '643' || !(customs.НомерДТ || customs.НомерТД) ? 'Россия' : 'Импорт',
                FIRM: '-', REGPRC: numberOrNull(info.PRICE_REG || info.REGPRC) ?? 0,
                NUMGTD: String(info.NUMGTD || customs.НомерДТ || customs.НомерТД || 'б/гтд').trim(),
                SERTIF: '-', PODRCD: podrcd,
                BILLNUM: ndoc, BILLDT: datedoc, NUMZ: orderNumber, DATEZ: datedoc,
                MARK: rawCisArray.length ? 1 : 0, UPD_IMPORTED: true, GTIN: gtin, SUBJID: '', RAW_CIS_ARRAY: rawCisArray
            });
        }
        return { records, metaHeader, warnings, encodingInfo: 'XML УПД ФНС (' + encoding.toUpperCase() + ')' };
    }
}
