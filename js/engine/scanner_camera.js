import { GS1BarcodeValidator as GS1 } from './pharma_math.js';
const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const R=L.map(x=>x.replace(/[01]/g,c=>c==='0'?'1':'0'));
const G=R.map(x=>[...x].reverse().join(''));
const PARITY=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
export function decodeEANBits(bits){for(const b of [bits,[...bits].reverse().join('')]){const n=b.length===95?6:b.length===67?4:0;if(!n||b.slice(0,3)!=='101'||b.slice(3+7*n,8+7*n)!=='01010'||b.slice(-3)!=='101')continue;let left='',right='',parity='';for(let i=0;i<n;i++){const a=b.slice(3+i*7,10+i*7),r=b.slice(8+7*n+i*7,15+7*n+i*7),li=L.indexOf(a),gi=G.indexOf(a),ri=R.indexOf(r);if((li<0&&(n===4||gi<0))||ri<0){left='';break;}left+=li>=0?li:gi;parity+=li>=0?'L':'G';right+=ri;}if(!left)continue;const first=n===6?PARITY.indexOf(parity):'';if(first===-1)continue;const code=first+left+right;if(GS1.validateBarcode(code)&&!GS1.isPlaceholderBarcode(code))return code;}return null;}
export function decodeScanline(luma){if(luma.length<67)return null;let min=255,max=0;for(const v of luma){min=Math.min(min,v);max=Math.max(max,v);}if(max-min<45)return null;const threshold=(min+max)/2;const runs=[];let prev=luma[0]<threshold,start=0;for(let i=1;i<=luma.length;i++){const bit=i<luma.length&&luma[i]<threshold;if(i===luma.length||bit!==prev){runs.push({bit:prev,start,end:i});prev=bit;start=i;}}
for(let i=0;i<runs.length-2;i++){if(!runs[i].bit)continue;const a=runs[i],b=runs[i+1],c=runs[i+2];const m=(c.end-a.start)/3;if(m<.8||[a,b,c].some(r=>Math.abs((r.end-r.start)/m-1)>.55))continue;for(const modules of [95,67]){const runCount=modules===95?59:43;const last=runs[i+runCount-1];if(!last?.bit)continue;const width=(last.end-a.start)/modules;if(Math.abs(width/m-1)>.35)continue;let bits='';for(let k=0;k<modules;k++)bits+=luma[Math.floor(a.start+(k+.5)*width)]<threshold?'1':'0';const result=decodeEANBits(bits);if(result)return result;}}return null;}

// ISO/IEC Code 128 symbol width table (functional barcode patterns).
const CODE128_PATTERNS = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
function match128(runs,i,count=6){if(i+count>runs.length)return null;const widths=runs.slice(i,i+count).map(r=>r.end-r.start);const total=widths.reduce((a,b)=>a+b,0);const units=count===7?13:11;if(total/units<.8)return null;let best=null,error=Infinity;const start=count===7?106:0,end=count===7?107:106;for(let n=start;n<end;n++){const pattern=CODE128_PATTERNS[n],e=widths.reduce((a,w,k)=>a+Math.abs(w/(total/units)-Number(pattern[k])),0);if(e<error){error=e;best=n;}}return error<1.6?best:null;}
export function decodeCode128Symbols(symbols){const start=symbols[0];if(![103,104,105].includes(start)||symbols.at(-1)!==106||symbols.length<4)return null;const checksum=symbols.slice(1,-2).reduce((a,v,i)=>a+v*(i+1),start)%103;if(checksum!==symbols.at(-2))return null;let set=start===103?'A':start===104?'B':'C',shift=false,out='',gs1=false;for(let i=1;i<symbols.length-2;i++){const n=symbols[i];if(n===102){if(i===1)gs1=true;else out+='\x1d';continue;}if(set==='C'){if(n<=99){out+=String(n).padStart(2,'0');continue;}if(n===100){set='B';continue;}if(n===101){set='A';continue;}return null;}if(n===99){set='C';continue;}if(n===98){if(shift)return null;shift=true;continue;}if(n===100&&set==='A'){set='B';continue;}if(n===101&&set==='B'){set='A';continue;}if(n>=96)return null;const current=shift?(set==='A'?'B':'A'):set;shift=false;out+=String.fromCharCode(current==='A'&&n>=64?n-64:n+32);}if(!out||shift)return null;return {rawValue:(gs1?']C1':'')+out,format:'code_128'};}
export function decodeCode128Scanline(luma){if(luma.length<44)return null;let min=255,max=0;for(const v of luma){min=Math.min(min,v);max=Math.max(max,v);}if(max-min<45)return null;const threshold=(min+max)/2;for(const pixels of [luma,Uint8Array.from(luma).reverse()]){const runs=[];let bit=pixels[0]<threshold,start=0;for(let i=1;i<=pixels.length;i++){const b=i<pixels.length&&pixels[i]<threshold;if(i===pixels.length||b!==bit){runs.push({bit,start,end:i});bit=b;start=i;}}for(let i=0;i<runs.length-12;i++){if(!runs[i].bit)continue;const code=match128(runs,i);if(![103,104,105].includes(code))continue;const symbols=[code];for(let j=i+6;j<runs.length&&symbols.length<250;j+=6){if(match128(runs,j,7)===106){const result=decodeCode128Symbols([...symbols,106]);if(result)return result;}const next=match128(runs,j);if(next==null||next>102)break;symbols.push(next);}}}return null;}

