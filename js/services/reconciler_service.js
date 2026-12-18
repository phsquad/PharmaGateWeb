/**
 * Каскадная сверка Заказ ↔ Накладная; генератор otkaz.dbf.
 * Developed by Alexander Talents Agency © 2026.
 */
import { PharmaMath } from '../engine/pharma_math.js';
import { decimal } from '../engine/edge_case_guard.js';
import { DateEngine } from '../engine/date_engine.js';
import { EncodingGuard } from '../engine/text_engine.js';
import { WebDBFEngine, DBFFieldDescriptor } from '../engine/dbf_engine.js';
import { OtkazFormatDriver } from '../domain/formats/otkaz_format.js';

const identity = r => ({ code: EncodingGuard.sanitizeCodepstProtek(r.CODEPST), ean: String(r.EAN13 ?? '').trim(), name: String(r.NAME ?? '').trim().toLowerCase() });
const qty = r => decimal(r.QNT);
const price = (r, order) => { const primary = order ? r.PRICE : r.PRICE2; const secondary = order ? r.PRICE2 : r.PRICE; const value = primary != null && String(primary).trim() !== '' ? primary : secondary;
    return decimal(typeof value === 'string' ? value.replace(/\s*(?:₽|руб\.?)\s*$/i, '') : value); };
const keyFields = ['code', 'ean', 'name'];
const constraints = ['code', 'ean'];
const selector = (field, key, code, ean) => JSON.stringify([field, key, code, ean]);
const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sortKey = lot => JSON.stringify([
    lot.keys.code, lot.keys.ean, lot.keys.name, lot.record.NAME, lot.record.SER, lot.record.GDATE,
    lot.record.DATEMADE, lot.record.FIRM, lot.record.NUMGTD, inn(lot.record)
]);
const delta = n => Math.round(n * 1e8) / 1e8;

// A possible substitute is a review hint, never a delivered unit.
const norm=s=>String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();
const inn=r=>norm(r.MNN||r.INN||r['МНН']);
function substitutes(lots){
    const byInn=new Map(),byWord=new Map();
    function add(index,key,lot){
        if(!key)return;
        if(!index.has(key))index.set(key,[]);
        index.get(key).push(lot);
    }
    for(const lot of lots){
        if(lot.lastOrder||lot.remaining<=0||!lot.keys.ean)continue;
        add(byInn,inn(lot.record),lot);
        add(byWord,norm(lot.keys.name).split(' ')[0],lot);
    }
    return (r,ean)=>{
        const different=lot=>lot.keys.ean!==ean;
        const match=byInn.get(inn(r))?.find(different);
        if(match)return match;
        const x=norm(r.NAME),first=x.split(' ')[0],words=new Set(x.split(' '));
        return byWord.get(first)?.find(lot=>{
            if(!different(lot))return false;
            const y=norm(lot.keys.name),other=new Set(y.split(' '));
            return x===y || (first.length>=4 && [...words].filter(w=>other.has(w)).length*2/(words.size+other.size)>=0.6);
        });
    };
}

