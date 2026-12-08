/** Module 4: pure schema, barcode and wizard operations. */
import { getNaklSchema, getPriceSchema, FieldRule } from './models.js';
import { ProfileManager } from './network_profiles.js';
import { JnvlpRegulatoryEngine } from './jnvlp_regions.js';
import { PharmaMath, GS1BarcodeValidator } from '../engine/pharma_math.js';

export function schemaTemplate(key) {
    if (key === 'price') return { schema: getPriceSchema(), driverId: 'price', profileKey: 'universal_1251' };
    if (!['neofarm', 'katren', 'stolichki'].includes(key)) throw new Error('Неизвестный шаблон');
    const schema = getNaklSchema();
    const reference = new Map(schema.fields.map(f => [f.name, f]));
    schema.fields = ProfileManager.getDbfFields(key, schema).map(f => {
        const r = reference.get(f.name);
        return new FieldRule(f.name, f.type, f.length, f.decimal, r?.required, r?.userName, r?.defaultValue, r?.synonyms || []);
    });
    return { schema, driverId: 'nakl', profileKey: key };
}

export function byteMeter(a, length) {
    const used = Math.max(0, Number(a?.maxActualLength) || 0);
    const capacity = Math.max(1, Number(length) || 1);
    const percent = used / capacity * 100;
    return { used, capacity, percent, width: Math.min(100, percent), tone: percent > 95 ? 'red' : percent >= 70 ? 'yellow' : 'green' };
}

export function enrichEanRow(row, lookup, schema) {
    const ean = String(row.EAN13 ?? '').trim();
    if (String(row.NAME ?? '').trim() || !/^\d{13}$/.test(ean) || (!GS1BarcodeValidator.validateEan13(ean) || GS1BarcodeValidator.isPlaceholderBarcode(ean))) return row;
    const product = lookup(ean);
    if (!product || !String(product.name ?? '').trim()) return row;
    const fields = new Set(schema.fields.map(f => f.name.toUpperCase()));
    const result = { ...row };
    for (const [field, key] of [['NAME','name'], ['FIRM','firm'], ['CNTR','cntr']]) {
        if (fields.has(field) && product[key] != null && String(product[key]).trim()) result[field] = String(product[key]);
    }
    if (fields.has('NDS') && product.nds != null && String(product.nds).trim() !== '' && Number.isFinite(Number(product.nds)) && Number(product.nds) >= 0 && Number(product.nds) <= 100) {
        result.NDS = Number(product.nds);
        if (PharmaMath.cleanDecimal(result.PRICE2) > 0 && PharmaMath.cleanDecimal(result.QNT) > 0) {
            const f = PharmaMath.calculateLine(result.QNT, result.PRICE2, result.NDS);
            for (const [key, val] of [['PRICE2N',f.price2n],['SUMSTR',f.sumstr],['SUMSNDS',f.sumsnds]]) if (fields.has(key)) result[key] = val;
        }
    }
    return result;
}

// Parse AIs only at actual boundaries, never search inside GTIN/serial/crypto.
// Supports the pharmaceutical fixed 13-character serial or GS-terminated variable serial.
export function parseWizardScan(value) {
    const raw = String(value ?? '').trim().replace(/^(?:\]d2|\]Q3)/, '').replace(/\[GS\]/g, '\x1d').replace(/^\x1d+/, '');
    if (/^\d{13}$/.test(raw) && GS1BarcodeValidator.validateEan13(raw) && !GS1BarcodeValidator.isPlaceholderBarcode(raw)) return { kind:'ean', ean:raw };
    const prefix = /^01(\d{14})21/.exec(raw);
    if (!prefix || !GS1BarcodeValidator.validateGtin14(prefix[1]) || GS1BarcodeValidator.isPlaceholderBarcode(prefix[1])) return { kind:'invalid' };
    let rest = raw.slice(prefix[0].length);
    const separator = rest.indexOf('\x1d');
    const serialLength = separator >= 7 && separator <= 13 ? separator : Math.min(13, rest.length);
    const serial = rest.slice(0, serialLength);
    if (!/^[!-~]{7,13}$/.test(serial)) return { kind:'invalid' };
    rest = rest.slice(serialLength).replace(/^\x1d/, '');
    const out = { kind:'dm', gtin:prefix[1], serial, expDate:'', batchLot:'', cryptoKey:'', cryptoTail:'', rawCode:raw };
    const seen = new Set();
    while (rest) {
        const ai = rest.slice(0,2); rest = rest.slice(2);
        if (seen.has(ai)) return { kind:'invalid' }; seen.add(ai);
        if (ai === '17') {
            const date = /^(\d{2})(\d{2})(\d{2})/.exec(rest);
            if (!date) return { kind:'invalid' };
            const y = 2000 + Number(date[1]), m = Number(date[2]), d = Number(date[3]);
            if (m < 1 || m > 12 || d > new Date(y,m,0).getDate()) return { kind:'invalid' };
            out.expDate = `${y}-${date[2]}-${String(d || new Date(y,m,0).getDate()).padStart(2,'0')}`;
            rest = rest.slice(6).replace(/^\x1d/, '');
        } else if (ai === '91') {
            if (!/^[!-~]{4}/.test(rest)) return { kind:'invalid' };
            out.cryptoKey = rest.slice(0,4); rest = rest.slice(4).replace(/^\x1d/, '');
        } else if (ai === '10' || ai === '92') {
            const i = rest.indexOf('\x1d');
            const token = i < 0 ? rest : rest.slice(0,i);
            if (!(ai === '10' ? /^[!-~]{1,20}$/ : /^[!-~]{44,88}$/).test(token)) return { kind:'invalid' };
            out[ai === '10' ? 'batchLot' : 'cryptoTail'] = token;
            rest = i < 0 ? '' : rest.slice(i+1);
        } else return { kind:'invalid' };
    }
    if (Boolean(out.cryptoKey) !== Boolean(out.cryptoTail)) return { kind:'invalid' };
    if (out.gtin.startsWith('0')) out.ean = out.gtin.slice(1);
    return out;
}

// PRICE1 is net producer price; PRICE2 is gross selling price.
export function wizardPrice({ price1, markup, nds, regprc = 0, region = '' }) {
    const inputs = [price1,markup,nds,regprc];
    if (inputs.some(v => v == null || String(v).trim() === '' || !Number.isFinite(Number(v)))) return null;
    const [p,m,t,r] = inputs.map(Number);
    if (p < 0 || m < 0 || t < 0 || t > 100 || r < 0) return null;
    const net = PharmaMath.roundMoney(p * (1 + m/100));
    const gross = PharmaMath.roundMoney(net * (1 + t/100));
    if (!Number.isFinite(net) || !Number.isFinite(gross)) return null;
    const ceiling = JnvlpRegulatoryEngine.calculatePriceCeiling(r, region, 'wholesale', p);
    let status = 'none', limit = null;
    if (r > 0) {
        if (ceiling.isSupported) { limit = ceiling.maxPriceNoVat; status = net > limit ? 'exceeded' : 'ok'; }
        else {
            const config = region && region !== 'default' ? JnvlpRegulatoryEngine.resolveRegion(region) : null;
            const pct = config?.wholesale?.[`tier${JnvlpRegulatoryEngine.getPriceTier(r)}`];
            if (Number.isFinite(pct)) {
                limit = PharmaMath.roundMoney(Math.min(p,r) + PharmaMath.roundMoney(r*pct/100));
                status = net > limit ? 'estimate-exceeded' : 'estimate';
            } else status = 'unverified';
        }
    }
    return { price1:p, markup:m, nds:t, regprc:r, net, gross, limit, status };
}
