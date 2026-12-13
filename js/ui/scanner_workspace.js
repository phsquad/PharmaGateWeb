import { actionButton } from './studio_workbench.js';

const byId=id=>document.getElementById(id);

export function mountScannerWorkspace(app) {
    const scanner=app.scanner,win=byId('winScanner'),body=win.querySelector('.m5-scanner-body');
    const left=document.createElement('section'),right=document.createElement('section');
    left.className='pg90-scan-left';left.setAttribute('aria-label','Ввод и карточка');
    right.className='pg90-scan-right';right.setAttribute('aria-label','Рабочие данные');
    const workspace=document.createElement('div');
    workspace.className='pg90-scan-workspace';
    const pinned=document.createElement('div');
    pinned.className='pg90-scan-pinned';left.append(pinned);
    const toolbar=document.createElement('div');
    toolbar.className='pg90-scan-tabs';toolbar.setAttribute('role','tablist');toolbar.setAttribute('aria-label','Разделы Сканкода');
    right.append(toolbar);
    workspace.append(left,app.geometry90.splitter(workspace),right);
    const entries=[];
    function move(node,container){
        if(!node)return;
        const anchor=document.createComment('scanner workspace');
        node.before(anchor);entries.push({node,container,anchor});
    }
    function pane(key,label,icon,mode,nodes){
        const view=document.createElement('section');view.className='pg90-scan-pane';view.setAttribute('role','tabpanel');
        view.setAttribute('aria-label',label);
        const button=actionButton(label,icon,()=>select(key,true));
        button.dataset.pgScanTab=key;button.setAttribute('role','tab');
        toolbar.append(button);right.append(view);
        for(const node of nodes)move(node,view);
        return {key,button,view,mode};
    }
    move(body.querySelector('.m5-scan-bar'),pinned);
    move(byId('pg34Result'),pinned);
    move(byId('m5ScanStatus'),pinned);
    move(byId('pg39Modes'),pinned);move(byId('pg34Visit'),left);
    move(body.querySelector('.m5-product-panel'),left);
    const cloud=byId('pg42CloudViewer'),ledger=byId('pg34Ledger'),agentConnection=byId('pg38Settings');
    const journal=byId('m5ScanTotal').closest('section');
    const panels=[
        pane('ledger','Ведомость','list','agent',[ledger]),
        pane('cloud','Облачный реестр','cloud','agent',[cloud]),
        pane('connection','Подключение','settings','agent',[byId('pg42ScannerSheets'),agentConnection]),
        pane('journal','Журнал','list','pharmacy',[journal]),
        pane('registry','База ГРЛС','book','pharmacy',[byId('pg40PharmacySettings')])
    ];
    cloud.removeAttribute('data-ui-min');
    for (const {view,button,key} of panels) {
        view.id='pg90-scanner-panel-'+key;
        button.setAttribute('aria-controls', view.id);
    }
    const originalToggle=app.studio.toggleScannerSettings.bind(app.studio);
    let active='journal',mounted=false;
    function select(key,focus=false){
        const mode=scanner.agentMode==='agent'?'agent':'pharmacy';
        active=panels.find(p=>p.key===key&&p.mode===mode)?.key??(mode==='agent'?'ledger':'journal');
        for(const {button,view,mode:owner,key:tab} of panels){
            button.hidden=mode!==owner;view.hidden=active!==tab;
            button.setAttribute('aria-selected',String(active===tab));button.tabIndex=active===tab?0:-1;
        }
        byId('pg40Connection').setAttribute('aria-expanded',String(active==='connection'||active==='registry'));
        if(active==='cloud')cloud.open=true;
        if(active==='connection')agentConnection.open=true;
        if(active==='registry')byId('pg40PharmacySettings').open=true;
        if(focus)panels.find(p=>p.key===active)?.button.focus();
    }
    toolbar.addEventListener('keydown',e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        const list=panels.filter(p=>!p.button.hidden),i=list.findIndex(p=>p.key===active);
        if(i<0)return;
        e.preventDefault();
        const pos=e.key==='Home'?0:e.key==='End'?list.length-1:(i+(e.key==='ArrowRight'?1:-1)+list.length)%list.length;
        select(list[pos].key,true);
    });
    function update(){
        const wizard=document.body.classList.contains('pg50-visit');
        if(wizard&&mounted){
            for(const {node,anchor} of entries)anchor.after(node);
            workspace.remove();mounted=false;
        }else if(!wizard&&!mounted){
            body.append(workspace);
            for(const {node,container} of entries)container.append(node);
            mounted=true;
        }
        if(mounted)select(active);
    }
    app.studio.toggleScannerSettings=(force=false)=>{
        if(document.body.classList.contains('pg50-visit'))return originalToggle(force);
        const target=scanner.agentMode==='agent'?'connection':'registry';
        select(!force&&active===target?'':target);
    };
    new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['class']});
    new MutationObserver(update).observe(ledger,{attributes:true,attributeFilter:['hidden']});
    const count=byId('pg34Count'),ledgerTab=panels[0].button;
    const label=ledgerTab.lastChild;
    const updateCount=()=>{const n=parseInt(count.textContent,10)||0;label.textContent='Ведомость ('+n+')';};
    new MutationObserver(updateCount).observe(count,{childList:true});
    updateCount();update();
    return { select, update };
}
