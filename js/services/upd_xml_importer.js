/**
 * js/services/upd_xml_importer.js - Универсальный парсер входящих XML УПД (Приказ ФНС 970@ / 820@).
 * 
 * Не зависит от DOMParser, поэтому работает как в Web Worker, так и в основном потоке.
 * Поддерживает кодировки Windows-1251 и UTF-8, извлекает реквизиты шапки, позиции <СведТов>,
 * коды маркировки <КИЗ> (DataMatrix Base62) и фармацевтические теги <ТекстИнф>.
 * 
 * Developed by Alexander Talents Agency
 */

import { DateEngine } from '../engine/date_engine.js';
import { PharmaMath } from '../engine/pharma_math.js';
import { DataMatrixParser, EncodingGuard } from '../engine/text_engine.js';

export class UpdXmlImporter {
    static _decodeXmlEntities(str) {
        if (!str) return '';
        const entities = {quot:'"', apos:"'", lt:'<', gt:'>', amp:'&'};
        return String(str).replace(/&(quot|apos|lt|gt|amp|#\d+|#x[0-9a-f]+);/gi, (original, entity) => {
            if (Object.hasOwn(entities,entity)) return entities[entity];
            const hex = entity[1]?.toLowerCase() === 'x';
            const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
            return code > 0 && code <= 0x10FFFF && (code < 0xD800 || code > 0xDFFF)
                ? String.fromCodePoint(code) : original;
        });
    }

