import { agentDebounce } from "../domain/scanner_engine.js";
import { productKeys } from "../domain/scanner_engine.js";
import { clipboardImage } from "../engine/scanner_camera.js";
const $=id=>document.getElementById(id);
const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=String(text);return e;};
const option=(value,label)=>{const o=el('option',label);o.value=value;return o;};
export const opticalActions = {
    async acquireAgentWake(){if(!navigator.wakeLock?.request||this.agentWake||this.agentWakePending||document.hidden||this.agentMode!=='agent'||this.camera.phase!=='running')return;this.agentWakePending=true;try{const lock=await navigator.wakeLock.request('screen');if(document.hidden||this.camera.phase!=='running'||this.agentMode!=='agent'){await lock.release();return;}this.agentWake=lock;lock.addEventListener('release',()=>{if(this.agentWake===lock)this.agentWake=null;},{once:true});}catch{}finally{this.agentWakePending=false;}},

    releaseAgentWake(){const lock=this.agentWake;this.agentWake=null;if(lock)void lock.release().catch(()=>{});},

    hideSuggestions(){this.searchAbort?.abort();this.searchGeneration=(this.searchGeneration||0)+1;$('m6Suggestions').hidden=true;$('m6Suggestions').replaceChildren();$('m6SearchStatus').textContent='';},

    async suggest(query,remote){this.hideSuggestions();const token=this.searchGeneration,controller=new AbortController();this.searchAbort=controller;await this.restorePromise;if(token!==this.searchGeneration||!this.scannerActive()||$('m5ScanInput').value.trim()!==query)return;const current=this.app.records||[];const local=this.catalog.search(query,{current});this.showSuggestions(local);$('m6SearchStatus').textContent=local.length?`Найдено: ${local.length} (до 24 локальных вариантов)`:'Локально не найдено';if(remote&&$('m5Online').checked&&!/^\d+$/.test(query)){ $('m6SearchStatus').textContent+=' · поиск в веб-базах…';const hits=await this.catalog.searchOnline(query,{signal:controller.signal});if(token!==this.searchGeneration||!this.scannerActive()||$('m5ScanInput').value.trim()!==query)return;const seen=new Set(local.flatMap(h=>productKeys(h.product)));const merged=local.concat(hits.filter(h=>{const keys=productKeys(h.product);if(keys.some(k=>seen.has(k)))return false;keys.forEach(k=>seen.add(k));return true;}));this.showSuggestions(merged);$('m6SearchStatus').textContent=`Локально: ${local.length}; веб: ${merged.length-local.length}. Отсутствие результата не означает отсутствие товара.`;}},

    showSuggestions(hits){const root=$('m6Suggestions');root.replaceChildren();root.hidden=!hits.length;for(const hit of hits){const p=hit.product,b=el('button');b.type='button';b.className='m6-result';b.append(el('strong',p.NAME),el('span',[p.INN,p.FIRM,p.EAN13||p.GTIN||'Без GTIN',hit.source].filter(Boolean).join(' · ')));b.addEventListener('click',()=>{this.hideSuggestions();$('m5ScanInput').value='';const codes=productKeys(p).filter(k=>k.startsWith('g:')).map(k=>k.slice(2));this.last={scan:{kind:'Поиск по названию',gtin:codes.length===1?codes[0]:'',ean:codes.length===1&&codes[0].startsWith('0')?codes[0].slice(1):''},product:p,source:hit.source};this.renderCard();this.status('Карточка открыта. Для добавления в документ отсканируйте фактический код упаковки.');});root.append(b);}},

    scannerActive(){
        const win=$('winScanner');
        return !!win?.classList.contains('active-window')&&!win.classList.contains('minimized')&&!document.hidden&&!document.querySelector('dialog[open]')&&(!$('columnMapperOverlay')||$('columnMapperOverlay').classList.contains('hidden')||$('columnMapperOverlay').hidden)&&!!$('commandPaletteModal')?.classList.contains('hidden');
    },

    initOpticalControls(){
        this.photoGeneration=0;this.deviceGeneration=0;this.opticalPending=0;
        this.renderCameraState({phase:'idle',torch:false,torchSupported:false});
        const select=$('m8CameraSelect'),torch=$('m8Torch'),file=$('m8PhotoFile');
        select.addEventListener('change',()=>{if(this.camera.phase!=='idle')this.startCamera().catch(e=>{ $('m5CameraStatus').textContent=e.message; });});
        torch.addEventListener('click',async()=>{try{await this.camera.toggleTorch();}catch(e){$('m5CameraStatus').textContent='Фонарик: '+e.message;}});
        $('m8PhotoStart').addEventListener('click',()=>file.click());
        file.addEventListener('change',()=>{const image=file.files?.[0];file.value='';if(image&&this.scannerActive())this.scanPhoto(image);});
        // Paste capture is scoped to the foreground scanner. Text paste (including
        // the legacy GS1 handler) and clipboard use in other apps are untouched.
        document.addEventListener('paste',event=>{
            if(!this.scannerActive())return;
            const target=event.target;
            if(target?.closest?.('input,textarea,select,[contenteditable=true]')&&!$('winScanner').contains(target))return;
            const image=clipboardImage(event.clipboardData);if(!image)return;
            event.preventDefault();event.stopPropagation();this.scanPhoto(image);
        },true);
        document.addEventListener('focusin',()=>{if((this.camera.phase!=='idle'||this.photoBusy)&&!this.scannerActive())this.stopCamera();},true);
        this.refreshCameras();
        navigator.mediaDevices?.addEventListener?.('devicechange',()=>this.refreshCameras());
    },

    renderCameraState(state){
        const {phase,torch,torchSupported,torchBusy}=state;
        if(phase==='running')void this.acquireAgentWake();else this.releaseAgentWake();const mobile=$('pg38Camera');if(mobile)mobile.textContent=phase==='idle'?'📷 Камера':'⏹ Стоп';
        $('m5CameraStart').disabled=phase!=='idle';$('m5CameraStop').disabled=phase==='idle';
        $('m8Viewfinder').hidden=phase==='idle'||(this.agentMode==='agent'&&this.agentInputMode==='manual');
        const button=$('m8Torch');button.disabled=phase!=='running'||!torchSupported||!!torchBusy;
        button.setAttribute('aria-pressed',String(!!torch));button.textContent=torch?'🔦 Выключить фонарик':'🔦 Фонарик';
        button.title=torchSupported?'Управление подсветкой камеры':'Камера не сообщает о поддержке torch';
    },

    async refreshCameras(){
        const token=++this.deviceGeneration;
        try{
            const devices=await this.camera.devices();if(token!==this.deviceGeneration)return;
            const select=$('m8CameraSelect'),selected=select.value;
            const actual=this.camera.stream?.getVideoTracks?.()[0]?.getSettings?.().deviceId;
            select.replaceChildren(option('','Авто (тыловая предпочтительно)'),...devices.filter(d=>d.deviceId).map((d,i)=>option(d.deviceId,d.label||`Камера ${i+1}`)));
            select.value=devices.some(d=>d.deviceId===actual)?actual:devices.some(d=>d.deviceId===selected)?selected:'';
        }catch{/* device enumeration can be restricted before permission */}
    },

    async startCamera(){
        if(!this.scannerActive()||(this.agentMode==='agent'&&this.agentInputMode==='manual'))return;
        this.cancelPhoto();
        try{if(await this.camera.start($('m8CameraSelect').value))await this.refreshCameras();}
        catch(e){$('m5CameraStatus').textContent='Камера: '+e.message;this.status(e.message,true);}
    },

    acceptOptical(value,format){
        if(!this.scannerActive()||this.busyAction||(this.agentMode==='agent'&&this.agentInputMode==='manual'))return false;
        if(this.opticalPending>=32){$('m5CameraStatus').textContent='Очередь сканирования заполнена (32). Дождитесь поиска товара.';return false;}
        if(this.agentMode==='agent'&&this.camera.phase==='running'&&!String(value).startsWith('PGT1:')&&!agentDebounce(this.agentOpticalSeen,value))return Promise.resolve();
        this.opticalPending++;
        // Pass the exact decoder string, including 0x1D, directly to the existing parser.
        const job=this.enqueue(value,format);
        return Promise.resolve(job).finally(()=>{this.opticalPending--;});
    },

    cancelPhoto(){
        this.photoGeneration=(this.photoGeneration||0)+1;
        if(this.photoBusy){this.photoBusy=false;$('m8PhotoStart').disabled=false;$('m8PhotoStatus').textContent='Распознавание фото отменено';}
    },

    async scanPhoto(file){
        if(!this.scannerActive()||this.busyAction)return;
        this.cancelPhoto();this.camera.stop();$('m5CameraStatus').textContent='Камера выключена · режим фото';
        const gen=this.photoGeneration;const current=()=>gen===this.photoGeneration&&this.scannerActive();
        this.photoBusy=true;$('m8PhotoStart').disabled=true;
        const status=$('m8PhotoStatus');status.textContent='Чтение изображения…';
        try{
            const result=await this.camera.decodeImage(file,{isCurrent:current,onProgress:msg=>{if(current())status.textContent=msg;}});
            if(!current())return;
            if(!result){status.textContent='Код не распознан. Обрежьте до одного кода, обеспечьте резкость и свет.';return;}
            const job=this.acceptOptical(result.rawValue,result.format);
            if(job===false){status.textContent='Код найден, но не принят: дождитесь обработки и повторите фото.';return;}
            status.textContent=`Код распознан · ${result.decoder} · ${result.format}. Результат передан в каскад поиска.`;
            await job;
        }catch(e){if(current())status.textContent='Фото: '+e.message;}
        finally{if(gen===this.photoGeneration){this.photoBusy=false;$('m8PhotoStart').disabled=false;}}
    },

    stopCamera(){this.cancelPhoto();this.camera?.stop();this.releaseAgentWake();if($('m5CameraStatus'))$('m5CameraStatus').textContent='Камера выключена';},

    focus(){if(matchMedia('(pointer:fine)').matches)$('m5ScanInput')?.focus({preventScroll:true});}
};