// Module 8 — local ZXing. The two vendor files are supplied by the deployment.
const FORMAT_NAMES = Object.freeze({DATA_MATRIX:'data_matrix', EAN_13:'ean_13', EAN_8:'ean_8', CODE_128:'code_128', QR_CODE:'qr_code'});
const NATIVE_FORMATS = [...Object.values(FORMAT_NAMES),'itf'];
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const MAX_SIDE = 2400;
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const stopStream = stream => stream?.getTracks().forEach(track=>track.stop());
export const loadLocalZXing = () => Promise.all([
    import('../vendor/zxing.standalone.js'),
    import('../vendor/zxing-library.standalone.js')
]);

// Both modules share the same local library. Hints are the library's enum values,
// not guessed numeric constants. ASSUME_GS1 enables FNC1 conversion in Code128.
export function makeZXingReader(browser, library, {photo=false}={}) {
    const Reader=browser.BrowserMultiFormatReader;
    const formats=library.BarcodeFormat ?? browser.BarcodeFormat;
    const hint=library.DecodeHintType ?? browser.DecodeHintType;
    if(typeof Reader!=='function'||!formats||!hint||hint.POSSIBLE_FORMATS==null||hint.ASSUME_GS1==null||Object.keys(FORMAT_NAMES).some(key=>formats[key]==null)) throw Error('Несовместимый локальный ZXing');
    const hints=new Map([[hint.POSSIBLE_FORMATS,Object.keys(FORMAT_NAMES).map(key=>formats[key])],[hint.ASSUME_GS1,true]]);
    if(photo&&hint.TRY_HARDER!=null) hints.set(hint.TRY_HARDER,true);
    const reader=new Reader(hints,{delayBetweenScanAttempts:180,delayBetweenScanSuccess:180});
    if(typeof reader.decodeFromCanvas!=='function'||typeof reader.decodeFromImageElement!=='function') throw Error('Локальный ZXing не поддерживает необходимые методы');
    return {reader,formats};
}
export function zxingResult(result,formats) {
    if(!result)return null;
    const rawValue=result.getText();
    const format=Object.keys(FORMAT_NAMES).find(name=>formats[name]===result.getBarcodeFormat());
    // Never trim, case-fold, strip GS, or guess missing separators here.
    return typeof rawValue==='string'&&rawValue.length&&format?{rawValue,format:FORMAT_NAMES[format]}:null;
}