    static _parseAttributes(attrStr) {
        const attrs = {};
        if (!attrStr) return attrs;
        const regex = /([A-Za-zА-Яа-яЁё0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let match;
        while ((match = regex.exec(attrStr)) !== null) {
            const val = match[2] !== undefined ? match[2] : match[3];
            attrs[match[1]] = this._decodeXmlEntities(val);
        }
        return attrs;
    }

    static _decodeBuffer(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        // Читаем пролог как ASCII/Latin1 для определения encoding="..."
        const prologSlice = bytes.subarray(0, Math.min(bytes.length, 256));
        let prolog = '';
        for (let i = 0; i < prologSlice.length; i++) {
            prolog += String.fromCharCode(prologSlice[i]);
        }

        const encMatch = prolog.match(/encoding\s*=\s*["']([^"']+)["']/i);
        const declaredEnc = encMatch ? encMatch[1].toLowerCase() : 'utf-8';
        const encoding = declaredEnc.includes('1251') ? 'windows-1251' : 'utf-8';

        return {
            xmlText: new TextDecoder(encoding).decode(arrayBuffer),
            encoding
        };
    }

    static _parseVatRate(rawVat) {
        const s = String(rawVat || '').trim().toLowerCase();
        if (!s || s.includes('без') || s === '0' || s === '0%') return 0;
        if (s.includes('20')) return 20;
        if (s.includes('18')) return 18;
        if (s.includes('10')) return 10;
        if (s.includes('5')) return 5;
        if (s.includes('7')) return 7;
        return parseInt(s, 10) || 10;
    }

    /**
     * Парсинг ArrayBuffer или строки XML УПД в канонический формат PharmaGate
     */
    static parse(bufferOrString) {
        let xmlText = '';
        let detectedEncoding = 'utf-8';

        if (typeof bufferOrString === 'string') {
            xmlText = bufferOrString;
        } else {
            const decoded = this._decodeBuffer(bufferOrString);
            xmlText = decoded.xmlText;
            detectedEncoding = decoded.encoding;
        }

        if (!xmlText.includes('<Документ') && !xmlText.includes('<СведТов')) {
            throw new Error('Файл не является корректным XML-документом УПД (не найдены теги <Документ> / <СведТов>).');
        }

        // 1. Шапка документа
        const metaHeader = {};

        const docTagMatch = xmlText.match(/<Документ\s+([^>]+)>/i);
        const docAttrs = docTagMatch ? this._parseAttributes(docTagMatch[1]) : {};

        // Поддержка и 820@ (ПорядНомСчФ / ДатаСчФ), и 970@ (СвСчФ НомерДок / ДатаДок)
        const svSchfMatch = xmlText.match(/<СвСчФ\s+([^>]+)>/i);
        const svSchfAttrs = svSchfMatch ? this._parseAttributes(svSchfMatch[1]) : {};

        const ndoc = String(svSchfAttrs.НомерДок || docAttrs.ПорядНомСчФ || docAttrs.НомерСчФ || '1').trim();
        const rawDocDate = svSchfAttrs.ДатаДок || docAttrs.ДатаСчФ || docAttrs.ДатаДок || '';
        const datedoc = DateEngine.parseAnyDate(rawDocDate) || new Date().toISOString().split('T')[0];

        metaHeader.NDOC = ndoc;
        metaHeader.DATEDOC = datedoc;

        // Продавец (<СвПрод>)
        const sellerBlock = xmlText.match(/<СвПрод>([\s\S]*?)<\/СвПрод>/i);
        if (sellerBlock) {
            const ulMatch = sellerBlock[1].match(/<СвЮЛУч\s+([^>]+)>/i);
            if (ulMatch) {
                const a = this._parseAttributes(ulMatch[1]);
                metaHeader.SENDER_NAME = a.НаимОрг || '';
                metaHeader.SENDER_INN = a.ИННЮЛ || '';
                metaHeader.SENDER_KPP = a.КПП || '';
            } else {
                const ipMatch = sellerBlock[1].match(/<СвИП\s+([^>]+)>/i);
                if (ipMatch) {
                    const a = this._parseAttributes(ipMatch[1]);
                    metaHeader.SENDER_INN = a.ИННФЛ || '';
                    metaHeader.SENDER_NAME = 'ИП';
                }
            }
        }

        // Покупатель (<СвПокуп>)
        const buyerBlock = xmlText.match(/<СвПокуп>([\s\S]*?)<\/СвПокуп>/i);
        if (buyerBlock) {
            const ulMatch = buyerBlock[1].match(/<СвЮЛУч\s+([^>]+)>/i);
            if (ulMatch) {
                const a = this._parseAttributes(ulMatch[1]);
                metaHeader.RCV_NAME = a.НаимОрг || '';
                metaHeader.RCV_INN = a.ИННЮЛ || '';
                metaHeader.RCV_KPP = a.КПП || '';
            }
        }

        for(const [prefix,block] of [['SENDER',sellerBlock],['RCV',buyerBlock]]){
            const address=block?.[1].match(/<АдрРФ\s+([^>]+)>/i);
            if(!address)continue;
            const attrs=this._parseAttributes(address[1]);
            if(attrs.АдрТекст)metaHeader[prefix+'_ADDRESS']=attrs.АдрТекст;
            if(attrs.КодРегион)metaHeader[prefix+'_REGION']=attrs.КодРегион;
        }
        const signerBlock=xmlText.match(/<Подписант(?:\s[^>]*)?>([\s\S]*?)<\/Подписант>/i)?.[1];
        const signerName=signerBlock?.match(/<ФИО\s+([^>]+)>/i);
        if(signerName){
            const attrs=this._parseAttributes(signerName[1]);
            for(const [field,key] of [['Фамилия','LAST'],['Имя','FIRST'],['Отчество','MIDDLE']])
                if(attrs[field])metaHeader['SIGNER_'+key]=attrs[field];
        }
        const signerOrg=signerBlock?.match(/<ЮЛ\s+([^>]+)>/i);
        if(signerOrg){
            const position=this._parseAttributes(signerOrg[1]).Должн;
            if(position)metaHeader.SIGNER_POSITION=position;
        }

        // Основание / Договор
        const contractMatch = xmlText.match(/<(?:ОснСчФ|ОснПер)\s+([^>]+)>/i);
        if (contractMatch) {
            const a = this._parseAttributes(contractMatch[1]);
            if (a.НомОсн) metaHeader.CONTRACT_NUM = a.НомОсн;
            if (a.ДатаОсн) metaHeader.CONTRACT_DATE = DateEngine.parseAnyDate(a.ДатаОсн);
        }

        // 2. Табличная часть (<СведТов>)
        const records = [];
        const itemRegex = /<СведТов\s+([^>]+)>([\s\S]*?)<\/СведТов>/gi;
        let itemMatch;

        while ((itemMatch = itemRegex.exec(xmlText)) !== null) {
            const rowAttrs = this._parseAttributes(itemMatch[1]);
            const innerXml = itemMatch[2] || '';

            const qnt = PharmaMath.cleanDecimal(rowAttrs.КолТов, 1.0);
            const p2n = PharmaMath.cleanDecimal(rowAttrs.ЦенаТов, 0.0);
            const nds = this._parseVatRate(rowAttrs.НалСт);
            const sumsnds = PharmaMath.cleanDecimal(rowAttrs.СумНал, 0.0);
            let sumstr = PharmaMath.cleanDecimal(rowAttrs.СтТовУчНал, 0.0);

            // Если в XML нет СтТовУчНал (или 0), считаем из СтТовБезНДС + СумНал
            if (sumstr <= 0) {
                const noNds = PharmaMath.cleanDecimal(rowAttrs.СтТовБезНДС, 0.0);
                if (noNds > 0) sumstr = PharmaMath.roundMoney(noNds + sumsnds);
            }

            let p2 = 0.0;
            if (qnt > 0 && sumstr > 0) {
                p2 = PharmaMath.roundMoney(sumstr / qnt);
            } else if (p2n > 0) {
                p2 = PharmaMath.roundMoney(p2n * (1 + nds / 100));
                sumstr = PharmaMath.roundMoney(qnt * p2);
            }

            // Доп. сведения (<ДопСведТов>)
            const dopMatch = innerXml.match(/<ДопСведТов\s+([^>]+)>/i);
            const dopAttrs = dopMatch ? this._parseAttributes(dopMatch[1]) : {};

            // Таможенная декларация (<СвТД>)
            const tdMatch = innerXml.match(/<СвТД\s+([^>]+)>/i);
            const tdAttrs = tdMatch ? this._parseAttributes(tdMatch[1]) : {};

            // Парсинг <ТекстИнф ИдентТекст="..." ЗначТекст="..."/>
            const textInf = {};
            const textInfRegex = /<ТекстИнф\s+([^>]+?)\s*\/?>/gi;
            let tiMatch;
            while ((tiMatch = textInfRegex.exec(innerXml)) !== null) {
                const tiAttrs = this._parseAttributes(tiMatch[1]);
                if (tiAttrs.ИдентТекст) {
                    textInf[tiAttrs.ИдентТекст.toUpperCase()] = tiAttrs.ЗначТекст || '';
                }
            }

            // Парсинг маркировки (<КИЗ>)
            const rawCisArray = [];
            let gtin = '';
            const kizRegex = /<КИЗ>([\s\S]*?)<\/КИЗ>/gi;
            let kizMatch;
            while ((kizMatch = kizRegex.exec(innerXml)) !== null) {
                const kiz = this._decodeXmlEntities(kizMatch[1]).trim();
                if (kiz) {
                    rawCisArray.push(kiz);
                    if (!gtin) {
                        const parsedDm = DataMatrixParser.parse(kiz);
                        if (parsedDm.gtin) gtin = parsedDm.gtin;
                    }
                }
            }

            const ean13 = (gtin && gtin.length === 14 && gtin.startsWith('0')) ? gtin.slice(1) : '';
            const gdate = DateEngine.parseAnyDate(textInf.GDATE) || null;
            const dmade = DateEngine.parseAnyDate(textInf.DATEMADE) || null;
            const podrcd = String(textInf.PODRCD || metaHeader.PODRCD || '001').trim();
            if (!metaHeader.PODRCD && textInf.PODRCD) metaHeader.PODRCD = podrcd;

            records.push({
                NDOC: ndoc,
                DATEDOC: datedoc,
                CODEPST: EncodingGuard.sanitizeCodepstProtek(dopAttrs.КодТов || rowAttrs.НомСтр || String(records.length + 1).padStart(6, '0')),
                EAN13: ean13,
                NAME: EncodingGuard.sanitizeText366(rowAttrs.НаимТов || dopAttrs.НаимТов || `Позиция ${records.length + 1}`),
                SER: String(textInf.SER || 'б/с').trim(),
                GDATE: gdate,
                DATEMADE: dmade,
                QNT: qnt,
                PRICE1: PharmaMath.cleanDecimal(textInf.PRICE1, p2n),
                PRICE2: p2,
                PRICE2N: p2n || PharmaMath.roundMoney(p2 / (1 + nds / 100)),
                NDS: nds,
                SUMSTR: sumstr,
                SUMSNDS: sumsnds,
                CNTR: tdAttrs.КодПроисх === '643' || !tdAttrs.НомерТД ? 'Россия' : 'Импорт',
                FIRM: '-',
                REGPRC: PharmaMath.cleanDecimal(textInf.PRICE_REG || textInf.REGPRC, 0.0),
                NUMGTD: String(textInf.NUMGTD || tdAttrs.НомерТД || 'б/гтд').trim(),
                SERTIF: '-',
                PODRCD: podrcd,
                BILLNUM: ndoc,
                BILLDT: datedoc,
                NUMZ: parseInt(ndoc, 10) || 1,
                DATEZ: datedoc,
                MARK: rawCisArray.length > 0 ? 1 : 0,
                GTIN: gtin,
                SUBJID: '',
                RAW_CIS_ARRAY: rawCisArray
            });
        }

        return {
            records,
            metaHeader,
            encodingInfo: `XML УПД ФНС (${detectedEncoding.toUpperCase()})`
        };
    }
}