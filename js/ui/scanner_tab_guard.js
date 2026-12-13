import { agentStore } from '../services/scanner_catalog.js';

export const draftRevisionKey='pg90_draft_revision';
export class ScannerTabGuard {
    constructor(onStale) {
        this.revision=0;this.seen=0;this.onStale=onStale;
        try {
            this.channel=new BroadcastChannel('pg_tab_guard');
            this.channel.unref?.();
            this.channel.onmessage=({data})=>{
                if(data?.kind!=='scanner-draft'||!Number.isSafeInteger(data.revision))return;
                this.seen=Math.max(this.seen,data.revision);
                if(this.stale)this.onStale();
            };
        }catch{/* IndexedDB revision remains authoritative. */}
    }
    get stale(){return this.seen>this.revision;}
    configure(revision){this.revision=Number.isSafeInteger(revision)?revision:0;}
    async save(key,value,extra) {
        if(this.stale)throw Error('Ведомость изменена в другой вкладке. Откройте её заново перед записью.');
        const revision=this.revision;
        try{await agentStore(key,value,undefined,extra,revision);}
        catch(error){if(error.code==='PG_DRAFT_CONFLICT'){this.seen=Math.max(this.seen,revision+1);this.onStale();}throw error;}
        this.revision=revision+1;
        try{this.channel?.postMessage({kind:'scanner-draft',revision:this.revision});}catch{}
    }
    close(){this.channel?.close();this.channel=null;}
}
