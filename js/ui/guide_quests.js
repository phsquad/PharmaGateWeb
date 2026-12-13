import { actionButton } from './studio_workbench.js';

const key='pg_guide_quests_v2';
const quests=[
    {key:'scanner',window:'winScanner',target:'m5ScanInput',icon:'scan',ru:'Найдите поле сканирования',en:'Find the scan field',
        ruHint:'Нажмите на поле для штрихкода. Можно ничего не вводить.',enHint:'Click the barcode field. There is nothing to type.'},
    {key:'editor',window:'winEditor',target:'gridSearchInput',icon:'search',ru:'Найдите поиск по накладной',en:'Find invoice search',
        ruHint:'Нажмите на поле поиска в редакторе. Оно помогает найти позицию в открытом документе.',enHint:'Click the search field in the editor to see where to find an item.'},
    {key:'files',window:'winFiles',target:'pgVfsSearch',icon:'open',ru:'Найдите поиск локальных файлов',en:'Find local file search',
        ruHint:'Нажмите на поиск в окне «Файлы». Открывать документы не нужно.',enHint:'Click Search in Files. No document needs to be opened.'}
];
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});

export class GuideQuests {
    constructor(app) {
        this.app=app;this.done=new Set();
        try { for(const id of JSON.parse(localStorage.getItem(key)??'[]'))if(quests.some(q=>q.key===id))this.done.add(id); }catch{}
        document.addEventListener('keydown',e=>{if(e.key==='Escape')this.finish(false);});
    }
    render(host,language='ru'){
        this.lang=language==='en'?'en':'ru';
        this.root??=document.createElement('section');
        this.root.className='pg90-guide-quests';
        if(this.root.parentElement!==host)host.prepend(this.root);
        const title=node('h3',this.lang==='ru'?'Попробуй сам за 30 секунд':'Try it in 30 seconds');
        const intro=node('p',this.lang==='ru'?'Три коротких задания, чтобы быстрее найти рабочие инструменты.':'Three short exercises to help you find your tools.');
        const meter=document.createElement('div');meter.className='pg91-quest-progress';
        const progress=document.createElement('progress');progress.max=quests.length;progress.value=this.done.size;
        progress.setAttribute('aria-label',this.lang==='ru'?'Прогресс заданий':'Exercise progress');
        const count=node('p',this.done.size+' / '+quests.length);
        count.setAttribute('role','status');
        meter.append(progress,count);
        const buttons=document.createElement('div');buttons.className='pg90-quest-buttons';
        quests.forEach(q=>buttons.append(actionButton((this.done.has(q.key)?'✓ ':'')+q[this.lang],q.icon,()=>this.start(q))));
        this.root.replaceChildren(title,intro,meter,buttons);
    }
    start(q){
        this.finish(false);
        this.app.openApp(q.window);
        const target=document.getElementById(q.target);
        if(!target||!target.getClientRects().length){
            this.app._showToast(this.lang==='ru'?'Откройте нужный модуль в графической оболочке.':'Open the module in a graphical workspace.');
            return;
        }
        target.classList.add('pg90-quest-target');
        target.scrollIntoView({block:'nearest'});
        const tip=document.createElement('aside');
        tip.className='pg90-quest-tip';tip.setAttribute('role','status');
        tip.append(node('p',q[this.lang+'Hint']),actionButton(this.lang==='ru'?'Закрыть подсказку':'Dismiss hint','close',()=>this.finish(false)));
        target.closest('.os-window').append(tip);
        const complete=()=>this.finish(true);
        target.addEventListener('click',complete,{once:true});
        target.addEventListener('keydown',this.keyHandler=event=>{if(event.key==='Enter'||event.key===' ')complete();});
        this.active={q,target,tip,complete};
        this.observer=new MutationObserver(()=>{if(target.closest('.os-window')?.classList.contains('minimized'))this.finish(false);});
        this.observer.observe(target.closest('.os-window'),{attributes:true,attributeFilter:['class']});
    }
    finish(completed){
        if(!this.active)return;
        const {q,target,tip,complete}=this.active;
        this.active=null;this.observer?.disconnect();
        target.removeEventListener('click',complete);
        target.removeEventListener('keydown',this.keyHandler);
        target.classList.remove('pg90-quest-target');tip.remove();
        if(!completed)return;
        this.done.add(q.key);
        try{localStorage.setItem(key,JSON.stringify([...this.done]));}catch{}
        if(this.root?.parentElement)this.render(this.root.parentElement,this.lang);
        this.app._showToast(this.lang==='ru'?'Задание выполнено · '+this.done.size+' из '+quests.length:'Exercise complete · '+this.done.size+' of '+quests.length);
    }
}
