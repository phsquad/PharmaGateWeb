import { EdgeCaseGuard, decimal, vatRate, expiryDate } from '../engine/edge_case_guard.js';
/** PharmaScan: pure parsing, mapping and document rules. No network or DOM. */
import { DataMatrixParser } from '../engine/text_engine.js';
import { GS1BarcodeValidator as GS1, PharmaMath } from '../engine/pharma_math.js';
import { DateEngine } from '../engine/date_engine.js';
import { parseWizardScan } from './editor_tools.js';
import { JnvlpRegulatoryEngine } from './jnvlp_regions.js';
import { MAPPING_1C_TO_SENTINEL } from '../services/universal_importer.js';
import { ColumnPresetManager } from './column_presets.js';
export const NETWORKS = ['1С','Протек','Катрен','Пульс','НЕО-ФАРМ','Ригла','Столички','Апрель','Другая сеть'];
export const FIELDS = Object.freeze({ NAME:'Наименование', CODEPST:'Артикул', EAN13:'EAN / штрихкод', GTIN:'GTIN', BARCODE:'Code 128 / иной код', PRICE2:'Цена с НДС', PRICE1:'Цена производителя без НДС', NDS:'НДС, %', REGPRC:'Реестровая цена', STOCK:'Остаток', SUPPLIER:'Поставщик', LOCATION:'Место хранения', FIRM:'Производитель', CNTR:'Страна', SER:'Серия', GDATE:'Годен до', TRADE:'Торговое название', INN:'МНН / действующее вещество', FORM:'Форма выпуска', DOSAGE:'Дозировка', PACK:'Упаковка', REGNO:'Номер РУ', KIND:'Категория', JNVLP:'ЖНВЛП', REFERENCE:'Источник записи' });
const norm = v => String(v ?? '').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[\s._%\-/]+/g,'');
const aliases = { ШТРИХКОДЫ:'EAN13', КОДEAN:'EAN13', КОДШТРИХОВОЙ:'EAN13', ШТРИХОВОЙКОД:'EAN13', EAN8:'EAN13', EAN13:'EAN13', КОД128:'BARCODE', CODE128:'BARCODE', BARCODE128:'BARCODE', ОСТАТОК:'STOCK', ОСТАТКИ:'STOCK', ОСТАТОКНАСКЛАДЕ:'STOCK', ДОСТУПНО:'STOCK', СВОБОДНЫЙОСТАТОК:'STOCK', STOCK:'STOCK', BALANCE:'STOCK', QNT:'STOCK', КОЛИЧЕСТВО:'STOCK', КОЛВО:'STOCK', КВО:'STOCK', ПОСТАВЩИК:'SUPPLIER', КОНТРАГЕНТ:'SUPPLIER', SUPPLIER:'SUPPLIER', МЕСТОХРАНЕНИЯ:'LOCATION', СКЛАД:'LOCATION', ЯЧЕЙКА:'LOCATION', LOCATION:'LOCATION', WAREHOUSE:'LOCATION', ЦЕНАРОЗНИЧНАЯ:'PRICE2', РОЗНИЧНАЯЦЕНА:'PRICE2', ЦЕНАЗАКУПКИ:'PRICE2', PRICE:'PRICE2', ЦЕНАРЕАЛИЗАЦИИ:'PRICE2', СЕРИЯПАРТИИ:'SER', ПОЛНОЕНАИМЕНОВАНИЕ:'NAME', НОМЕНКЛАТУРАНАИМЕНОВАНИЕ:'NAME' };
const baseAliases = Object.fromEntries(Object.entries(MAPPING_1C_TO_SENTINEL).map(([k,v])=>[norm(k),v==='QNT'?'STOCK':v]));
const validGtin = s => /^\d{8}$|^\d{13}$|^\d{14}$/.test(s) && GS1.validateBarcode(s) && !GS1.isPlaceholderBarcode(s);
export function barcodeKey(value) { const s=String(value??'').trim(); return validGtin(s) ? `g:${s.padStart(14,'0')}` : s && !/^\d{8}$|^\d{13}$|^\d{14}$/.test(s) ? `c:${s}` : ''; }
export function parseScan(value, format='') {
    const optical=['data_matrix','qr_code','code_128','ean_13','ean_8','itf'].includes(format);
    // Optical decoders provide real control bytes. Do not reinterpret literal
    // [GS]/<GS> sequences inside a decoded serial or cryptographic tail.
    const original=optical?String(value??''):String(value??'').replace(/[\r\n]+$/,'').trim();
    const aim=/^\](d2|C1|C0|E0|Q3)/i.exec(original)?.[1];
    let raw=original.replace(/^\](?:d2|C1|C0|E0|Q3)/i,'');
    if(!optical)raw=raw.replace(/\[GS\]|<GS>/g,'\x1d');
    const leadingGS=raw.startsWith('\x1d');
    raw=raw.replace(/^\x1d+/,'');
    if (!raw || raw.length>512) throw Error('Пустой или слишком длинный код');
    const gs1=aim?.toLowerCase()==='d2'||aim?.toUpperCase()==='C1'||aim?.toUpperCase()==='Q3'||(optical&&leadingGS)||((format==='data_matrix'||format==='qr_code')&&/^01\d{14}/.test(raw))||/^01\d{14}(?:21|17|10|91)/.test(raw)||raw.startsWith('(01)');
    if (gs1) {
        if (raw.startsWith('(01)')) raw=raw.replace(/\((01|10|17|21|91|92)\)/g,(_,ai,offset)=>(offset?'\x1d':'')+ai);
        const strict=optical?{kind:'invalid'}:parseWizardScan(raw);
        // Legacy parser is reused for artifact normalization; strict AI parsing prevents false dates inside serial/crypto.
        const clean=optical?raw:DataMatrixParser.cleanScannerArtifacts(raw);
        let fields;
        if (strict.kind==='dm') fields={gtin:strict.gtin,serial:strict.serial,batch:strict.batchLot,expiry:strict.expDate,cryptoKey:strict.cryptoKey,cryptoTail:strict.cryptoTail};
        else {
            fields={}; const seen=new Set(); let rest=clean;
            while(rest) {
                rest=rest.replace(/^\x1d+/,''); if(!rest) break;
                const ai=rest.slice(0,2); rest=rest.slice(2);
                if(seen.has(ai)) throw Error('Повтор AI '+ai); seen.add(ai);
                const lengths={'01':14,'17':6,'91':4};
                let token; if(lengths[ai]) { token=rest.slice(0,lengths[ai]); rest=rest.slice(lengths[ai]); if(token.length!==lengths[ai]) throw Error('Неполный AI '+ai); }
                else if(['10','21','92'].includes(ai)) { const i=rest.indexOf('\x1d'); token=i<0?rest:rest.slice(0,i); rest=i<0?'':rest.slice(i+1); if(!/^[!-~]{1,90}$/.test(token)||token.length>(ai==='92'?90:20)) throw Error('Некорректный AI '+ai); }
                else throw Error('Неподдерживаемый AI '+ai);
                if(ai==='01') fields.gtin=token;
                if(ai==='21') fields.serial=token;
                if(ai==='10') fields.batch=token;
                if(ai==='91') fields.cryptoKey=token;
                if(ai==='92') fields.cryptoTail=token;
                if(ai==='17') { if(!/^\d{6}$/.test(token)) throw Error('Некорректная дата AI 17'); const y=2000+Number(token.slice(0,2)),m=Number(token.slice(2,4)),d=Number(token.slice(4)); const max=new Date(Date.UTC(y,m,0)).getUTCDate(); if(m<1||m>12||d>max) throw Error('Некорректная дата AI 17'); fields.expiry=`${y}-${token.slice(2,4)}-${String(d||max).padStart(2,'0')}`; }
            }
        }
        if(!/^\d{14}$/.test(fields.gtin||'')||!validGtin(fields.gtin)) throw Error('Неверная контрольная цифра GTIN');
        if(fields.cryptoKey&&!/^[!-~]{4}$/.test(fields.cryptoKey)) throw Error('Некорректный AI 91');
        if(fields.cryptoTail&&!/^[!-~]{44,88}$/.test(fields.cryptoTail)) throw Error('Некорректный AI 92');
        if(Boolean(fields.cryptoKey)!==Boolean(fields.cryptoTail)) throw Error('Неполный криптохвост');
        return {...fields,kind:aim?.toUpperCase()==='C1'||format==='code_128'?'GS1-128':format==='qr_code'||aim?.toUpperCase()==='Q3'?'GS1 QR':'GS1 DataMatrix',raw,key:barcodeKey(fields.gtin),sgtin:fields.serial?fields.gtin+fields.serial:'',ean:fields.gtin.startsWith('0')?fields.gtin.slice(1):''};
    }
    if (format==='code_128'||aim?.toUpperCase()==='C0') return {kind:'Code 128',raw,key:`c:${raw}`,code:raw};
    if (/^\d{8}$|^\d{13}$|^\d{14}$/.test(raw)) { if(!validGtin(raw)) throw Error('Неверная контрольная цифра штрихкода'); return {kind:raw.length===8?'EAN-8':raw.length===13?'EAN-13':'GTIN-14',raw,key:barcodeKey(raw),gtin:raw.padStart(14,'0'),ean:raw.length===14?(raw.startsWith('0')?raw.slice(1):''):raw}; }
    if (format==='qr_code'||format==='data_matrix') { if(raw.length>100||/[\x00-\x1f\x7f]/.test(raw)) throw Error('Не товарный код: QR/DataMatrix должен содержать один короткий идентификатор'); return {kind:format==='qr_code'?'QR':'DataMatrix',raw,key:`c:${raw}`,code:raw}; }
    if (!/^[\x20-\x7e]{1,100}$/.test(raw)) throw Error('Неподдерживаемый код');
    return {kind:'Code 128 / ручной код',raw,key:`c:${raw}`,code:raw};
}
export function expiryStatus(value, now=new Date()) { if(!value) return {days:null,label:'Срок не указан',critical:false}; const iso=String(value); const t=Date.parse(iso+'T00:00:00Z'); if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==iso) return {days:null,label:'Срок не распознан',critical:false}; const today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()); const days=Math.round((t-today)/86400000); return {days,critical:days<180,label:days<0?`ПРОСРОЧЕНО (${Math.abs(days)} дн.)`:`${days} дн. до окончания`}; }
export function suggestMapping(headers, network='Другая сеть', saved={}) {
    const id={'Протек':'protek_excel','Катрен':'katren_excel','Пульс':'pulse_excel'}[network];
    const preset=Object.fromEntries(Object.entries(ColumnPresetManager.DEFAULT_PRESETS[id]?.mapping||{}).map(([k,v])=>[norm(k),v==='QNT'?'STOCK':v]));
    return Object.fromEntries(headers.map(h=>{ const n=norm(h); const candidate=Object.hasOwn(saved,h)?saved[h]:preset[n]||aliases[n]||baseAliases[n]||Object.keys(FIELDS).find(k=>norm(k)===n)||''; return [h,Object.hasOwn(FIELDS,candidate)?candidate:'']; }));
}
const text=v=>v==null?'':String(v).trim();
const numeric=v=>{if(v==null||text(v)==='')return null;const n=Number(text(v).replace(/[\s\u00a0]/g,'').replace(',','.'));return Number.isFinite(n)?n:null;};
export function mapProduct(row,mapping={}) { const out={}; for(const [k,v] of Object.entries(row||{})) {const field=mapping[k]; if(!Object.hasOwn(FIELDS,field)||v==null||v==='')continue; if(out[field]!=null&&out[field]!=='')continue; out[field]=field==='NDS'?(Number.isFinite(vatRate(v))?vatRate(v):null):['PRICE1','PRICE2','REGPRC','STOCK'].includes(field)?(Number.isFinite(decimal(v))?decimal(v):null):field==='GDATE'?(expiryDate(v)||String(v)):text(v); } return out; }
export function productKeys(row) { return [...new Set([...([row.EAN13,row.GTIN].flatMap(v=>String(v??'').split(/[;,\n]/)).map(v=>barcodeKey(v)).filter(k=>k.startsWith('g:'))),...(row.BARCODE?[`c:${row.BARCODE}`]:[])].filter(Boolean))]; }
export function lookupRows(rows,key,{allowIdenticalProducts=false}={}) {
    const hits=rows.filter(row=>productKeys(row).includes(key));
    if(!hits.length)return null;
    if(hits.length===1)return hits[0];
    if(allowIdenticalProducts){
        const fields=Object.keys(FIELDS);
        const first=hits[0];
        if(hits.every(row=>fields.every(field=>Object.is(row[field],first[field]))))return first;
    }
    return {ambiguous:true,count:hits.length};
}
export function retailEstimate(p,region) { const reg=numeric(p?.REGPRC),vat=numeric(p?.NDS),producer=numeric(p?.PRICE1); if(!(reg>0))return {label:'ЖНВЛП: статус неизвестен (нет реестровой цены)'}; const verified=JnvlpRegulatoryEngine.calculatePriceCeiling(reg,region,'retail',producer); const conf=JnvlpRegulatoryEngine.resolveRegion(region); const pct=conf?.retail?.[`tier${JnvlpRegulatoryEngine.getPriceTier(reg)}`]; if(!Number.isFinite(pct)||vat==null||vat<0||vat>100)return {label:'ЖНВЛП: цена из базы; укажите регион и НДС'}; const net=verified.isSupported?verified.maxPriceNoVat:PharmaMath.roundMoney((producer>0?Math.min(producer,reg):reg)+PharmaMath.roundMoney(reg*pct/100)); const gross=PharmaMath.roundMoney(net*(1+vat/100)); return {gross,verified:verified.isSupported,label:`${verified.isSupported?'Расчёт по подтверждённой модели':'ОЦЕНКА, ставки не подтверждены'}: ${gross.toFixed(2)} ₽ с НДС ${vat}% (${conf.name})`}; }
export function addScan(lines,scan,product,source) { const serial=scan.sgtin; if(serial&&lines.some(l=>l.scan.sgtin===serial))return false; const existing=!serial&&lines.find(l=>!l.transferred&&!l.scan.sgtin&&l.scan.key===scan.key&&l.source===source&&l.scan.batch===scan.batch&&l.scan.expiry===scan.expiry); if(existing)existing.quantity++;else lines.push({scan,product:product||{},source,quantity:1});return true; }
export function invoiceRows(lines) { return lines.map(({scan,product:p,quantity,source})=>{const price=numeric(p.PRICE2),nds=numeric(p.NDS); const r={...p,NAME:p.NAME||'',CODEPST:p.CODEPST||'',EAN13:scan.ean?.length===13?scan.ean:(String(p.EAN13||'').length===13?p.EAN13:''),GTIN:scan.gtin||p.GTIN||'',QNT:quantity,SER:scan.batch||p.SER||'',GDATE:scan.expiry||p.GDATE||null,MARK:scan.sgtin?1:0,SGTIN:scan.sgtin||'',KIZ:scan.sgtin?`01${scan.gtin}21${scan.serial}`:'',SCANCODE:scan.raw,SCAN_SOURCE:source}; if(price!=null&&nds!=null&&nds>=0&&nds<=100)Object.assign(r,Object.fromEntries(Object.entries(PharmaMath.calculateLine(quantity,price,nds)).map(([k,v])=>[k.toUpperCase(),v]))); return r;}); }
export function demoCatalog() { return Array.from({length:50},(_,i)=>{const stem='46012345'+String(i).padStart(4,'0'),ean=stem+GS1.calculateModulo10(stem);return {NAME:i===0?'ДЕМО - Лекарство ЖНВЛП':i===1?'ДЕМО - Лекарство (просрочка)':i===2?'ДЕМО - БАД':`ДЕМО - Позиция ${i+1}`,CODEPST:`DEMO${i+1}`,EAN13:ean,GTIN:'0'+ean,PRICE1:100+i,PRICE2:120+i,NDS:10,REGPRC:i<2?110+i:null,STOCK:20+i,SUPPLIER:'Учебный поставщик',LOCATION:`A-${i+1}`,demo:true};}); }
export function demoCodes(){const [a,b,c]=demoCatalog();const unknown='299999999999';return [`01${a.GTIN}21DemoAbc123456\x1d1729123110LOT1`,`01${b.GTIN}21DemoAbc123457\x1d1720010110LOT2`,c.EAN13,unknown+GS1.calculateModulo10(unknown)];}