export class ReconcilerService {
    static reconcile(orderRecords, naklRecords, priceTolerance = 0.01) {
        for (const [label, rows, isOrder] of [['Заказ',orderRecords,true],['Накладная',naklRecords,false]]) for (const [i,r] of rows.entries()) {
            const q = qty(r), p = price(r,isOrder);
            if (!Number.isFinite(q) || q < 0 || (isOrder && q === 0) || !Number.isFinite(p) || p < 0) throw new Error(`${label}, строка ${i+1}: необходимо корректное количество и цена`);
        }
        const discrepancies = [], otkazRecords = [];
        const todayIso = new Date().toISOString().split('T')[0];
        let totalOrderedSum = 0, totalDeliveredSum = 0, totalRefusedSum = 0;
        const available = { code: new Set(), ean: new Set(), name: new Set() };
        const lots = naklRecords.map(record => {
            const lot = { record, keys: identity(record), remaining: delta(qty(record)), price: price(record, false), lastOrder: null };
            lot.sortKey = sortKey(lot);
            const lineTotal = decimal(record.SUMSTR);
            lot.total = Number.isFinite(lineTotal) && lineTotal >= 0
                ? PharmaMath.roundMoney(lineTotal)
                : PharmaMath.roundMoney(lot.remaining * lot.price);
            return lot;
        }).sort((a, b) => a.price - b.price || compareText(a.sortKey, b.sortKey) ||
            a.remaining - b.remaining || a.total - b.total);

        // A lot belongs to the unconstrained or exact constraint buckets. Missing lot
        // identifiers use an empty bucket, which also matches a populated order identifier.
        const queues = new Map();
        for (const [rank, lot] of lots.entries()) {
            lot.rank = rank;
            totalDeliveredSum += lot.total;
            for (const field of keyFields) {
                if (!lot.keys[field]) continue;
                available[field].add(lot.keys[field]);
                const variants = constraints.map(key => key === field ? [null] : [null, lot.keys[key]]);
                for (const code of variants[0]) for (const ean of variants[1]) {
                    const id = selector(field, lot.keys[field], code, ean);
                    if (!queues.has(id)) queues.set(id, { lots: [], cursor: 0 });
                    queues.get(id).lots.push(lot);
                }
            }
        }

        const firstOrders = new Map();
        const orders = orderRecords.map((record, ordinal) => {
            const keys = identity(record), q = delta(qty(record)), p = price(record, true);
            const item = { record, keys, ordered: q, delivered: 0, price: p, ordinal, priceChanges: new Map() };
            totalOrderedSum += q * p;
            // Keep the strongest key that occurs in the document even when its lots are exhausted.
            const field = keyFields.find(key => keys[key] && available[key].has(keys[key]));
            if (!field) return item;
            const requested = constraints.map(key => key === field ? null : keys[key] || null);
            const exact = selector(field, keys[field], ...requested);
            if (!firstOrders.has(exact)) firstOrders.set(exact, item);
            const buckets = requested.map(value => value === null ? [null] : [value, '']);
            const matching = [];
            for (const code of buckets[0]) for (const ean of buckets[1]) {
                const queue = queues.get(selector(field, keys[field], code, ean));
                if (queue) matching.push(queue);
            }
            while (delta(q - item.delivered) > 0) {
                let next;
                for (const queue of matching) {
                    const entries = queue.lots;
                    while (queue.cursor < entries.length && entries[queue.cursor].remaining <= 0) queue.cursor++;
                    const candidate = entries[queue.cursor];
                    if (candidate && (!next || candidate.rank < next.rank)) next = candidate;
                }
                if (!next) break;
                const take = Math.min(next.remaining, delta(q - item.delivered));
                next.remaining = delta(next.remaining - take);
                item.delivered = delta(item.delivered + take);
                next.lastOrder = item;
                if (p > 0 && Math.abs(delta(next.price - p)) > priceTolerance)
                    item.priceChanges.set(next.price, (item.priceChanges.get(next.price) || 0) + take);
            }
            return item;
        });

        const ordersByField = { code: new Map(), ean: new Map(), name: new Map() };
        for (const [id, item] of firstOrders) {
            const [field, key, code, ean] = JSON.parse(id);
            if (!ordersByField[field].has(key)) ordersByField[field].set(key, {
                all: item, code: new Map(), ean: new Map()
            });
            const group = ordersByField[field].get(key);
            if (!group.code.has(code)) group.code.set(code, item);
            if (!group.ean.has(ean)) group.ean.set(ean, item);
        }
        // Surplus follows the last allocation, or the first compatible order if the lot was unused.
        for (const lot of lots) {
            if (lot.remaining <= 0) continue;
            if (!lot.lastOrder) {
                for (const field of keyFields) {
                    const group = ordersByField[field].get(lot.keys[field]);
                    if (!group) continue;
                    const code = field !== 'code' ? lot.keys.code : '';
                    const ean = field !== 'ean' ? lot.keys.ean : '';
                    const candidates = code && ean
                        ? [firstOrders.get(selector(field, lot.keys[field], code, ean)),
                           firstOrders.get(selector(field, lot.keys[field], code, null)),
                           firstOrders.get(selector(field, lot.keys[field], null, ean)),
                           firstOrders.get(selector(field, lot.keys[field], null, null))]
                        : code ? [group.code.get(code), group.code.get(null)]
                        : ean ? [group.ean.get(ean), group.ean.get(null)] : [group.all];
                    for (const item of candidates)
                        if (item && (!lot.lastOrder || item.ordinal < lot.lastOrder.ordinal)) lot.lastOrder = item;
                }
            }
            if (lot.lastOrder) {
                const item = lot.lastOrder;
                item.delivered = delta(item.delivered + lot.remaining);
                if (item.price > 0 && Math.abs(delta(lot.price - item.price)) > priceTolerance)
                    item.priceChanges.set(lot.price, (item.priceChanges.get(lot.price) || 0) + lot.remaining);
            } else {
                discrepancies.push({type:'UNORDERED_ITEM',severity:'CRITICAL',badge:'Излишек',code:lot.keys.code,name:String(lot.record.NAME || lot.keys.code),ordered:0,delivered:lot.remaining,difference:lot.remaining,message:'Незаказанный товар в накладной'});
            }
        }
        const findSubstitute=substitutes(lots);
        let underCount = 0;
        for (const item of orders) {
            const {record:r, keys, ordered, delivered} = item;
            const difference = delta(delivered-ordered);
            const base = {code:keys.code,name:String(r.NAME || keys.code),ordered,delivered,difference,orderPrice:item.price};
            if (difference < 0) {
                underCount++;
                const candidate=keys.ean&&findSubstitute(r,keys.ean);
                const missing = -difference, sum = PharmaMath.roundMoney(missing*item.price);
                totalRefusedSum += sum;
                discrepancies.push({...base,type:delivered === 0 ? 'MISSING_ITEM':'UNDER_DELIVERY',severity:delivered === 0?'CRITICAL':'WARNING',badge:candidate?'Возможный пересорт / замена':'Недостача',message:(candidate?`Проверьте «${candidate.record.NAME}» (${candidate.keys.ean} вместо ${keys.ean}). `:'')+`Не поставлено ${missing} шт. на ${sum.toFixed(2)} руб.`});
                otkazRecords.push({ NUMZ:r.NUMZ ?? null, DATEZ:DateEngine.parseAnyDate(r.DATEZ) || null, CODEPST:keys.code, DATEEXP:todayIso, PODR:String(r.PODR ?? ''), QNT:missing, PRICE:item.price, PODRCD:String(r.PODRCD ?? '') });
            } else if (difference > 0) {
                discrepancies.push({...base,type:'OVER_DELIVERY',severity:'CRITICAL',badge:'Излишек',message:`Перепоставка: +${difference} шт.`});
            }
            for (const [actual, count] of item.priceChanges) discrepancies.push({...base,type:'PRICE_MISMATCH',severity:'WARNING',badge:'Цена отличается',actualPrice:actual,priceDifference:PharmaMath.roundMoney(actual-item.price),message:`Заказ ${item.price.toFixed(2)} → поставка ${actual.toFixed(2)} руб. (${delta(count)} шт.)`});
        }
        // Unrelated goods and surplus cannot compensate for a missing line.
        const orderedUnits = delta(orders.reduce((sum,item)=>sum+item.ordered,0));
        const fulfilledUnits = delta(orders.reduce((sum,item)=>sum+Math.min(item.ordered,item.delivered),0));
        const unitRatePercent = orderedUnits ? Math.round(10000*fulfilledUnits/orderedUnits)/100 : 0;
        return { orderedUnits, fulfilledUnits, unitRatePercent, orderedPositions:orderRecords.length, fulfilledPositions:orderRecords.length-underCount, deliveredPositions:naklRecords.length,
            fulfillmentRatePercent:orderRecords.length?Math.round((orderRecords.length-underCount)/orderRecords.length*100):0,
            totalOrderedSum:PharmaMath.roundMoney(totalOrderedSum), totalDeliveredSum:PharmaMath.roundMoney(totalDeliveredSum), totalRefusedSum:PharmaMath.roundMoney(totalRefusedSum), discrepancies, otkazRecords };
    }

