import {desktopLayout} from '../engine/window_engine.js';
const $=id=>document.getElementById(id);
const clamp=(v,min,max)=>Math.max(min,Math.min(v,Math.max(min,max)));
export function tooltipPosition(anchor,size,viewport,preferred='auto',gap=10){
    const m=8,W=viewport.width,H=viewport.height,w=Math.min(size.width,Math.max(0,W-2*m)),h=Math.min(size.height,Math.max(0,H-2*m));
    const candidates={top:{left:(anchor.left+anchor.right-w)/2,top:anchor.top-h-gap},bottom:{left:(anchor.left+anchor.right-w)/2,top:anchor.bottom+gap},left:{left:anchor.left-w-gap,top:(anchor.top+anchor.bottom-h)/2},right:{left:anchor.right+gap,top:(anchor.top+anchor.bottom-h)/2}};
    const order=[preferred,...(anchor.top>H/2?['top','bottom']:['bottom','top']),'right','left'].filter((v,i,a)=>candidates[v]&&a.indexOf(v)===i);
    const fits=p=>p==='top'?candidates[p].top>=m:p==='bottom'?candidates[p].top+h<=H-m:p==='left'?candidates[p].left>=m:candidates[p].left+w<=W-m;
    const pos=order.find(fits)||order[0],r=candidates[pos];
    return {pos,left:clamp(r.left,m,W-w-m),top:clamp(r.top,m,H-h-m)};
}
export class SmartTooltip2 {
    constructor(root=$('osGlobalTooltip')){this.root=root;this.target=null;this.timer=null;this.nativeTitle=null;this.previousDescription=null;}
    find(node){return node?.closest?.('[data-tooltip-title], .desktop-icon, #taskbar button, #taskbar select, #desktopQuickWidget button, [title]');}
    init(){if(!this.root||this.initialized)return;this.initialized=true;document.body.append(this.root);this.hide();
        document.addEventListener('pointerover',e=>{if(e.pointerType==='touch'||document.body.classList.contains('pg-window-interacting'))return;const t=this.find(e.target);if(t&&t!==this.target)this.schedule(t);});
        document.addEventListener('pointerout',e=>{if(this.target?.contains(e.target)&&!(e.relatedTarget instanceof Node&&this.target.contains(e.relatedTarget)))this.hide();});
        document.addEventListener('focusin',e=>{const t=this.find(e.target);if(t&&e.target.matches(':focus-visible'))this.schedule(t);});
        document.addEventListener('focusout',e=>{if(this.target?.contains(e.target)&&!(e.relatedTarget instanceof Node&&this.target.contains(e.relatedTarget)))this.hide();});
        for(const event of ['pointerdown','scroll','wheel'])document.addEventListener(event,()=>this.hide(),{capture:true,passive:true});
        for(const event of ['blur','resize'])window.addEventListener(event,()=>this.hide());
        document.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='Enter'||e.key===' ')this.hide();});
        document.addEventListener('visibilitychange',()=>{if(document.hidden)this.hide();});
    }
    schedule(t){this.hide();const title=t.getAttribute('data-tooltip-title')||t.getAttribute('title')||t.getAttribute('aria-label');if(!title)return;
        this.target=t;this.nativeTitle=t.getAttribute('title');if(this.nativeTitle!==null)t.removeAttribute('title');
        this.timer=setTimeout(()=>{this.timer=null;if(t.isConnected&&this.target===t&&t.getClientRects().length&&!document.querySelector('dialog[open]'))this.show(t,title);else this.hide();},280);
    }
    show(t,title){const values={title,badge:t.dataset.tooltipBadge,desc:t.dataset.tooltipDesc,shortcut:t.dataset.tooltipShortcut,hint:t.dataset.tooltipHint};
        for(const [k,v] of Object.entries(values)){const n=this.root.querySelector('.os-tt-'+k);if(n){n.textContent=String(v||'').slice(0,320);n.classList.toggle('hidden',!v);n.hidden=!v;}}
        this.root.setAttribute('aria-hidden','false');this.root.classList.add('os-tooltip-visible');
        const r=tooltipPosition(t.getBoundingClientRect(),this.root.getBoundingClientRect(),{width:document.documentElement.clientWidth,height:document.documentElement.clientHeight},t.dataset.tooltipPos);
        this.root.dataset.pos=r.pos;this.root.style.left=`${r.left}px`;this.root.style.top=`${r.top}px`;
        this.previousDescription=t.getAttribute('aria-describedby');t.setAttribute('aria-describedby',[this.previousDescription,this.root.id].filter(Boolean).join(' '));
    }
    hide(){clearTimeout(this.timer);this.timer=null;if(this.target){if(this.nativeTitle!==null&&!this.target.hasAttribute('title'))this.target.setAttribute('title',this.nativeTitle);
        if(this.target.getAttribute('aria-describedby')?.split(/\s+/).includes(this.root?.id)){if(this.previousDescription)this.target.setAttribute('aria-describedby',this.previousDescription);else this.target.removeAttribute('aria-describedby');}}
        this.target=null;this.nativeTitle=null;this.previousDescription=null;if(this.root){this.root.setAttribute('aria-hidden','true');this.root.classList.remove('os-tooltip-visible');}}
}
export const DOCK_APPS=Object.freeze([
    ['winScanner','Сканкод','📷'],['winEditor','Накладная','▤'],['winFiles','Проводник VFS','📁'],['winReconcile','Сверка','⚖'],['winDb','Базы и Формы','▥'],['winSettings','Настройки','⚙'],['winWizard','Мастер 2.0','✦'],['winSchema','Конструктор','▦'],['winInspector','Инспектор ФЛК','✓'],['winKb','База знаний','▧'],['winGuide','Гид EDI','?']
]);
export function dockState(visible,active,minimized,apps=DOCK_APPS){return apps.map(([id,title,icon])=>({id,title,icon,state:visible.includes(id)?(id===active?'active':'open'):minimized.includes(id)?'minimized':'closed'}));}
export class Dock2 {
    constructor(app){this.app=app;this.pinned=$('pgDockPinned');this.running=$('taskbarAppsContainer');this.byWorkspace=new Map();this.signature='';}
    minimized(){const ws=this.app.webos5?.current||1;if(!this.byWorkspace.has(ws))this.byWorkspace.set(ws,new Set());return this.byWorkspace.get(ws);}
    opened(id){this.minimized().delete(id);}
    closed(id,minimized){if(minimized)this.minimized().add(id);else this.minimized().delete(id);}
    init(){if(!this.pinned||this.initialized)return;this.initialized=true;for(const [id,title,icon] of DOCK_APPS.slice(0,6))this.pinned.append(this.button({id,title,icon,state:'closed'},false));
        $('pgDockHome')?.addEventListener('click',()=>{if(this.app.kernel.getState().zen_focus)return;[...document.querySelectorAll('.os-window:not(.minimized)')].forEach(w=>this.app.minimizeApp(w.id));});
        $('pgDockExitZen')?.addEventListener('click',()=>this.app.kernel.setDriver('zen_focus',false));
        this.render();
    }
    button(a,task){const b=document.createElement('button');b.type='button';b.className=task?'dock-app-btn pg-dock-task':'dock-app-btn pg-dock-icon';b.dataset.app=a.id;
        const icon=document.createElement('span');icon.className='pg-dock-glyph';icon.textContent=a.icon;b.append(icon);
        if(task){const t=document.createElement('span');t.className='pg-dock-task-label';t.textContent=a.title;b.append(t);}
        b.addEventListener('click',()=>this.app.toggleApp(a.id));this.updateButton(b,a);return b;}
    updateButton(b,a){b.dataset.state=a.state;b.dataset.tooltipTitle=a.title;b.dataset.tooltipHint=({active:'В фокусе',open:'Открыто',minimized:'Свёрнуто',closed:'Открыть'})[a.state];b.dataset.tooltipPos='auto';b.setAttribute('aria-label',`${a.title} — ${b.dataset.tooltipHint}`);b.setAttribute('aria-pressed',String(a.state==='active'));}
    render(){if(!this.running||!this.pinned)return;const wins=[...document.querySelectorAll('.os-window:not(.minimized)')],ids=wins.map(w=>w.id),active=wins.find(w=>w.classList.contains('active-window'))?.id;
        const state=dockState(ids,active,[...this.minimized()]);const sig=JSON.stringify(state);if(sig===this.signature)return;this.signature=sig;
        for(const a of state.slice(0,6)){const b=[...this.pinned.children].find(n=>n.dataset.app===a.id);if(b)this.updateButton(b,a);}
        const activeButton=this.running.contains(document.activeElement)?document.activeElement?.dataset.app:null;
        // Reuse task buttons to preserve scroll and keyboard focus.
        const existing=new Map([...this.running.children].map(b=>[b.dataset.app,b]));const wanted=new Set();for(const a of state.filter(a=>a.state!=='closed')){let b=existing.get(a.id);if(!b)b=this.button(a,true);else this.updateButton(b,a);wanted.add(a.id);this.running.append(b);}for(const [id,b] of existing)if(!wanted.has(id))b.remove();
        this.running.hidden=!wanted.size;if(activeButton&&wanted.has(activeButton)&&document.activeElement!==existing.get(activeButton))existing.get(activeButton)?.focus({preventScroll:true});
    }
}
/** Fixed outer viewport reserves the real chrome. Inner desktop is CSS-zoomed, never body. */
export class DesktopUX {
    constructor(app,engine){this.app=app;this.engine=engine;this.viewport=$('pgDesktopViewport');this.desktop=$('desktopArea');this.dock=new Dock2(app);this.frame=null;this.last='';}
    init(){if(!this.viewport||this.initialized)return;this.initialized=true;document.body.classList.add('pg-ux32');this.dock.init();
        const refresh=()=>this.schedule();window.addEventListener('resize',refresh);window.visualViewport?.addEventListener('resize',refresh);
        if(globalThis.ResizeObserver){this.observer=new ResizeObserver(refresh);this.observer.observe(this.viewport);}
        this.app.kernel.subscribe(()=>{this.dock.render();this.schedule();});
        this.sync();
    }
    schedule(){if(this.frame!==null)return;this.frame=requestAnimationFrame(()=>{this.frame=null;this.sync();});}
    sync(){if(!this.viewport)return;const W=this.viewport.clientWidth,H=this.viewport.clientHeight;if(!W||!H)return;
        const pref=this.app.crossPlatform?.zoomFactor||parseFloat(this.desktop.style.zoom)||1;const raw=this.app.crossPlatform?.zoomFactor||(pref>2?pref/100:pref);
        const {zoom,mode,tier}=desktopLayout(W,raw,window.innerWidth);const r=this.viewport.getBoundingClientRect();const key=[W,H,zoom,mode,tier,r.left,r.top,document.body.dataset.uiShell,document.body.classList.contains('pg41-focus')].join(':');
        if(key===this.last)return;this.last=key;document.body.dataset.pgLayout=mode;document.body.dataset.pgScreen=tier;$('pg40Split').hidden=tier!=='mission';document.body.classList.toggle('pg40-mobile',tier==='mobile');if(tier!=='laptop'){document.body.classList.remove('pg40-widgets-open');$('pg40Widgets').setAttribute('aria-expanded','false');}this.updateMobileFocus(document.querySelector('.os-window.active-window:not(.minimized)')?.id||document.querySelector('.os-window:not(.minimized)')?.id||'');document.documentElement.style.setProperty('--desktop-zoom',String(zoom));
        this.desktop.style.setProperty('--pg-work-w',`${W/zoom}px`);this.desktop.style.setProperty('--pg-work-h',`${H/zoom}px`);
        this.engine.reflow();this.app.studio?.governor41?.sync();this.app.hideTooltip?.();this.positionStartMenu();
        clearTimeout(this.redrawTimer);this.redrawTimer=setTimeout(()=>{for(const [id,grid] of [['winEditor',this.app.mainGrid?.tabulator],['winDb',this.app.erpGrid],['winDb',this.app.accessLite?.grid],['winReconcile',this.app.reconcilerGrid]])if(!$(id)?.matches('.minimized,.pg40-mobile-inactive'))try{grid?.redraw();}catch{}},160);
    }
    updateMobileFocus(id){const mobile=window.innerWidth<768||['hub','app','tty-terminal'].includes(document.body.dataset.uiShell);const active=id&&$(id);if(mobile&&active&&!active.classList.contains('minimized')&&!active.classList.contains('active-window'))active.classList.add('active-window');for(const w of document.querySelectorAll('.os-window')){w.classList.toggle('pg40-mobile-inactive',Boolean(mobile&&w.id!==id));}document.body.classList.toggle('pg40-has-window',Boolean(id));for(const b of document.querySelectorAll('#pg40MobileNav [data-pg40-open]'))b.setAttribute('aria-current',b.dataset.pg40Open===id?'page':'false');}
    moveStartMenu(left,top){const m=$('startMenu');if(!m||m.style.display!=='flex')return;const b=this.viewport.getBoundingClientRect(),r=m.getBoundingClientRect();m.style.left=clamp(left,b.left,b.right-r.width)+'px';m.style.top=clamp(top,b.top,b.bottom-r.height)+'px';m.style.bottom='auto';}
    positionStartMenu(reset=false){const m=$('startMenu');if(!m||m.style.display!=='flex')return;const b=this.viewport.getBoundingClientRect(),full=m.classList.contains('start-menu-fullscreen'),mobile=window.innerWidth<768;
        const scale=full||mobile?1:this.app.crossPlatform?.startMenuScaleSync?clamp(this.app.crossPlatform.zoomFactor||1,.75,1.25):1;
        const gap=full||mobile?0:8,w=Math.max(0,Math.min(full||mobile?b.width:740*scale,b.width-2*gap)),h=Math.max(0,Math.min(full?b.height:580*scale,b.height-2*gap));
        m.style.setProperty('--pg-menu-scale',String(scale));m.style.setProperty('--pg-menu-w',w/scale+'px');m.style.setProperty('--pg-menu-h',h/scale+'px');
        const topAnchor=full||mobile||document.body.classList.contains('taskbar-pos-top');const left=reset||full||mobile?b.left+gap:parseFloat(m.style.left)||b.left+gap;const top=reset||full||mobile?(topAnchor?b.top+gap:b.bottom-gap-h):parseFloat(m.style.top)||b.top+gap;
        m.style.setProperty('--pg-menu-top',`${top}px`);this.moveStartMenu(left,top);
    }
}
