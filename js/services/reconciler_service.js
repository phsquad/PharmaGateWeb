/**
 * Каскадная сверка Заказ ↔ Накладная; генератор otkaz.dbf.
 * Developed by Alexander Talents Agency © 2026.
 */
import { PharmaMath } from '../engine/pharma_math.js';
import { DateEngine } from '../engine/date_engine.js';
import { EncodingGuard } from '../engine/text_engine.js';
import { WebDBFEngine, DBFFieldDescriptor } from '../engine/dbf_engine.js';
import { OtkazFormatDriver } from '../domain/formats/otkaz_format.js';

const identity = r => ({ code: EncodingGuard.sanitizeCodepstProtek(r.CODEPST), ean: String(r.EAN13 ?? '').trim(), name: String(r.NAME ?? '').trim().toLowerCase() });
const qty = r => PharmaMath.cleanDecimal(r.QNT, NaN);
const price = (r, order) => { const primary = order ? r.PRICE : r.PRICE2; const secondary = order ? r.PRICE2 : r.PRICE; return PharmaMath.cleanDecimal(primary != null && String(primary).trim() !== '' ? primary : secondary, NaN); };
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
        const indices = {code:new Map(), ean:new Map(), name:new Map()};
        const lots = naklRecords.map((record, idx) => {
            const keys = identity(record), q = qty(record), p = price(record, false);
            totalDeliveredSum += record.SUMSTR != null && String(record.SUMSTR).trim() !== '' ? PharmaMath.cleanDecimal(record.SUMSTR) : q*p;
            const lot = { record, idx, keys, remaining:q, price:p, lastOrder:null };
            for (const key of Object.keys(indices)) if (keys[key]) {
                if (!indices[key].has(keys[key])) indices[key].set(keys[key], []);
                indices[key].get(keys[key]).push(lot);
            }
            return lot;
        });
        const orders = orderRecords.map(record => {
            const keys = identity(record), q = qty(record), p = price(record,true);
            const item = {record, keys, ordered:q, delivered:0, price:p, priceChanges:new Map()};
            totalOrderedSum += q*p;
            // Strongest available key first. Never fall through just because a matching lot is exhausted.
            let candidates = [];
            for (const key of ['code','ean','name']) if (keys[key] && indices[key].has(keys[key])) { candidates = indices[key].get(keys[key]); break; }
            for (const lot of candidates) {
                // A fallback name/EAN may not override a conflicting supplied stronger identifier.
                if (keys.code && lot.keys.code && keys.code !== lot.keys.code) continue;
                if (keys.ean && lot.keys.ean && keys.ean !== lot.keys.ean) continue;
                // Remember an association even if this lot is only surplus.
                if (lot.lastOrder === null) lot.lastOrder = item;
                const take = Math.min(lot.remaining, Math.max(0, delta(q-item.delivered)));
                if (take <= 0) continue;
                lot.remaining = delta(lot.remaining-take);
                item.delivered = delta(item.delivered+take);
                lot.lastOrder = item;
                if (p > 0 && Math.abs(delta(lot.price-p)) > priceTolerance) item.priceChanges.set(lot.price, (item.priceChanges.get(lot.price)||0)+take);
            }
            return item;
        });
        // Attribute each unallocated unit exactly once, including split deliveries and repeated order lines.
        for (const lot of lots) {
            if (lot.remaining <= 0) continue;
            if (lot.lastOrder) {
                lot.lastOrder.delivered = delta(lot.lastOrder.delivered + lot.remaining);
                const o = lot.lastOrder;
                if (o.price > 0 && Math.abs(delta(lot.price-o.price)) > priceTolerance) o.priceChanges.set(lot.price, (o.priceChanges.get(lot.price)||0)+lot.remaining);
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
            for (const [actual, count] of item.priceChanges) discrepancies.push({...base,type:'PRICE_MISMATCH',severity:'WARNING',badge:'Цена уплыла',actualPrice:actual,priceDifference:PharmaMath.roundMoney(actual-item.price),message:`Заказ ${item.price.toFixed(2)} → поставка ${actual.toFixed(2)} руб. (${delta(count)} шт.)`});
        }
        // Unrelated goods and surplus cannot compensate for a missing line.
        const orderedUnits = delta(orders.reduce((sum,item)=>sum+item.ordered,0));
        const fulfilledUnits = delta(orders.reduce((sum,item)=>sum+Math.min(item.ordered,item.delivered),0));
        const unitRatePercent = orderedUnits ? Math.round(10000*fulfilledUnits/orderedUnits)/100 : 0;
        return { orderedUnits, fulfilledUnits, unitRatePercent, orderedPositions:orderRecords.length, deliveredPositions:naklRecords.length,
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
