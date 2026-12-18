/** Window geometry is expressed in unzoomed desktop CSS pixels. No business state. */
const clamp=(v,min,max)=>Math.min(Math.max(v,min),Math.max(min,max));
const finite=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
export const WINDOW_MIN={width:340,height:220};
export function fitWindow(rect,bounds,min=WINDOW_MIN){
    const W=Math.max(0,finite(bounds.width)),H=Math.max(0,finite(bounds.height));
    const width=clamp(finite(rect.width,W),Math.min(min.width,W),W);
    const height=clamp(finite(rect.height,H),Math.min(min.height,H),H);
    return {left:clamp(finite(rect.left),0,W-width),top:clamp(finite(rect.top),0,H-height),width,height};
}
export function resizeWindow(rect,dir,dx,dy,bounds,min=WINDOW_MIN){
    const r=fitWindow(rect,bounds,min),W=bounds.width,H=bounds.height;
    const mw=Math.min(min.width,W),mh=Math.min(min.height,H);
    let l=r.left,t=r.top,right=l+r.width,bottom=t+r.height;
    if(dir.includes('l'))l=clamp(l+dx,0,right-mw);
    if(dir.includes('r'))right=clamp(right+dx,l+mw,W);
    if(dir.includes('t'))t=clamp(t+dy,0,bottom-mh);
    if(dir.includes('b'))bottom=clamp(bottom+dy,t+mh,H);
    return {left:l,top:t,width:right-l,height:bottom-t};
}
export function snapZone(x,y,rect,threshold=18,outer={left:0,top:0,right:rect.right+threshold,bottom:rect.bottom+threshold}){
    if(x<outer.left||x>outer.right||y<outer.top||y>Math.min(outer.bottom,rect.bottom+threshold))return null;
    if(y<=rect.top+threshold)return 'max';
    if(x<=rect.left+threshold)return 'left';
    if(x>=rect.right-threshold)return 'right';
    return null;
}
export function snapRect(zone,bounds){
    const {width,height}=bounds,half=width/2;
    if(zone==='left')return {left:0,top:0,width:half,height};
    if(zone==='right')return {left:half,top:0,width:width-half,height};
    if(zone==='max')return {left:0,top:0,width,height};
    return null;
}
export function strategyRects(strategy,bounds,count){
    const W=bounds.width,H=bounds.height;
    if(strategy==='focus')return Array.from({length:count},(_,i)=>i===count-1?snapRect('max',bounds):null);
    if(strategy==='split_lr')return Array.from({length:count},(_,i)=>count===1?snapRect('max',bounds):i<2?snapRect(i?'right':'left',bounds):null);
    if(strategy==='grid_2x2'&&W>=680&&H>=440)return Array.from({length:count},(_,i)=>i<4?{left:i%2*W/2,top:Math.floor(i/2)*H/2,width:W/2,height:H/2}:null);
    return Array.from({length:count},(_,i)=>fitWindow({left:24+28*(i%6),top:20+28*(i%6),width:Math.min(1100,W-48),height:Math.min(640,H-40)},bounds));
}
export function screenTier(width){return width<768?'mobile':width<1920?'laptop':'mission';}
export function desktopLayout(width,zoom=1,viewportWidth=width){
    const tier=screenTier(viewportWidth),z=tier==='mobile'?1:clamp(finite(zoom,1),.75,1.75);
    // Avoid a narrow logical viewport caused by oversized saved DPI on laptops.
    const safeZoom=tier==='laptop'?Math.min(z,Math.max(1,width/720)):tier==='mission'?Math.min(z,Math.max(1,width/1500)):z;
    return {zoom:safeZoom,mode:tier==='mobile'?'compact':tier==='laptop'?'medium':'wide',tier};
}
export function workWindowRect(bounds,ratio=.90){return fitWindow({left:bounds.width*(1-ratio)/2,top:bounds.height*(1-ratio)/2,width:bounds.width*ratio,height:bounds.height*ratio},bounds);}
export function pairedRects(bounds){const gap=Math.min(16,bounds.width*.02),w=(bounds.width-gap)/2;return [{left:0,top:0,width:w,height:bounds.height},{left:w+gap,top:0,width:w,height:bounds.height}];}
/** Coalesce pointer events, but synchronously commit the final pointerup coordinates. */
export class FrameCoalescer {
    constructor(render,raf=cb=>requestAnimationFrame(cb),caf=id=>cancelAnimationFrame(id)){this.render=render;this.raf=raf;this.caf=caf;this.id=null;this.latest=null;}
    push(value){this.latest=value;if(this.id!==null)return;this.id=this.raf(()=>{this.id=null;const v=this.latest;this.latest=null;if(v!==null)this.render(v);});}
    flush(value=this.latest){this.cancel();if(value!==null)this.render(value);}
    cancel(){if(this.id!==null)this.caf(this.id);this.id=null;this.latest=null;}
}
export class WindowEngine {
    constructor(app,{desktop=document.getElementById('desktopArea'),preview=document.getElementById('windowSnapPreview')}={}){
        this.app=app;this.desktop=desktop;this.preview=preview;this.restoreRects=new WeakMap();this.gesture=null;this.bound=new WeakSet();
    }
    bounds(){return {width:this.desktop.clientWidth,height:this.desktop.clientHeight};}
    physicalBounds(){return this.desktop.getBoundingClientRect();}
    pairBounds(){const b=this.bounds();return {...b,width:Math.max(0,b.width-(b.width>=1400&&!document.body.matches('.kernel-desktop-shell-off,.zen-focus-mode')?340:0))};}
    isCompact(){return screenTier(window.innerWidth)==='mobile'||['hub','app','tty-terminal'].includes(document.body.dataset.uiShell);}
    blocked(win){return this.isCompact()||(win.id==='winEditor'&&this.app.kernel.getState().zen_focus);}
    read(win){return {left:win.offsetLeft,top:win.offsetTop,width:win.offsetWidth,height:win.offsetHeight};}
    write(win,r){for(const k of ['left','top','width','height'])win.style[k]=`${Math.max(0,r[k])}px`;}
    clamp(win){if(!win||win.classList.contains('minimized')||this.blocked(win)||!this.desktop.clientWidth||!this.desktop.clientHeight)return;
        if(win.classList.contains('maximized'))return;
        const snap=win.dataset.pgSnap;
        this.write(win,snap==='pair-left'||snap==='pair-right'?pairedRects(this.pairBounds())[snap==='pair-left'?0:1]:snap==='left'||snap==='right'?snapRect(snap,this.bounds()):fitWindow(this.read(win),this.bounds()));
    }
    placeOnOpen(win){if(win&&this.app.geometry90?.restore(win))return;if(!win||this.blocked(win)||!this.bounds().width||!this.bounds().height)return;const tier=screenTier(window.innerWidth);if(['winScanner','winEditor','winReconcile'].includes(win.id)&&tier==='laptop'){win.classList.remove('maximized');delete win.dataset.pgSnap;this.write(win,workWindowRect(this.bounds()));}else if(tier==='mission'&&!win.dataset.pgSnap&&!win.classList.contains('maximized')&&['winScanner','winEditor','winReconcile'].includes(win.id))this.write(win,workWindowRect(this.pairBounds()));else this.clamp(win);}
    reflow(){if(this.gesture)this.cancel();if(this.isCompact())return;if(this.app.geometry90?.locked){this.app.geometry90.restoreVisible();return;}const tier=screenTier(window.innerWidth),changed=this.lastTier!==tier;this.lastTier=tier;
        const wins=[...this.desktop.querySelectorAll('.os-window:not(.minimized)')];
        if(changed)for(const w of wins){w.style.removeProperty('transform');w.classList.remove('maximized');delete w.dataset.pgSnap;if(tier!=='mobile')this.write(w,workWindowRect(tier==='mission'?this.pairBounds():this.bounds()));}
        if(tier==='laptop')for(const w of wins){if(['winScanner','winEditor','winReconcile'].includes(w.id)&&!w.classList.contains('maximized')&&!w.dataset.pgSnap)this.write(w,workWindowRect(this.bounds()));else this.clamp(w);}
        else if(tier==='mission'&&wins.filter(w=>w.dataset.pgSnap==='pair-left'||w.dataset.pgSnap==='pair-right').length===2){const r=pairedRects(this.pairBounds());for(const w of wins){const i=w.dataset.pgSnap==='pair-left'?0:w.dataset.pgSnap==='pair-right'?1:-1;if(i>=0)this.write(w,r[i]);else this.clamp(w);}}
        else for(const w of wins)this.clamp(w);
    }
    snapActive(zone){const w=this.desktop.querySelector('.os-window.active-window:not(.minimized)');if(!w||this.app.geometry90?.locked||this.blocked(w)||!['left','right','max'].includes(zone))return false;this.cancel();this.restoreRects.set(w,this.read(w));w.classList.toggle('maximized',zone==='max');if(zone==='max')delete w.dataset.pgSnap;else w.dataset.pgSnap=zone;this.write(w,snapRect(zone,this.bounds()));this.app._redrawWindowContents(w.id);return true;}
    splitActive(){if(this.app.geometry90?.locked||screenTier(window.innerWidth)!=='mission'||this.app.kernel.getState().zen_focus)return;const wins=[...this.desktop.querySelectorAll('.os-window:not(.minimized)')].sort((a,b)=>(Number(b.style.zIndex)||0)-(Number(a.style.zIndex)||0));const pair=wins.slice(0,2).reverse();if(pair.length!==2)return;for(const w of wins)if(!pair.includes(w)&&w.dataset.pgSnap?.startsWith('pair-'))delete w.dataset.pgSnap;const rects=pairedRects(this.pairBounds());pair.forEach((w,i)=>{this.restoreRects.set(w,this.read(w));w.classList.remove('maximized');w.dataset.pgSnap=i?'pair-right':'pair-left';this.write(w,rects[i]);this.app._redrawWindowContents(w.id);});}
    animateMinimize(win){
        if(!win||win.classList.contains('minimized')||!this.app.kernel.getState().visual_fx||document.body.matches('.zen-focus-mode,.no-animations,.lite-mode,.pg41-no-effects')||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
        const ghost=document.createElement('div');ghost.className='pg-window-minimize-ghost';ghost.setAttribute('aria-hidden','true');this.write(ghost,this.read(win));this.desktop.append(ghost);ghost.addEventListener('animationend',()=>ghost.remove(),{once:true});setTimeout(()=>ghost.remove(),200);
    }
    maximize(win){if(!win||this.app.geometry90?.locked||this.blocked(win))return;const was=win.classList.contains('maximized');
        if(was){win.classList.remove('maximized');const r=this.restoreRects.get(win);if(r)this.write(win,fitWindow(r,this.bounds()));this.clamp(win);}
        else{this.restoreRects.set(win,this.read(win));win.classList.add('maximized');}
        this.app._redrawWindowContents(win.id);this.app.resilience?.vault.mark();
    }
    init(){if(this.initialized)return;this.initialized=true;for(const win of this.desktop.querySelectorAll('.os-window'))this.bind(win);
        window.addEventListener('blur',()=>this.cancel());
        document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancel();});
        window.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.gesture){e.preventDefault();this.cancel();}},true);
    }
    bind(win){if(this.bound.has(win))return;this.bound.add(win);
        const commands=[['min','minimizeApp','Свернуть окно'],['max','maximizeApp','Развернуть или восстановить размер окна'],['close','closeApp','Закрыть окно']];
        for(const [suffix,method,label] of commands){
            const button=win.querySelector('.win-btn-'+suffix);
            if(!button)continue;
            button.setAttribute('aria-label',label);
            button.addEventListener('pointerdown',event=>event.stopPropagation());
            button.addEventListener('click',event=>{event.stopPropagation();this.app[method](win.id);});
        }
        const header=win.querySelector('.win-header');
        if(header){this.bindPointer(header,win,'drag');header.addEventListener('dblclick',e=>{if(!e.target.closest('button,input,select,textarea,a,[role=button]'))this.maximize(win);});}
        for(const dir of ['t','b','l','r','lt','rt','lb','rb']){const h=document.createElement('div');h.className='win-resizer resizer-'+dir;h.setAttribute('aria-hidden','true');win.append(h);this.bindPointer(h,win,dir);}
        win.addEventListener('pointerdown',()=>this.app.focusWindow(win.id));
        win.addEventListener('focusin',()=>{
            if(!win.classList.contains('active-window')&&win.getClientRects().length&&!document.querySelector('dialog[open]'))
                this.app.focusWindow(win.id);
        });
    }
    bindPointer(handle,win,mode){
        handle.addEventListener('pointerdown',e=>{if(this.app.geometry90?.locked||e.button!==0||e.isPrimary===false||this.blocked(win)||this.gesture||e.target.closest('button,input,select,textarea,a,[role=button]'))return;
            if(mode!=='drag'&&win.classList.contains('maximized'))return;
            this.clamp(win);this.app.focusWindow(win.id);this.app.hideTooltip?.();
            const start=this.read(win),d=this.physicalBounds(),z=d.width/Math.max(1,this.desktop.clientWidth)||1;
            const g={handle,win,mode,id:e.pointerId,x:e.clientX,y:e.clientY,start,original:start,originalInline:Object.fromEntries(['left','top','width','height'].map(k=>[k,win.style[k]])),bounds:this.bounds(),physical:d,outer:{left:0,top:0,right:window.innerWidth,bottom:window.innerHeight},originalMax:win.classList.contains('maximized'),originalSnap:win.dataset.pgSnap||'',zoom:z,zone:null,moved:false};
            this.gesture=g;g.frames=new FrameCoalescer(point=>this.paint(g,point));
            try{handle.setPointerCapture(e.pointerId);}catch{this.cancel();return;}
            e.stopPropagation();if(mode!=='drag')e.preventDefault();
        });
        handle.addEventListener('pointermove',e=>{const g=this.gesture;if(g?.id===e.pointerId&&g.handle===handle){g.frames.push({x:e.clientX,y:e.clientY});e.preventDefault();}});
        handle.addEventListener('pointerup',e=>{const g=this.gesture;if(g?.id===e.pointerId&&g.handle===handle)this.end(g,{x:e.clientX,y:e.clientY});});
        for(const type of ['pointercancel','lostpointercapture'])handle.addEventListener(type,e=>{if(this.gesture?.id===e.pointerId)this.cancel();});
    }
    paint(g,p){if(this.gesture!==g)return;const b=g.bounds;let dx=(p.x-g.x)/g.zoom,dy=(p.y-g.y)/g.zoom;
        if(!g.moved&&Math.hypot(p.x-g.x,p.y-g.y)<4)return;
        if(!g.moved){g.moved=true;document.body.classList.add('pg-window-interacting');g.win.classList.add('pg-window-interacting');
            if(g.originalMax||g.originalSnap){
                // Restore a floating rectangle under the pointer before moving.
                if(g.mode==='drag'){
                    const stored=this.restoreRects.get(g.win)||{width:Math.min(1000,b.width*.8),height:Math.min(640,b.height*.8),left:0,top:0};
                    const r=fitWindow(stored,b),origin=g.physical,fraction=clamp((g.x-origin.left)/g.zoom-g.original.left,0,g.original.width)/Math.max(1,g.original.width);
                    g.win.classList.remove('maximized');delete g.win.dataset.pgSnap;
                    g.start=fitWindow({...r,left:(g.x-origin.left)/g.zoom-r.width*fraction,top:(g.y-origin.top)/g.zoom-18},b);
                }else delete g.win.dataset.pgSnap;
            }
        }
        if(g.mode==='drag'){
            const r=fitWindow({...g.start,left:g.start.left+dx,top:g.start.top+dy},b);
            // Transform only during drag: no per-frame table relayout.
            if(!g.base){this.write(g.win,g.start);g.base=g.start;}
            g.win.style.transform=`translate3d(${r.left-g.base.left}px,${r.top-g.base.top}px,0)`;g.result=r;
            g.zone=snapZone(p.x,p.y,g.physical,18,g.outer);
            if(g.zone!=='max'&&b.width/2<Math.min(WINDOW_MIN.width,b.width))g.zone=null;
            if(this.preview){this.preview.hidden=!g.zone;if(g.zone)this.write(this.preview,snapRect(g.zone,b));}
        }else{g.result=resizeWindow(g.start,g.mode,dx,dy,b);this.write(g.win,g.result);g.win.dataset.pgSize=Math.round(g.result.width)+' × '+Math.round(g.result.height);}
    }
    finish(g){delete g.win.dataset.pgSize;this.gesture=null;g.frames.cancel();g.win.style.transform='';g.win.classList.remove('pg-window-interacting');document.body.classList.remove('pg-window-interacting');if(this.preview)this.preview.hidden=true;
        try{if(g.handle.hasPointerCapture(g.id))g.handle.releasePointerCapture(g.id);}catch{}
    }
    end(g,p){g.frames.flush(p);this.finish(g);if(!g.moved)return;
        if(g.zone){if(!g.originalMax&&!g.originalSnap)this.restoreRects.set(g.win,g.original);
            if(g.zone==='max'){this.write(g.win,fitWindow(this.restoreRects.get(g.win)||g.result||g.original,this.bounds()));g.win.classList.add('maximized');delete g.win.dataset.pgSnap;}
            else{g.win.classList.remove('maximized');g.win.dataset.pgSnap=g.zone;this.write(g.win,snapRect(g.zone,this.bounds()));}
        }else if(g.result)this.write(g.win,g.result);
        this.app.geometry90?.remember(g.win);
        this.app._redrawWindowContents(g.win.id);this.app.resilience?.vault.mark();
    }
    cancel(){const g=this.gesture;if(!g)return;this.finish(g);if(g.moved){for(const [k,v] of Object.entries(g.originalInline))g.win.style[k]=v;g.win.classList.toggle('maximized',g.originalMax);if(g.originalSnap)g.win.dataset.pgSnap=g.originalSnap;else delete g.win.dataset.pgSnap;this.clamp(g.win);}}
    strategy(strategy){if(this.app.geometry90?.locked||this.isCompact()||this.app.kernel.getState().zen_focus)return;const wins=[...this.desktop.querySelectorAll('.os-window:not(.minimized)')],b=this.bounds();const rects=strategyRects(strategy,b,wins.length);
        wins.forEach((w,i)=>{if(!rects[i])return;this.restoreRects.set(w,this.read(w));w.classList.remove('maximized');delete w.dataset.pgSnap;if(strategy==='focus'||(strategy==='split_lr'&&wins.length===1))w.classList.add('maximized');else{if(strategy==='split_lr'&&b.width>=680)w.dataset.pgSnap=i?'right':'left';this.write(w,fitWindow(rects[i],b));}this.app._redrawWindowContents(w.id);});this.app.resilience?.vault.mark();}
}