    static saveOtkazDBF(otkazRecords) {
        const schema = OtkazFormatDriver.getSchema();
        for (const [i,r] of otkazRecords.entries()) {
            if (!/^\d{1,15}$/.test(String(r.NUMZ ?? '')) || !Number.isSafeInteger(Number(r.NUMZ)) || Number(r.NUMZ) <= 0 || !String(r.CODEPST ?? '').trim() || !Number.isFinite(Number(r.QNT)) || Number(r.QNT) <= 0 || !Number.isFinite(Number(r.PRICE)) || Number(r.PRICE) < 0) throw new Error(`Строка отказа ${i+1}: проверьте NUMZ, CODEPST, QNT и PRICE заказа`);
        }
        const normalized = OtkazFormatDriver.serializeForDbf(otkazRecords, schema);
        for (const [i,r] of normalized.entries()) for (const f of schema.fields) {
            const v = r[f.name];
            if (f.type === 'N') {
                const n = Number(v), formatted = n.toFixed(f.decimal);
                if (!Number.isFinite(n) || formatted.length > f.length || Math.abs(n-Number(formatted)) > 1e-8) throw new Error(`Строка отказа ${i+1}: ${f.name} не помещается в DBF без потери точности`);
            } else if (f.type === 'C') {
                const text = String(v ?? '').trim(), bytes = WebDBFEngine.encodeCP866(text);
                if (bytes.length > f.length || WebDBFEngine.decodeCP866(bytes) !== text) throw new Error(`Строка отказа ${i+1}: ${f.name} не представимо в CP866/DBF`);
            }
        }
        const fields = schema.fields.map(f => new DBFFieldDescriptor(f.name, f.type, f.length, f.decimal));
        return WebDBFEngine.writeDBF(fields, normalized, OtkazFormatDriver.defaultEncoding);
    }
}
