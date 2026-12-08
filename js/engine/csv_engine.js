/** Shared CSV parser; preserve UTF-8 and support legacy Windows code pages. */
export function decodeTextWithReport(buffer,encoding='auto') {
    const bytes=new Uint8Array(buffer);const dec=e=>new TextDecoder(e).decode(bytes);
    if(encoding!=='auto'){const e=encoding==='cp866'?'ibm866':encoding==='cp1251'?'windows-1251':encoding;return {text:dec(e),encoding:e,uncertain:false};}
    if(bytes[0]===0xff&&bytes[1]===0xfe)return {text:dec('utf-16le'),encoding:'utf-16le',uncertain:false};
    if(bytes[0]===0xfe&&bytes[1]===0xff)return {text:dec('utf-16be'),encoding:'utf-16be',uncertain:false};
    try{return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),encoding:'utf-8',uncertain:false};}catch{}
    const candidates=['windows-1251','ibm866'].map(e=>{const sample=new TextDecoder(e).decode(bytes.subarray(0,8192));const score=(sample.match(/(?:наименован|штрих|товар|количество|цена|серия|срок|производител|накладн|артикул|препарат)/gi)||[]).length*12+(sample.match(/[А-Яа-яЁё]/g)||[]).length*.2-(sample.match(/[\u2500-\u259f\ufffd]/g)||[]).length*4;return {encoding:e,score};}).sort((a,b)=>b.score-a.score);return {text:dec(candidates[0].encoding),encoding:candidates[0].encoding,uncertain:Math.abs(candidates[0].score-candidates[1].score)<5};
}
export function decodeCsv(buffer,encoding='auto'){return decodeTextWithReport(buffer,encoding).text;}
export function parseCSV(text, delimiter) {
    text=String(text).replace(/^\uFEFF/,'');
    if(!delimiter){const counts={';':[],',':[],'\t':[]},current={';':0,',':0,'\t':0};let q=false,lines=0;const finish=()=>{for(const k of Object.keys(counts)){counts[k].push(current[k]);current[k]=0;}lines++;};for(let i=0;i<text.length&&lines<12;i++){const c=text[i];if(c==='"'){if(q&&text[i+1]==='"'){i++;continue;}q=!q;}else if(!q&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;finish();}else if(!q&&Object.hasOwn(current,c))current[c]++;}finish();const score=k=>{const freq=new Map();for(const n of counts[k])if(n>0)freq.set(n,(freq.get(n)||0)+1);return Math.max(0,...[...freq].map(([n,f])=>n*f));};delimiter=Object.keys(counts).sort((a,b)=>score(b)-score(a))[0];}
    const rows=[];let row=[],cell='',quoted=false;
    for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"'&&(quoted||cell===''))quoted=!quoted;else if(!quoted&&c===delimiter){row.push(cell);cell='';}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}else cell+=c;}
    if(quoted)throw Error('CSV: незакрытая кавычка');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