// Suppress the same continuously visible code until it leaves the view or another
// code appears. Also enforce a per-code 1500 ms minimum between accepted scans.
export class ScanDebounce {
    constructor({interval=1500,emptyFrames=3,clock=()=>globalThis.performance?.now?.()??Date.now()}={}) {
        this.interval=interval;this.emptyFrames=emptyFrames;this.clock=clock;this.recent=new Map();this.visible=null;this.misses=0;
    }
    key(code){return code.rawValue.replace(/^\](?:d2|C1|Q3|E0)/i,'').replace(/^\x1d+/,'');}
    miss(){if(++this.misses>=this.emptyFrames)this.visible=null;}
    ready(code,now=this.clock()){
        const key=this.key(code);this.misses=0;
        return key!==this.visible&&(!this.recent.has(key)||now-this.recent.get(key)>=this.interval);
    }
    accept(code,now=this.clock()){
        const key=this.key(code);this.visible=key;this.misses=0;this.recent.set(key,now);
        for(const [k,t] of this.recent)if(now-t>=this.interval&&k!==key)this.recent.delete(k);
    }
    resetView(){this.visible=null;this.misses=0;}
}
export function videoConstraints(deviceId=''){
    const video={width:{ideal:1280},height:{ideal:720},frameRate:{ideal:24,max:30}};
    if(deviceId)video.deviceId={exact:deviceId};else video.facingMode={ideal:'environment'};
    return {video,audio:false};
}
export function supportsTorch(track){try {const cap=track?.getCapabilities?.()?.torch;return cap===true||(Array.isArray(cap)&&cap.includes(true));}catch{return false;}}
export function clipboardImage(data){
    for(const item of Array.from(data?.items||[]))if(item.kind==='file'&&/^image\//i.test(item.type)){const file=item.getAsFile();if(file)return file;}
    return Array.from(data?.files||[]).find(file=>/^image\//i.test(file.type))||null;
}
export function validateImage(file){
    if(!file||!file.size)throw Error('Пустое изображение');
    if(file.size>MAX_IMAGE_BYTES)throw Error('Изображение больше 20 МБ');
    if(file.type&&!/^image\/(?:jpeg|jpg|png|webp)$/i.test(file.type))throw Error('Поддерживаются JPG, PNG и WebP');
    if(!file.type&&!/\.(?:jpe?g|png|webp)$/i.test(file.name||''))throw Error('Неподдерживаемый формат изображения');
}
async function readImage(blob){
    const url=URL.createObjectURL(blob);
    try{
        const image=new Image();
        await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('Не удалось открыть изображение'));image.src=url;});
        return image;
    }finally{URL.revokeObjectURL(url);}
}
function canvasImage(canvas){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?readImage(blob).then(resolve,reject):reject(Error('Не удалось обработать изображение')),'image/png'));}
function drawFrame(canvas,source,width,height,{scale=1,contrast=false,invert=false}={}){
    const ratio=Math.min(scale,MAX_SIDE/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas 2D недоступен');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    if(contrast||invert){
        const data=ctx.getImageData(0,0,canvas.width,canvas.height),pixels=data.data;
        let lo=255,hi=0;
        for(let i=0;i<pixels.length;i+=4){const v=(77*pixels[i]+150*pixels[i+1]+29*pixels[i+2])>>8;lo=Math.min(lo,v);hi=Math.max(hi,v);}
        const range=hi-lo;
        for(let i=0;i<pixels.length;i+=4){let v=(77*pixels[i]+150*pixels[i+1]+29*pixels[i+2])>>8;if(contrast&&range>10)v=Math.round((v-lo)*255/range);if(invert)v=255-v;pixels[i]=pixels[i+1]=pixels[i+2]=v;}
        ctx.putImageData(data,0,0);
    }
    return canvas;
}
function local1D(canvas){
    const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx||w<67||h<1)return null;
    for(const fraction of [.35,.45,.5,.55,.65]){
        const pixels=ctx.getImageData(0,Math.min(h-1,Math.floor(h*fraction)),w,1).data;
        const luma=Uint8Array.from({length:w},(_,i)=>(77*pixels[i*4]+150*pixels[i*4+1]+29*pixels[i*4+2])>>8);
        const code=decodeScanline(luma);if(code)return {rawValue:code,format:code.length===8?'ean_8':'ean_13'};
        const c128=decodeCode128Scanline(luma);if(c128)return c128;
    }
    return null;
}
async function nativeDetector(Detector=globalThis.BarcodeDetector){
    try{if(!Detector)return null;const supported=await Detector.getSupportedFormats();const formats=NATIVE_FORMATS.filter(f=>supported.includes(f));return formats.length?new Detector({formats}):null;}catch{return null;}
}
export function nativeResults(results){
    const valid=(results||[]).filter(r=>typeof r.rawValue==='string'&&r.rawValue.length&&NATIVE_FORMATS.includes(r.format));
    const unique=[...new Map(valid.map(r=>[`${r.format}\0${r.rawValue}`,{rawValue:r.rawValue,format:r.format}])).values()];
    return {code:unique.length===1?unique[0]:null,multiple:unique.length>1};
}

