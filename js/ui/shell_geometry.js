import { fitWindow } from '../engine/window_engine.js';
import { actionButton, reportDialog } from './studio_workbench.js';

const storageKey='pg_shell_geometry_v1';
const modes=new Set(['hub','app','modern-os','retro-os','tty-terminal']);
const rectKeys=['left','top','width','height'];
export function readGeometry(storage=globalThis.localStorage) {
    try {
        const raw=JSON.parse(storage.getItem(storageKey));
        const splits=Object.fromEntries(Object.entries(raw?.splits??{}).filter(([k,v])=>(modes.has(k)&&v>=28&&v<=72||k.startsWith('settings:')&&modes.has(k.slice(9))&&v>=18&&v<=42)&&Number.isFinite(v)));
        const windows={};
        for(const [mode,entries] of Object.entries(raw?.windows??{})){
            if(!modes.has(mode)||!entries||typeof entries!=='object')continue;
            windows[mode]=Object.fromEntries(Object.entries(entries).filter(([id,r])=>/^win[A-Z]\w{0,30}$/.test(id)&&
                r&&rectKeys.every(k=>Number.isFinite(r[k])&&r[k]>=0&&r[k]<10000)&&r.width>0&&r.height>0));
        }
        return {locked:raw?.locked===true,splits,windows};
    } catch { return {locked:false,splits:{},windows:{}}; }
}

export class ShellGeometry {
    constructor(app) {
        this.app=app;this.state=readGeometry();this.splitters=[];
        this.control=document.createElement('label');
        this.checkbox=document.createElement('input');
        this.checkbox.type='checkbox';this.checkbox.name=storageKey;this.checkbox.checked=this.state.locked;
        this.checkbox.onchange=()=>this.setLocked(this.checkbox.checked);
        this.control.append(this.checkbox,' Зафиксировать раскладку');this.control.dataset.pgIcon='lock';
        document.getElementById('tabPersonalization')?.prepend(this.control);
        const sidebar=document.getElementById('settingsNavTabs')?.closest('aside');
        if(sidebar){
            const layout=sidebar.parentElement;
            layout.classList.add('pg90-settings-layout');
            sidebar.after(this.splitter(layout,{key:'settings',label:'Ширина списка настроек',min:18,max:42,initial:27}));
        }
        this.applyLock();
        new MutationObserver(()=>{this.syncSplits(); if(this.state.locked) this.restoreVisible();})
            .observe(document.body,{attributes:true,attributeFilter:['data-ui-shell']});
    }
    get mode(){return document.body.dataset.uiShell||'modern-os';}
    get locked(){return this.state.locked;}
    save(){try{localStorage.setItem(storageKey,JSON.stringify(this.state));}catch{/* optional preference */}}
    setLocked(value){
        if(value) for(const win of this.app.windowEngine.desktop.querySelectorAll('.os-window:not(.minimized)'))this.remember(win);
        this.app.windowEngine.cancel();
        this.state.locked=Boolean(value);this.applyLock();this.save();
    }
    applyLock(){
        this.checkbox.checked=this.locked;
        document.body.classList.toggle('pg90-geometry-locked',this.locked);
        this.syncSplits();
    }
    remember(win){
        const engine=this.app.windowEngine;
        if(!engine||engine.isCompact()||win.classList.contains('maximized'))return;
        const r=engine.read(win);if(!r.width||!r.height)return;
        (this.state.windows[this.mode]??={})[win.id]=r;this.save();
    }
    restore(win) {
        const r=this.state.windows[this.mode]?.[win.id],engine=this.app.windowEngine;
        if(!this.locked||!r||!engine||engine.isCompact()||win.classList.contains('maximized'))return false;
        delete win.dataset.pgSnap;
        engine.write(win,fitWindow(r,engine.bounds()));
        return true;
    }
    restoreVisible(){
        for (const win of this.app.windowEngine.desktop.querySelectorAll('.os-window:not(.minimized)')) this.restore(win);
    }
    splitter(root,{key='scan',label='Ширина панели сканирования',min=28,max=72,initial=43}={}) {
        const profile=()=>key==='scan'?this.mode:key+':'+this.mode;
        const grip=document.createElement('div');grip.className='pg90-splitter';grip.tabIndex=0;
        grip.setAttribute('role','separator');grip.setAttribute('aria-orientation','vertical');
        grip.setAttribute('aria-label',label);
        grip.setAttribute('aria-valuemin',String(min));grip.setAttribute('aria-valuemax',String(max));
        const apply=(value,remember=false)=>{
            const pct=Math.max(min,Math.min(max,Math.round(value)));
            if(remember){this.state.splits[profile()]=pct;this.save();}
            root.style.setProperty('--pg90-'+key+'-width',pct+'%');
            grip.setAttribute('aria-valuenow',String(pct));
            grip.setAttribute('aria-valuetext',pct+'%');
        };
        let drag=null;
        grip.addEventListener('pointerdown',event=>{
            if(this.locked||event.button!==0)return;
            drag=root.getBoundingClientRect();grip.setPointerCapture(event.pointerId);event.preventDefault();
        });
        grip.addEventListener('pointermove',event=>{
            if(drag&&!this.locked&&drag.width)apply((event.clientX-drag.left)/drag.width*100,true);
        });
        for(const event of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(event,()=>{drag=null;});
        grip.addEventListener('keydown',event=>{
            if(this.locked||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
            event.preventDefault();
            apply(event.key==='Home'?min:event.key==='End'?max:
                (this.state.splits[profile()]??initial)+(event.key==='ArrowRight'?3:-3),true);
        });
        this.splitters.push({grip,apply,profile,initial});
        this.syncSplits();
        return grip;
    }
    syncSplits() {
        for(const {grip,apply,profile,initial} of this.splitters){
            apply(this.state.splits[profile()]??initial);
            grip.tabIndex=this.locked?-1:0;grip.setAttribute('aria-disabled',String(this.locked));
        }
    }
    show(){
        const box=document.createElement('div'),engine=this.app.windowEngine;
        for(const win of engine.desktop.querySelectorAll('.os-window:not(.minimized)')){
            const r=engine.read(win);
            const row=document.createElement('p');row.textContent=(win.getAttribute('aria-label')||win.id)+' · '+r.width+' × '+r.height;
            box.append(row);
        }
        const toggle=actionButton(this.locked?'Освободить размеры окон':'Зафиксировать размеры окон',
            this.locked?'unlock':'lock',()=>{this.setLocked(!this.locked);dialog.close();});
        box.append(toggle);
        const dialog=reportDialog('Раскладка текущей оболочки',box);
    }
}