// 2026.3.4 — independent field-agent ledger; never enters the pharmacy GS1 parser.
export const AGENT_COLUMNS = Object.freeze(['Дата','Препарат','Кол-во','Бонус','Номер','Агент','ФИО','Комментарии']);
const canonicalNumber = s => String(s).replace(/^0+(?=\d)/,'');
// Strip scanner framing and invisible Unicode without changing meaningful separators.
export function cleanAgentCode(value){return String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').trim();}
function singleAgentNumber(value){
    const s=cleanAgentCode(value).replace(/^№\s*/, '').replace(/^[Сс]/,'C');
    const m=s.match(/^(?:[\p{L}][\p{L}\d]*[-–—/])?(\d{1,15})$/u);
    return m?canonicalNumber(m[1]):null;
}
export function normalizeAgentQR(raw) {
    const full=cleanAgentCode(raw);
    if(!full||full.length>8192)throw Error('Пустой или слишком длинный QR');
    let candidates=[full];
    if(/^https?:\/\//i.test(full)){
        const u=new URL(full);
        const path=decodeURIComponent(u.pathname).split('/').filter(Boolean);
        const named=[...u.searchParams].filter(([k])=>/^(id|number|num|code|serial|qr|n|номер)$/i.test(k)).map(([,v])=>v);
        // A numeric tracking parameter is not a package number. Only the last path segment is eligible.
        candidates=[...named,path.at(-1)||'',decodeURIComponent(u.hash.slice(1))];
    }
    const numbers=new Set(candidates.map(singleAgentNumber).filter(n=>n!==null));
    if(numbers.size!==1){const error=Error('QR не содержит однозначного номера. Введите номер со стикера вручную.');error.code='AGENT_NUMBER_REQUIRED';error.reason=numbers.size?'ambiguous':'missing';throw error;}
    return {full,number:[...numbers][0]};
}
export function agentNumbers(cell,{maxRange=200,maxTotal=20000}={}){
    const text=cleanAgentCode(cell);if(!text)return [];
    if(text.length>200000)throw Error('Слишком длинный список номеров');
    if(/^https?:\/\//i.test(text)&&!/[;,\s]/.test(text))return [normalizeAgentQR(text).number];
    const out=new Set();
    for(const part of text.replace(/№\s+/g,'№').replace(/(\d)\s*([-–—])\s*(?=\d)/g,'$1$2').split(/[,;\s]+/).filter(Boolean)){
        const range=part.match(/^(\d{1,15})[-–—](\d{1,15})$/);
        if(range){const a=Number(range[1]),b=Number(range[2]);if(b<a||b-a+1>maxRange)throw Error('Недопустимый диапазон (максимум '+maxRange+' номеров): '+part);for(let n=a;n<=b;n++)out.add(String(n));}
        else out.add(normalizeAgentQR(part).number);
        if(out.size>maxTotal)throw Error('Слишком много номеров в списке (максимум '+maxTotal+')');
    }return [...out];
}
// 2026.4.3: inspect clipboard lines before a single-line input strips CR/LF.
// This is an input-only repair: registry imports and the write pipeline stay strict.
export function prepareAgentPaste(raw){
    const text=String(raw??'');
    if(text.length>200000)throw Error('Слишком длинный список номеров. Разделите вставку на части.');
    const entries=[],links=[],invalid=[],numbers=new Set();
    const lines=text.split(/\r\n|[\r\n\u2028\u2029]/);
    for(let i=0;i<lines.length;i++){
        const line=cleanAgentCode(lines[i]);if(!line)continue;
        let parsed;
        if(/^https?:\/\/\S+$/i.test(line)){
            try{parsed=[normalizeAgentQR(line).number];}
            catch(e){
                // A URL with competing numbers or an explicit malformed serial is
                // not an ordinary homepage link; leave it for manual correction.
                let general=false;
                if(e.code==='AGENT_NUMBER_REQUIRED'&&e.reason==='missing'){
                    try{const u=new URL(line);general=!!u.hostname&&!/\d/.test(decodeURIComponent(u.pathname).split('/').filter(Boolean).at(-1)||'')&&!/\d/.test(decodeURIComponent(u.hash.slice(1)))&&![...u.searchParams.keys()].some(k=>/^(id|number|num|code|serial|qr|n|номер)$/i.test(k));}catch{}
                }
                if(general){links.push(i+1);entries.push({line,link:true});continue;}
                invalid.push(i+1);entries.push({line});continue;
            }
        }else{
            try{parsed=agentNumbers(line,{maxTotal:1000});}
            catch{invalid.push(i+1);entries.push({line});continue;}
        }
        const unique=[];
        for(const n of parsed){if(numbers.has(n))continue;numbers.add(n);unique.push(n);if(numbers.size>1000)throw Error('Слишком много номеров в списке (максимум 1000). Разделите вставку на части.');}
        if(unique.length)entries.push({line,numbers:unique});
    }
    const skipLinks=numbers.size>0;
    // Keep malformed non-link rows verbatim. Block submission until the user edits them.
    // Keep standalone links too if there are no usable numbers at all.
    const value=entries.filter(e=>!(e.link&&skipLinks)).map(e=>e.numbers?e.numbers.join(', '):e.line).join('; ');
    const label=a=>a.length===1?'Строка '+a[0]:'Строки '+a.slice(0,12).join(', ')+(a.length>12?' и ещё '+(a.length-12):'');
    const messages=[];
    if(links.length)messages.push(label(links)+': '+(links.length===1?'ссылка без номера упаковки':'ссылки без номера упаковки')+'. '+(skipLinks?'Исключено из вставки. Корректные номера сохранены.':'Введите номер со стикера вручную.'));
    if(invalid.length)messages.push(label(invalid)+': некорректный или неоднозначный номер. Исправьте указанные строки; данные не удалены.');
    return {value,numbers:[...numbers],ignoredLines:skipLinks?links:[],invalidLines:invalid,blocked:invalid.length>0||(!skipLinks&&links.length>0),warning:messages.join(' ')};
}
// Historical registries can contain larger ranges from older releases. Keep them indexed.
export function registryAgentNumbers(cell){return agentNumbers(cell,{maxRange:10001});}
const headerKey=x=>cleanAgentCode(x).toLocaleLowerCase('ru').replace(/[\s\-–—.]+/g,'');
export function numericExpression(value){const s=String(value??'').trim().replace(/\s+/g,'').replace(/,/g,'.');if(!s||s.length>100||!/^\d+(?:\.\d+)?(?:[+*/-]\d+(?:\.\d+)?)*$/.test(s))throw Error('Введите число или простое выражение, например 1000+500');const tokens=s.match(/\d+(?:\.\d+)?|[+*/-]/g);let total=0,term=Number(tokens[0]),sign=1;for(let i=1;i<tokens.length;i+=2){const n=Number(tokens[i+1]),op=tokens[i];if(op==='*')term*=n;else if(op==='/'){if(n===0)throw Error('Деление на ноль');term/=n;}else{total+=sign*term;term=n;sign=op==='+'?1:-1;}}const n=total+sign*term;if(!Number.isFinite(n)||n<0||n>1e12)throw Error('Число вне допустимого диапазона');return Math.round(n*100)/100;}
export function agentBonus(value){
    const s=cleanAgentCode(value).toLocaleLowerCase('ru').replace(/\s+/g,'').replace(/₽$|руб\.?$/,'').replace(',','.');
    if(s==='безбонуса')return 0;
    if(/[+*/-]/.test(s))return numericExpression(s);
    if(!/^\d+(?:\.\d{1,2})?$/.test(s)||!Number.isFinite(Number(s)))throw Error('Укажите бонус числом или «без бонуса»');return Number(s);
}
export function agentLayout(matrix){
    if(!Array.isArray(matrix)||matrix.some(r=>!Array.isArray(r)))throw Error('Некорректный формат реестра');
    const keys=AGENT_COLUMNS.map(headerKey);let partial=false;
    for(let i=0;i<Math.min(5,matrix.length);i++){
        const row=matrix[i].slice(0,8).map(headerKey),indices=keys.map(k=>row.indexOf(k));
        if(indices.every(n=>n>=0)&&new Set(row).size===8)return {indices,headerRow:i+1,fallback:false};
        if(row.filter(x=>keys.includes(x)).length>=2)partial=true;
    }
    if(partial)throw Error('Неполные или повторяющиеся заголовки: проверьте 8 колонок в A:H');
    return {indices:keys.map((_,i)=>i),headerRow:0,fallback:true};
}
export function agentRows(matrix,layout=agentLayout(matrix)){
    const rows=[];
    for(let i=layout.headerRow;i<matrix.length;i++){
        const r=matrix[i];if(!r.some(x=>String(x??'').trim()))continue;
        const row=Object.fromEntries(AGENT_COLUMNS.map((k,j)=>[k,String(r[layout.indices[j]]??'').trim()]));
        if(!row['Номер']&&r.some(x=>/^(итого|всего)(?:\s|:|$)/i.test(String(x??'').trim())))continue;
        if(!row['Номер']){
            // Ignore introductory title rows only before any positional data; never silently drop a malformed visit.
            if(layout.fallback&&i<5&&!rows.length&&r.filter(x=>String(x??'').trim()).length===1)continue;
            throw Error('Строка '+(i+1)+': отсутствует номер упаковки');
        }
        try{registryAgentNumbers(row['Номер']);if(row['Бонус']!=='')row['Бонус']=agentBonus(row['Бонус']);}catch(e){throw Error('Строка '+(i+1)+': '+e.message);}
        rows.push({...row,_sourceRow:i+1});
    }
    if(layout.fallback&&!rows.length&&matrix.some(r=>r.some(x=>String(x??'').trim()))&&!matrix.every(r=>!r.some(x=>String(x??'').trim())||r.some(x=>/^(итого|всего)(?:\s|:|$)/i.test(String(x??'').trim()))))throw Error('Не найдены заголовки или строки реестра A:H');
    return rows;
}
export function agentConflicts(row,index){return agentNumbers(row['Номер']).filter(n=>index.has(n));}
export function removeAgentConflicts(row,index){const nums=agentNumbers(row['Номер']).filter(n=>!index.has(n));return nums.length?{...row,'Номер':nums.join(','),'Кол-во':nums.length}:null;}
export function agentCacheInfo(at,count,now=Date.now()){
    if(!Number.isFinite(at)||at<=0)return {text:'Снимок не загружен',stale:false};
    const stale=now-at>4*60*60*1000;return {text:'Снимок от '+new Date(at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})+' · '+count+' записей'+(stale?' · ⚠ старше 4 часов':''),stale};
}
export function agentDebounce(map,raw,now=Date.now()){
    let key=cleanAgentCode(raw);try{key=normalizeAgentQR(key).number;}catch{}
    for(const [k,t] of map)if(now-t>=2500)map.delete(k);
    if(map.has(key))return false;map.set(key,now);return true;
}
export function agentIndex(rows){const map=new Map();rows.forEach((row,i)=>{for(const n of registryAgentNumbers(row['Номер'])){const hits=map.get(n)||[];hits.push({row,index:Number.isInteger(row._sourceRow)?row._sourceRow:i+2});map.set(n,hits);}});return map;}
export function makeAgentRow(visit,number,now=new Date()){
    const {agent,doctor,drug,bonus,comments=''}=visit;
    if(!String(agent||'').trim()||!String(doctor||'').trim()||!String(drug||'').trim())throw Error('Заполните Агент, ФИО / Клиника и Препарат');
    const b=agentBonus(bonus);
    const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
    return {'Дата':date,'Препарат':drug.trim(),'Кол-во':1,'Бонус':b,'Номер':normalizeAgentQR(number).number,'Агент':agent.trim(),'ФИО':doctor.trim(),'Комментарии':comments.trim()};
}
export function appendAgentRow(rows,row,group=true){
    const numbers=agentNumbers(row['Номер']);if(!numbers.length)throw Error('Нет номера');const index=agentIndex(rows);if(numbers.some(n=>index.has(n)))return false;
    const last=rows.at(-1),same=last&&AGENT_COLUMNS.filter(k=>!['Номер','Кол-во'].includes(k)).every(k=>String(last[k])===String(row[k]));
    if(group&&same){const all=[...agentNumbers(last['Номер']),...numbers],joined=all.join(',');if(all.length>20000||joined.length>50000)throw Error('Группа слишком велика для одной ячейки Google. Отключите группировку.');last['Номер']=joined;last['Кол-во']=all.length;}
    else rows.push({...row,'Номер':numbers.join(','),'Кол-во':numbers.length});return true;
}

// 2026.3.9 — One read-only classification shared by optical, HID and manual input.
// A missing snapshot is NOT an empty registry. Local pending numbers are not cloud hits.
export function inspectAgentNumbers(value,registry,pending,{ready=false}={}){
    const numbers=agentNumbers(value,{maxTotal:1000});
    if(!numbers.length)throw Error('Введите номер упаковки');
    const found=[],duplicates=[],missing=[],unknown=[];
    for(const number of numbers){
        const hits=ready?registry.get(number):null;
        if(hits?.length)found.push({number,hits});
        else if(pending.has(number))duplicates.push(number);
        else if(ready)missing.push(number);
        else unknown.push(number);
    }
    return {numbers,found,duplicates,missing,unknown};
}
// Pure planner: checking never validates visit fields, clones a ledger or creates rows.
// Only a confirmed snapshot allows a new entry (offline cached snapshots are valid).
export function planAgentInput(value,{registry=new Map(),rows=[],ready=false,action='write',visit,group=true}={}){
    const result=inspectAgentNumbers(value,registry,agentIndex(rows),{ready});
    if(action==='check'||!ready||!result.missing.length)return {...result,rows,added:[]};
    const next=structuredClone(rows);
    // Classification already proves all missing numbers are unique and not pending.
    // Build the visit once; a 1000-number batch no longer reindexes the ledger 1000 times.
    const first=makeAgentRow(visit,result.missing[0]);
    if(group){if(!appendAgentRow(next,{...first,'Номер':result.missing.join(','),'Кол-во':result.missing.length},true))throw Error('Номер уже в ведомости');}
    else for(const number of result.missing)next.push({...first,'Номер':number});
    return {...result,rows:next,added:result.missing.slice()};
}
export function previewAgentInput(value){
    try{const numbers=agentNumbers(value,{maxTotal:1000});return {numbers,count:numbers.length,error:''};}
    catch(e){return {numbers:[],count:0,error:e.message};}
}
// Local history and currently selected cloud snapshot only. Do not copy cloud names
// into persistent history: changing source/account must remove those suggestions.
export function agentSuggestions(registry=[],pending=[],history={}){
    const result={};
    for(const field of ['ФИО','Агент','Препарат']){
        const unique=new Map();
        const local=Array.isArray(history?.[field])?history[field]:[];
        for(const value of [...local,...pending.map(r=>r?.[field]),...registry.map(r=>r?.[field])]){
            if(typeof value!=='string'&&typeof value!=='number')continue;
            const text=String(value).trim();if(!text||text.length>20000)continue;
            const key=text.normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('ru');
            if(!unique.has(key))unique.set(key,text);
        }
        result[field]=[...unique.values()].sort((a,b)=>a.localeCompare(b,'ru'));
    }
    return result;
}

export function dailyVisits(registry,drafts,agent,now=new Date()){
    const fold=v=>String(v||'').trim().toLowerCase();
    if(!fold(agent))throw Error('Укажите агента в карточке визита');
    const date=now.toLocaleDateString('ru-RU'), iso=date.split('.').reverse().join('-');
    const seen=new Set(), doctors=new Set(), rows=[];
    for(const row of [...registry,...drafts]){
        if(fold(row.Агент)!==fold(agent)||![iso,date].includes(String(row.Дата).split(/[ T]/)[0]))continue;
        const nums=registryAgentNumbers(row.Номер), fresh=nums.filter(n=>!seen.has(n));
        if(!fresh.length)continue;
        if(fresh.length!==nums.length)throw Error('Часть группы дублируется. Уточните бонус в реестре.');
        fresh.forEach(n=>seen.add(n));
        if(fold(row.ФИО))doctors.add(fold(row.ФИО));
        rows.push(row);
    }
    return {date,rows,doctors:doctors.size};
}
