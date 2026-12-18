import { PharmaMath } from '../engine/pharma_math.js';
import { decimal, vatRate } from '../engine/edge_case_guard.js';
/** UI binding for Vault, local learning and guard reports. */
import { SessionVault, decodeShift } from '../services/session_vault.js';
import { AdaptivePharmaBrain, supplierKey } from '../engine/adaptive_brain.js';
import { EdgeCaseGuard } from '../engine/edge_case_guard.js';
const $=id=>document.getElementById(id);
const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);return n;};
function download(blob,name){const a=el('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
export class ResiliencePanel {
    constructor(app){this.app=app;this.brain=new AdaptivePharmaBrain({onError:e=>this.status(EdgeCaseGuard.environment(e))});this.vault=new SessionVault(app,{onStatus:s=>this.status(s)});this.candidate=null;this.lastReport=null;}
    status(s){for(const id of ['pgVaultStatus','pgVaultQuickStatus'])if($(id))$(id).textContent=s;}
    scope(kind='editor',name=this.app.activeFileName,network=this.app.activeProfileKey){return {kind,network,supplier:supplierKey(name)};}
    async init(){const a=this.app;const bind=(id,fn)=>$(id)?.addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>{a._showToast('Смена: '+e.message);}));
        for(const id of ['pgVaultSave','pgVaultQuickSave'])bind(id,async()=>{this.status('Подготовка архива…');const b=await this.vault.exportFile();download(b,'PharmaGate-'+new Date().toISOString().slice(0,10)+'.pgsession');this.status('Архив смены подготовлен');});
        for(const id of ['pgVaultLoad','pgVaultQuickLoad'])bind(id,()=>$('pgVaultFile').click());
        $('pgVaultFile').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const p=await decodeShift(file);if(!await a.studio.dialogs.confirm(this.describe(p)+'\nТекущая накладная и список сканирования будут сохранены в «Файлах студии». Файлы из архива появятся в отдельной папке.','Загрузить смену из файла?','Загрузить смену'))return;const merge=!!p.preferences&&await a.studio.dialogs.confirm('Перенести смену + объединить привычки и оболочку? Отмена — загрузить только документы смены.','Дополнительные настройки');await this.vault.restore(p,{portable:true});if(merge)a.studio.applyImportedPreferences41(p.preferences);this.status(this.vault.dirty?'Смена открыта. Копию смены пока не удалось записать на устройство.':'Смена из файла восстановлена и сохранена на устройстве.');}catch(err){this.status('Не удалось загрузить смену. '+EdgeCaseGuard.environment(err));a._showToast('Загрузка смены: '+err.message);}});
        bind('pgVaultCheckpoint',()=>this.vault.checkpoint({force:true}));bind('pgVaultRestore',()=>this.recover());bind('pgVaultFindRecovery',()=>{if(this.vault.recovery)$('pgVaultRecovery').hidden=false;else this.status('Сохранённая копия предыдущей смены не найдена.');});bind('pgVaultLater',()=>{ $('pgVaultRecovery').hidden=true;});bind('pgVaultDiscard',async()=>{if(await a.studio.dialogs.confirm('Эта копия больше не будет доступна для восстановления.','Удалить копию смены?','Удалить копию')){await this.vault.dismiss();this.renderRecovery();}});
        bind('pgBrainExport',()=>download(new Blob([JSON.stringify(this.brain.export(),null,2)],{type:'application/json'}),'pharmagate-brain.json'));
        bind('pgBrainReset',async()=>{if(!await a.studio.dialogs.confirm('Удалить личные шаблоны и правила?','Сброс обучения'))return;this.brain.reset();this.candidate=null;try{for(const k of Object.keys(localStorage))if(k==='pharmagate_custom_column_synonyms'||k.startsWith('pharmagate_scan_mapping_'))localStorage.removeItem(k);}catch(e){this.status(EdgeCaseGuard.environment(e));}this.renderBrain();});
        bind('pgBrainApprove',()=>{if(this.candidate&&this.brain.approve(this.candidate.key)){this.candidate=null;this.renderBrain();a._showToast('Персональное правило сохранено. Применяется только по подтверждению.');}});
        bind('pgBrainApply',()=>this.applyRules());bind('pgGuardAudit',()=>this.report(EdgeCaseGuard.audit(a.records,{schema:a.schema}),'Ручная проверка'));
        bind('pgGuardExport',()=>download(new Blob([JSON.stringify(this.lastReport||{},null,2)],{type:'application/json'}),'pharmagate-guard-report.json'));
        this.renderBrain();const ok=await this.vault.init();this.renderRecovery();return ok;
    }
    describe(p){return `${new Date(p.at).toLocaleString('ru-RU')} · ${p.editor.name}\n${p.editor.records.length} строк накладной · ${p.scanner.lines.length} строк сканирования · ${p.order.length} строк заказа
Файлы и папки в архиве: ${p.vfs?.length||0}`;}
    describeRecovery(r){
        return `Сохранено ${new Date(r.at).toLocaleString('ru-RU')}
${r.name||'Накладная без имени'} · строк накладной: ${r.rows} · строк сканирования: ${r.scans}`;
    }
    renderRecovery(){
        const r=this.vault.recovery;
        $('pgVaultRecovery').hidden=!r;
        $('pgVaultRestore').disabled=!r;
        if(r)$('pgVaultRecoveryText').textContent=this.describeRecovery(r);
        this.app.studio?.updateStatus41();
    }
    async recover(){
        const r=this.vault.recovery;
        if(!r||this.recoveryBusy)return;
        this.recoveryBusy=true;
        const controls=['pgVaultRestore','pgVaultDiscard','pgVaultLater'].map($);
        controls.forEach(button=>button.disabled=true);
        try{
            const current=this.app.activeFileName;
            const message=`${this.describeRecovery(r)}
Текущая накладная${current?' «'+current+'»':''} и список сканирования будут сохранены в «Файлах студии» перед восстановлением.`;
            if(!await this.app.studio.dialogs.confirm(message,'Восстановить предыдущую смену?','Восстановить смену'))return;
            this.status('Восстанавливаем смену…');
            if(await this.vault.recover(r)){
                this.status('Смена восстановлена и сохранена на устройстве.');
                this.app._showToast('Смена восстановлена');
            }
        }catch(error){
            this.status('Не удалось восстановить смену. '+EdgeCaseGuard.environment(error));
            throw error;
        }finally{
            this.recoveryBusy=false;
            controls.forEach(button=>button.disabled=false);
            if(!this.vault.recovery)this.renderRecovery();
        }
    }
    observe(patch){if(patch?.manualField&&patch.after){const r=EdgeCaseGuard.audit([patch.after],{schema:this.app.schema});if(r.count){r.issues.forEach(i=>i.row=patch.index);this.report(r,'Редактирование строки');}}if(!patch?.manualField||patch.type!=='ROW_PATCH')return;if(patch.manualField==='NDS'&&vatRate(patch.manualValue)!==vatRate(patch.after.NDS))return;const a=this.app,field=patch.manualField,row=patch.after;const scope=this.scope();const group=row.GTIN||row.EAN13||row.CODEPST||row.NAME||'';const candidate=this.brain.observe({field,before:patch.before[field],after:row[field],...scope,rowKey:`${a.studio.editorId}:${patch.index}:${group}`,productGroup:String(group)});if(candidate&&this.candidate?.key!==candidate.key){this.candidate=candidate;this.app._showToast('🧠 Три похожих исправления. Правило доступно в Память и Сессии.');}this.renderBrain();}
    renderBrain(){const b=this.brain.data;$('pgBrainSummary').textContent=`${b.mappings.length} шаблонов · ${b.rules.length} подтверждённых правил`;$('pgBrainCandidate').textContent=this.candidate?`${this.candidate.field}: ${this.candidate.from} → ${this.candidate.to||'удалить префикс'} · 3 разные строки`:'Новых предложений нет';$('pgBrainApprove').disabled=!this.candidate;}
    async applyRules(){const a=this.app,scope=this.scope(),old=a.records.map(r=>({...r}));const changes=[];const next=old.map((r,i)=>{const out={...r},group=String(r.GTIN||r.EAN13||r.CODEPST||r.NAME||'');for(const p of this.brain.proposals(r,{...scope,productGroup:group})){// Financial edits must go through existing cell editor to recompute sums.
            if(p.field==='NDS'){const q=decimal(out.QNT),price=decimal(out.PRICE2),rate=vatRate(p.after);if(!(q>0&&price>0&&Number.isFinite(rate)))continue;const fin=PharmaMath.calculateLine(q,price,rate);out.PRICE2N=fin.price2n;out.SUMSTR=fin.sumstr;out.SUMSNDS=fin.sumsnds;}out[p.field]=p.after;changes.push({NAME:r.NAME||'',field:p.field,before:String(p.before),after:String(p.after),row:i+1});}return out;});if(!changes.length){a._showToast('Нет применимых правил или не указаны количество и цена для расчёта НДС.');return;}const revision=a.studioBus.getState().editor.revision;if(!await a.studio.dialogs.confirm(changes.slice(0,12).map(c=>`${c.row}. ${c.field}: ${c.before} → ${c.after}`).join('\n')+`\nВсего изменений: ${changes.length}. Для правил НДС будут пересчитаны сумма и НДС при сохранении цены с НДС.`,'Применить персональные правила?'))return;if(a.studioBus.getState().editor.revision!==revision)throw Error('Документ изменён — повторите предпросмотр');a.history.pushBatchDiff(old,next,'Персональные правила');a.records=next;a.mainGrid?.updateData(next,a.schema,[]);a._isDirtySinceSnapshot=true;a._updateUndoCounter?.();a._revalidateDocument(true);}
    report(report,source){this.lastReport={source,at:new Date().toISOString(),...report};const root=$('pgGuardReport');if(!root)return;root.replaceChildren(el('strong',`${source}: ${report.count} замечаний${report.truncated?' (показана часть)':''}`));for(const x of report.issues.slice(0,30))root.append(el('div',`${x.row>=0?'Строка '+(x.row+1)+' · ':''}${x.field||''} · ${x.message}`));if(report.count>30)root.append(el('p','Полный ограниченный отчёт доступен для экспорта.'));}
}
