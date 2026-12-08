import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APP_CONFIG} from '../js/engine/app_config.js';
import {ScannerCamera,ScanDebounce,makeZXingReader,zxingResult,videoConstraints,supportsTorch,clipboardImage,validateImage,nativeResults} from '../js/engine/scanner_camera.js';
import {parseScan,addScan,invoiceRows} from '../js/domain/scanner_engine.js';
import {ScannerController} from '../js/ui/scanner_controller.js';
const gtin='04607009582023', serial='M8aBc12345678', tail='AbC[GS]9'+'x'.repeat(36), payload=`01${gtin}21${serial}\x1d91abcd\x1d92${tail}`;
const formats={DATA_MATRIX:5,EAN_13:7,EAN_8:6,CODE_128:4,QR_CODE:11};
const hints={POSSIBLE_FORMATS:2,ASSUME_GS1:8,TRY_HARDER:3};
function result(rawValue,format){return {getText:()=>rawValue,getBarcodeFormat:()=>format};}
class MockReader {
    constructor(h,o){this.hints=h;this.options=o;}
    decodeFromCanvas(){return result('\x1d'+payload,formats.DATA_MATRIX);}
    async decodeFromImageElement(){return result('\x1d'+payload,formats.DATA_MATRIX);}
}
const modules=[{BrowserMultiFormatReader:MockReader},{BarcodeFormat:formats,DecodeHintType:hints}];
const canvasFactory=()=>({width:0,height:0,getContext:()=>({fillRect(){},drawImage(){},getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4).fill(255)}),putImageData(){}})});
function mockMedia(id='A',torch=true){
    const track={stopped:0,torch:false,stop(){this.stopped++;},getCapabilities:()=>({torch}),getSettings(){return {deviceId:id,torch:this.torch};},async applyConstraints(c){this.torch=c.advanced[0].torch;},addEventListener(){}};
    return {track,stream:{getTracks:()=>[track],getVideoTracks:()=>[track]}};
}
const video=()=>({srcObject:null,hidden:true,videoWidth:0,videoHeight:0,readyState:2,async play(){},pause(){}});
const c=(rawValue,format='ean_13')=>({rawValue,format});
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('ZXing hints: exact five formats, FNC1 conversion, harder photo mode',()=>{
    const live=makeZXingReader(...modules),photo=makeZXingReader(...modules,{photo:true});
    assert.deepEqual(live.reader.hints.get(hints.POSSIBLE_FORMATS),Object.values(formats));
    assert.equal(live.reader.hints.get(hints.ASSUME_GS1),true);assert.equal(live.reader.hints.has(hints.TRY_HARDER),false);assert.equal(photo.reader.hints.get(hints.TRY_HARDER),true);
    assert.throws(()=>makeZXingReader({},{}),/ZXing/);
});
test('all ZXing formats translated; raw text and real GS untouched',()=>{
    const names=['data_matrix','ean_13','ean_8','code_128','qr_code'];
    Object.values(formats).forEach((value,i)=>assert.deepEqual(zxingResult(result('\x1d'+payload,value),formats),c('\x1d'+payload,names[i])));
    assert.equal(zxingResult(result('ABC',99),formats),null);
});
test('DataMatrix FNC1/GS survives parser and SCANCODE export, including literal [GS]',()=>{
    const raw='\x1d'+payload,scan=parseScan(raw,'data_matrix');
    assert.equal(scan.gtin,gtin);assert.equal(scan.serial,serial);assert.equal(scan.cryptoKey,'abcd');assert.equal(scan.cryptoTail,tail);assert.equal(scan.raw,payload);
    const rows=[];assert(addScan(rows,scan,{NAME:'fixture'},'test'));assert(!addScan(rows,scan,{NAME:'fixture'},'test'));
    assert.equal(invoiceRows(rows)[0].SCANCODE,payload);assert.equal(invoiceRows(rows)[0].SGTIN,gtin+serial);
});
test('optical GS1 does not guess missing separators in cryptotail',()=>{
    assert.throws(()=>parseScan(payload.replaceAll('\x1d',''),'data_matrix'));
    assert.throws(()=>parseScan(`\x1d01${gtin}21${serial}\x1d91abcd`,'data_matrix'));
    const manual=payload.replace('[GS]','AAAA').replaceAll('\x1d','[GS]');assert.equal(parseScan(manual).serial,serial);
});
test('GS1-128, GS1 QR, EAN and generic QR/DataMatrix reach existing keys without navigation',()=>{
    assert.equal(parseScan(']C1'+payload,'code_128').kind,'GS1-128');assert.equal(parseScan(']Q3'+payload,'qr_code').kind,'GS1 QR');
    assert.equal(parseScan('4607009582023','qr_code').gtin,gtin);assert.equal(parseScan('96385074','ean_8').kind,'EAN-8');
    assert.equal(parseScan('https://example.test/a','qr_code').key,'c:https://example.test/a');assert.equal(parseScan('MixedCase','data_matrix').kind,'DataMatrix');assert.throws(()=>parseScan('a\nb','qr_code'));
});
test('debounce suppresses held code, allows immediately different package and same after 1500 ms',()=>{
    const gate=new ScanDebounce(),a=c('A'),b=c('B');assert(gate.ready(a,0));gate.accept(a,0);
    assert(!gate.ready(a,3000));assert(gate.ready(b,100));gate.accept(b,100);assert(!gate.ready(a,1499));assert(gate.ready(a,1500));gate.accept(a,1500);
    gate.miss();gate.miss();assert(!gate.ready(a,4000));gate.miss();gate.miss();gate.miss();assert(gate.ready(a,4000));
});
test('debounce normalizes AIM/leading GS only and respects serial case',()=>{
    const gate=new ScanDebounce();gate.accept(c(']d2'+payload,'data_matrix'),0);assert(!gate.ready(c('\x1d'+payload,'data_matrix'),10));assert(gate.ready(c(payload.replace(serial,serial.toLowerCase()),'data_matrix'),10));
    gate.resetView();assert(!gate.ready(c(payload,'data_matrix'),1499));assert(gate.ready(c(payload,'data_matrix'),1500));
});
test('camera constraints and feature detection',()=>{
    assert.equal(videoConstraints().video.facingMode.ideal,'environment');assert.equal(videoConstraints('usb1').video.deviceId.exact,'usb1');assert.equal(videoConstraints('usb1').audio,false);assert(supportsTorch({getCapabilities:()=>({torch:[false,true]})}));assert(!supportsTorch({getCapabilities:()=>({torch:false})}));assert(!supportsTorch({getCapabilities(){throw Error();}}));
});
test('camera uses local reader first, switches device, releases tracks and torch',async()=>{
    const a=mockMedia('A'),b=mockMedia('B'),requests=[],status=[],states=[];
    const media={getUserMedia:async opts=>{requests.push(opts);return opts.video.deviceId?.exact==='B'?b.stream:a.stream;},enumerateDevices:async()=>[{kind:'audioinput'},{kind:'videoinput',deviceId:'A'}]};
    const v=video(),cam=new ScannerCamera(v,()=>{},m=>status.push(m),{loader:async()=>modules,media,Detector:null,canvasFactory,onState:s=>states.push(s)});
    try{assert.deepEqual(await cam.devices(),[{kind:'videoinput',deviceId:'A'}]);assert(await cam.start());assert.match(status.at(-1),/ZXing/);assert(await cam.toggleTorch());assert.equal(a.track.torch,true);assert(await cam.start('B'));assert.equal(a.track.stopped,1);assert.equal(requests[1].video.deviceId.exact,'B');assert.equal(states.at(-1).torch,false);assert.equal(v.srcObject,b.stream);}finally{cam.stop();}
    assert.equal(b.track.stopped,1);assert.equal(v.srcObject,null);assert(v.hidden);assert.equal(states.at(-1).phase,'idle');
});
test('late getUserMedia result is stopped and cannot replace newer camera',async()=>{
    const old=mockMedia('old'),next=mockMedia('next');let resolveOld;
    const media={getUserMedia:o=>o.video.deviceId?.exact==='next'?Promise.resolve(next.stream):new Promise(resolve=>{resolveOld=resolve;})};
    const v=video(),cam=new ScannerCamera(v,()=>{},()=>{},{media,loader:async()=>modules,Detector:null,canvasFactory});
    try{const first=cam.start();assert(await cam.start('next'));resolveOld(old.stream);assert.equal(await first,false);assert.equal(old.track.stopped,1);assert.equal(v.srcObject,next.stream);assert.equal(next.track.stopped,0);}finally{cam.stop();}
});
test('permission/stream stopped during asynchronous ZXing load, no stale result',async()=>{
    const a=mockMedia();let resolveModules;const cam=new ScannerCamera(video(),()=>{throw Error('must not dispatch');},()=>{},{media:{getUserMedia:async()=>a.stream},loader:()=>new Promise(r=>resolveModules=r),Detector:null,canvasFactory});
    const start=cam.start();for(let i=0;i<5&&!resolveModules;i++)await Promise.resolve();assert(resolveModules);cam.stop();resolveModules(modules);assert.equal(await start,false);assert.equal(a.track.stopped,1);
});
test('camera continuous callback is nonblocking, same raw not repeated',async()=>{
    const a=mockMedia(),v=video(),seen=[];v.videoWidth=1280;v.videoHeight=720;
    const cam=new ScannerCamera(v,(value,format)=>{seen.push({value,format});return new Promise(()=>{});},()=>{},{media:{getUserMedia:async()=>a.stream},loader:async()=>modules,Detector:null,canvasFactory});
    try{assert(await cam.start());assert.deepEqual(seen,[{value:'\x1d'+payload,format:'data_matrix'}]);const zx=makeZXingReader(...modules);await cam.tick(cam.generation,zx,null);assert.equal(seen.length,1);zx.reader.decodeFromCanvas=()=>result('96385074',formats.EAN_8);await cam.tick(cam.generation,zx,null);assert.equal(seen.length,2);}finally{cam.stop();}
});
test('missing ZXing falls back to native; multiple distinct native codes rejected',async()=>{
    const a=mockMedia(),v=video(),seen=[],status=[];v.videoWidth=640;v.videoHeight=480;
    class Native{static async getSupportedFormats(){return ['ean_8','data_matrix'];}async detect(){return [c('96385074','ean_8')];}}
    const cam=new ScannerCamera(v,(x,f)=>seen.push(c(x,f)),m=>status.push(m),{media:{getUserMedia:async()=>a.stream},loader:async()=>{throw Error('not installed');},Detector:Native,canvasFactory});
    try{assert(await cam.start());await Promise.resolve();assert.match(status.at(-1),/системный детектор/);assert.deepEqual(seen,[c('96385074','ean_8')]);assert.equal(nativeResults([c('A'),c('A')]).multiple,false);assert.equal(nativeResults([c('A'),c('B')]).multiple,true);}finally{cam.stop();}
});
test('clipboard image only, file MIME and size limits',()=>{
    const image=new File(['png'],'test.png',{type:'image/png'});assert.equal(clipboardImage({items:[{kind:'string',type:'text/plain'},{kind:'file',type:'image/png',getAsFile:()=>image}]}),image);assert.equal(clipboardImage({files:[image]}),image);assert.equal(clipboardImage({items:[{kind:'string',type:'text/plain'}]}),null);validateImage(image);validateImage({size:1,type:'',name:'test.webp'});assert.throws(()=>validateImage({size:1,type:'image/svg+xml'}));assert.throws(()=>validateImage({size:21*1024*1024,type:'image/png'}));assert.throws(()=>validateImage({size:0,type:'image/png'}));
});
test('optical queue preserves exact payload, refuses inactive/busy/overloaded work',async()=>{
    const seen=[],ctrl={scannerActive:()=>true,busyAction:false,opticalPending:0,enqueue:(...args)=>{seen.push(args);return Promise.resolve();}};
    const f=ScannerController.prototype.acceptOptical;await f.call(ctrl,'\x1d'+payload,'data_matrix');assert.deepEqual(seen,[['\x1d'+payload,'data_matrix']]);assert.equal(ctrl.opticalPending,0);ctrl.busyAction=true;assert.equal(f.call(ctrl,'A','qr_code'),false);ctrl.busyAction=false;ctrl.scannerActive=()=>false;assert.equal(f.call(ctrl,'A','qr_code'),false);ctrl.scannerActive=()=>true;ctrl.opticalPending=32;const saved=globalThis.document;try{globalThis.document={getElementById:()=>({textContent:''})};assert.equal(f.call(ctrl,'B','qr_code'),false);assert.equal(seen.length,1);}finally{if(saved===undefined)delete globalThis.document;else globalThis.document=saved;}
});
test('PWA version, local imports, old and new DOM IDs, original cache assets preserved',()=>{
    assert.equal(APP_CONFIG.VERSION,'2026.3.3');const sw=read('sw.js'),html=read('index.html'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(new Set(ids).size,ids.length);for(const id of ['m5Video','m5CameraStart','m5CameraStop','m5ScanInput','winScanner','m8CameraSelect','m8Torch','m8PhotoStart','m8PhotoFile','m8Viewfinder','m8PhotoStatus','m7PrintDialog','m6Suggestions'])assert(ids.includes(id),id);
    for(const path of ['pharmagate-pwa-v2026.3.3','./js/vendor/zxing.standalone.js','./js/vendor/zxing-library.standalone.js','./js/vendor/mdb-reader.standalone.js','./js/vendor/buffer.standalone.js','./js/services/print_forms_service.js'])assert(sw.includes(path),path);
    const camera=read('js/engine/scanner_camera.js');assert.match(camera,/import\('\.\.\/vendor\/zxing\.standalone\.js'\)/);assert.match(camera,/decodeFromImageElement\(input\)/);assert(!/<(?:script|link)\b[^>]*(?:src|href)="https?:/i.test(html));
});