export class ScannerCamera {
    constructor(video,onCode,onStatus,{onState=()=>{},loader=loadLocalZXing,media=globalThis.navigator?.mediaDevices,Detector=globalThis.BarcodeDetector,canvasFactory=()=>document.createElement('canvas'),gate=new ScanDebounce()}={}){
        Object.assign(this,{video,onCode,onStatus,onState,loader,media,Detector,canvasFactory,gate});
        this.generation=0;this.phase='idle';this.torch=false;this.canvas=canvasFactory();
    }
    async getZXing(photo=false){
        // Retry on a subsequent explicit action if the local import failed.
        try{this.modules??=await this.loader();return makeZXingReader(...this.modules,{photo});}catch{this.modules=null;return null;}
    }
    state(){
        const track=this.stream?.getVideoTracks?.()[0];
        this.onState({phase:this.phase,torch:this.torch,torchSupported:supportsTorch(track),deviceId:track?.getSettings?.().deviceId||'',torchBusy:!!this.torchBusy});
    }
    async devices(){if(!this.media?.enumerateDevices)return [];return (await this.media.enumerateDevices()).filter(d=>d.kind==='videoinput');}
    async start(deviceId=''){
        this.stop();const gen=this.generation;this.phase='starting';this.state();this.onStatus('Запуск камеры…');
        let stream;
        try{
            if(!this.media?.getUserMedia)throw Error('Камера требует HTTPS или localhost и разрешения браузера');
            // Request the stream before awaiting module loads so the user's gesture is not lost.
            stream=await this.media.getUserMedia(videoConstraints(deviceId));
            if(gen!==this.generation){stopStream(stream);return false;}
            this.stream=stream;this.video.srcObject=stream;this.video.hidden=false;
            const track=stream.getVideoTracks()[0];if(!track)throw Error('Видеопоток недоступен');
            track.addEventListener?.('ended',()=>{if(gen===this.generation){this.stop();this.onStatus('Камера отключена устройством или браузером');}},{once:true});
            await this.video.play();if(gen!==this.generation)return false;
            const [zx,native]=await Promise.all([this.getZXing(),nativeDetector(this.Detector)]);
            if(gen!==this.generation)return false;
            this.phase='running';this.state();
            this.onStatus(zx?'ZXing · DataMatrix / EAN-13 / EAN-8 / Code128 / QR'+(native?' · системный резерв':''):'ZXing недоступен · '+(native?'системный детектор + локальный 1D':'только локальный EAN-8/13 и Code128'));
            this.tick(gen,zx,native);return true;
        }catch(error){if(gen!==this.generation){stopStream(stream);return false;}this.stop();throw error;}
    }
    async tick(gen,zx,native){
        if(gen!==this.generation||this.phase!=='running')return;
        try{
            if(!this.video.videoWidth||!this.video.videoHeight||this.video.readyState<2)return;
            const width=this.video.videoWidth,height=this.video.videoHeight;
            drawFrame(this.canvas,this.video,width,height,{scale:Math.min(1,1280/Math.max(width,height))});
            let code=null,multiple=false,method='ZXing';
            if(zx){try{code=zxingResult(zx.reader.decodeFromCanvas(this.canvas),zx.formats);}catch{/* no readable code in this frame */}}
            if(!code&&native){method='системный детектор BarcodeDetector';try{({code,multiple}=nativeResults(await native.detect(this.canvas)));}catch{/* system decoder unavailable for this frame */}}
            if(gen!==this.generation)return;
            if(multiple){this.gate.miss();this.onStatus('В кадре несколько кодов. Оставьте одну упаковку.');return;}
            if(!code){method='локальный 1D';code=local1D(this.canvas);}
            if(!code){this.gate.miss();return;}
            if(this.gate.ready(code)){
                // The controller owns the ordered catalogue queue; do not block camera on web lookup.
                const accepted=this.onCode(code.rawValue,code.format);
                if(accepted!==false){this.gate.accept(code);this.onStatus(`Камера: ${method} · ${code.format} · код передан в поиск`);Promise.resolve(accepted).catch(()=>{});}
            }
        }catch(error){if(gen===this.generation)this.onStatus('Камера: '+(error?.message||'ошибка распознавания'));}
        finally{if(gen===this.generation&&this.phase==='running')this.timer=setTimeout(()=>this.tick(gen,zx,native),180);}
    }
    async toggleTorch(){
        const track=this.stream?.getVideoTracks()[0];const gen=this.generation;
        if(this.torchBusy||this.phase!=='running'||!supportsTorch(track))return false;
        this.torchBusy=true;this.state();
        try{const next=!this.torch;await track.applyConstraints({advanced:[{torch:next}]});if(gen!==this.generation)return false;this.torch=track.getSettings?.().torch??next;return this.torch;}
        finally{if(gen===this.generation){this.torchBusy=false;this.state();}}
    }
    stop(){
        this.generation++;clearTimeout(this.timer);this.timer=null;
        stopStream(this.stream);this.stream=null;this.video.pause?.();this.video.srcObject=null;this.video.hidden=true;
        this.phase='idle';this.torch=false;this.torchBusy=false;this.gate.resetView();this.state();
    }
    async decodeImage(file,{isCurrent=()=>true,onProgress=()=>{}}={}){
        validateImage(file);const image=await readImage(file);
        const w=image.naturalWidth,h=image.naturalHeight;
        if(!w||!h||w*h>MAX_IMAGE_PIXELS)throw Error('Изображение слишком большое (максимум 40 Мп)');
        const [zx,native]=await Promise.all([this.getZXing(true),nativeDetector(this.Detector)]);
        const canvas=this.canvasFactory();
        const baseScale=Math.min(1,MAX_SIDE/Math.max(w,h));
        const zoom=Math.min(2,MAX_SIDE/Math.max(w,h));
        const variants=[{scale:baseScale},{scale:zoom,contrast:true},{scale:baseScale,contrast:true,invert:true}];
        for(let i=0;i<variants.length;i++){
            if(!isCurrent())return null;
            onProgress(`Фото: попытка ${i+1}/${variants.length}${zx?' · ZXing':''}`);
            await pause(0);if(!isCurrent())return null;
            drawFrame(canvas,image,w,h,variants[i]);
            if(zx){
                try{
                    const input=i===0&&baseScale===1?image:await canvasImage(canvas);
                    if(!isCurrent())return null;
                    const result=zxingResult(await zx.reader.decodeFromImageElement(input),zx.formats);
                    if(!isCurrent())return null;
                    if(result)return {...result,decoder:'ZXing'};
                }catch{/* try next method / image variant */}
            }
            if(native){
                let result;try{result=nativeResults(await native.detect(canvas));}catch{}
                if(!isCurrent())return null;
                if(result?.multiple)throw Error('На фото несколько кодов. Обрежьте изображение до одного кода.');
                if(result?.code)return {...result.code,decoder:'BarcodeDetector'};
            }
            const code=local1D(canvas);if(code)return {...code,decoder:'локальный 1D'};
        }
        return null;
    }
}
