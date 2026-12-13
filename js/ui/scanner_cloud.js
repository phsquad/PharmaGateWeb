import { AGENT_COLUMNS, agentNumbers, agentIndex, agentBonus, agentCacheInfo } from "../domain/scanner_engine.js";
import { agentStore, fetchAgentRegistry, pushAgentRegistry, AGENT_DEFAULT_URL, agentBridgeURL, GoogleAgentSheets, loadAgentGIS, googleSheetTarget, agentInviteTarget, SAVED_SHEETS_KEY, SHEET_ACCESS42, sheetURL42, normalizeSavedSheets42, savedSheetEntry42, sheetAccessAfter42, planDraftSwitch42, filterCloudRows42, summarizeCloudRows42 } from "../services/scanner_catalog.js";
const $=id=>document.getElementById(id);
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
const el=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=String(text);return e;};
const option=(value,label)=>{const o=el('option',label);o.value=value;return o;};
const display=v=>v==null||v===''?'—':String(v);
export const cloudActions = {
    initGoogleAgent(){
        const method=$('pg37Connection'),sheet=$('pg37Sheet'),login=$('pg37GoogleLogin'),logout=$('pg37GoogleLogout'),status=$('pg37GoogleStatus');
        const note=(text,error=false)=>{status.textContent=text;status.dataset.state=error?'error':'normal';};
        this.googleAgent=new GoogleAgentSheets({onChange:(message,connected)=>{note(message);logout.disabled=Boolean(this.agentBusy||this.agentLoginBusy);const epoch=this.googleAgent?.sessionVersion;if(epoch!==undefined&&this.sheetAuthEpoch42!==undefined&&epoch!==this.sheetAuthEpoch42)this.resetSavedAccess42();this.sheetAuthEpoch42=epoch;if(!connected)this.cloudVerifiedKey42=null;this.renderSavedSheets42?.();this.renderCloudViewer42?.();}});
        method.value=this.agentScriptProvisioned?'script':read('pg37_connection','google');if(!method.value)method.value='google';sheet.value=read('pg37_sheet','Лист1');logout.disabled=false;
        const q=new URLSearchParams(location.search);if(['agent','simple'].includes(q.get('mode'))){try{const invite=agentInviteTarget(q);if(invite){$('pg34URL').value=invite.url;sheet.value=invite.sheet;save('pg34_url',invite.url);save('pg37_sheet',invite.sheet);if(!this.agentScriptProvisioned)method.value='google';$('pg38InviteStatus').textContent='Таблица и вкладка настроены из приглашения.';}}catch(e){$('pg38InviteStatus').textContent=e.message;}}
        const show=()=>{$('pg37GooglePanel').hidden=method.value!=='google';$('pg37ScriptPanel').hidden=method.value!=='script';};show();save('pg37_connection',method.value);
        method.addEventListener('change',()=>{if(method.value==='script')this.googleAgent.clear();save('pg37_connection',method.value);show();this.invalidateAgentRegistry('Способ подключения изменён. Обновите реестр.');});
        sheet.addEventListener('input',()=>this.invalidateAgentRegistry('Вкладка изменена. Обновите реестр.'));
        sheet.addEventListener('change',()=>save('pg37_sheet',sheet.value.trim()));
        // Call requestAccessToken from a user gesture. On a slow first load, a second click is necessary.
        login.addEventListener('click',async()=>{
            if(this.agentBusy||this.agentLoginBusy)return;this.agentLoginBusy=true;this.resetSavedAccess42();login.disabled=true;method.disabled=true;logout.disabled=true;$('pg34Refresh').disabled=true;$('pg34Push').disabled=$('pg38Send').disabled=true;
            try{
                if(!globalThis.google?.accounts?.oauth2?.initTokenClient){note('Загрузка Google Identity Services…');await loadAgentGIS();if(navigator.userActivation&&!navigator.userActivation.isActive){note('Google загружен. Нажмите «Войти через Google» ещё раз, чтобы открыть окно входа.');return;}}
                this.invalidateAgentRegistry('Вход Google: обновите реестр после авторизации.');await this.googleAgent.authorize();await this.agentRestore;const cache=await agentStore('registry');if(typeof cache?.key==='string'&&cache.key.startsWith('["google"'))await agentStore('registry',null);this.invalidateAgentRegistry('Google: обновите реестр для текущего аккаунта.');
            }catch(e){note(e.message,true);}finally{this.agentLoginBusy=false;this.renderSavedSheets42?.();this.renderCloudViewer42?.();login.disabled=this.agentBusy;method.disabled=this.agentBusy;logout.disabled=this.agentBusy;$('pg34Refresh').disabled=this.agentBusy;$('pg34Push').disabled=$('pg38Send').disabled=this.agentBusy||this.agentPushInFlight||this.agentAction==='check';}
        });
        logout.addEventListener('click',()=>void this.agentExclusive(async()=>{
            this.resetSavedAccess42();this.googleAgent.clear('Вы вышли из приложения. Локальная ведомость сохранена.');this.invalidateAgentRegistry('Google: выход. Обновите реестр после входа.');
            const cache=await agentStore('registry');if(typeof cache?.key==='string'&&cache.key.startsWith('["google"'))await agentStore('registry',null);
        }).catch(e=>note(e.message,true)));
    },

    agentStatus(message,error=false){$('pg34CloudStatus').textContent=message;this.visitWizard?.refreshStatus();if(error){if(/Войти через Google|всплывающее окно|401/.test(message))$('pg38Settings').open=true;this.status(message,true);}},

    async agentExclusive(fn){const job=this.pending.then(async()=>{await this.agentRestore;if(this.agentStorageFailed)throw Error('Не удалось восстановить локальную ведомость. Перезагрузите приложение.');this.agentBusy=true;const ids=['pg34URL','pg34BridgeURL','pg34Token','pg35Remember','pg37Connection','pg37Sheet','pg37GoogleLogin','pg37GoogleLogout','pg34Refresh','pg34Push','pg34File','pg38Send','pg38Update'];const controls=ids.map($),old=controls.map(e=>e.disabled);controls.forEach(e=>e.disabled=true);this.renderSavedSheets42?.();try{return await fn();}finally{this.agentBusy=false;controls.forEach((e,i)=>e.disabled=old[i]);$('pg37GoogleLogout').disabled=Boolean(this.agentLoginBusy);$('pg34Refresh').disabled=Boolean(this.agentLoginBusy);$('pg34Push').disabled=$('pg38Send').disabled=Boolean(this.agentLoginBusy||this.agentPushInFlight||this.agentAction==='check');$('pg37GoogleLogin').disabled=Boolean(this.agentLoginBusy);$('pg37Connection').disabled=Boolean(this.agentLoginBusy);this.renderSavedSheets42?.();this.renderCloudViewer42?.();}});this.pending=job.catch(()=>{});return job;},

    async installAgentRegistry(rows,key,kind='облачный реестр'){
        if(key!==this.agentSourceKey())throw Error('Источник изменился. Обновите нужный реестр.');
        const map=agentIndex(rows),at=Date.now();await agentStore('registry',{rows,key,at,source:$('pg34URL').value.trim(),bridge:$('pg34BridgeURL').value.trim(),kind});
        if(key!==this.agentSourceKey())throw Error('Источник изменился. Обновите нужный реестр.');
        this.agentRegistry=rows;this.agentMap=map;this.agentReady=true;this.agentCacheAt=at;this.agentCacheKind=kind;this.renderAgent();this.agentStatus(`Реестр: ${map.size} номеров · ${new Date(at).toLocaleString()} · ${kind}`);
    },

    async refreshAgentCloud(){
        if(this.agentLoginBusy)throw Error('Дождитесь завершения входа Google.');
        const key=this.agentSourceKey();let rows,target,title,epoch;
        if(this.agentConnection()==='google'){
            target=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);this.cloudVerifiedKey42=null;
            try{rows=await this.googleAgent.read(target);epoch=this.googleAgent.sessionVersion;}catch(e){await this.handleSheetError42(target,e);this.renderCloudViewer42?.();throw e;}
            // Title lookup is independent of the successful values read; do not discard a valid snapshot for metadata throttling.
            if(typeof this.googleAgent.metadata==='function'){try{title=await this.googleAgent.metadata(target);}catch(e){if(e.httpStatus===401||e.httpStatus===404||e.permissionDenied){await this.handleSheetError42(target,e);throw e;}}}
        }else{const bridge=$('pg34BridgeURL').value.trim(),token=$('pg34Token').value;rows=token.length>=24&&bridge!==AGENT_DEFAULT_URL?(await pushAgentRegistry(bridge,token,[])).rows:await fetchAgentRegistry($('pg34URL').value.trim());}
        if(target&&epoch!==this.googleAgent.sessionVersion)throw Error('Google: сеанс изменился. Обновите реестр ещё раз.');
        await this.installAgentRegistry(rows,key);
        if(target){this.cloudVerifiedKey42=key;this.observeSheet42(target,'read',null,{title,rowCount:rows.length});this.renderCloudViewer42?.();}
        if(this.agentWriteGuard===key&&(this.agentConnection()==='google'||($('pg34Token').value.length>=24&&$('pg34BridgeURL').value.trim()!==AGENT_DEFAULT_URL))){await this.saveDraftState('pg38_uncertain',null);this.agentWriteGuard=null;this.renderAgent();this.agentStatus('Реестр обновлён после неопределённой отправки. Сверьте подсвеченные номера перед повтором.');}
        $('pg38Settings').open=false;
    },

    async pushAgentCloud(){
        this.assertDraftSource42?.();
        if(this.agentAction==='check')throw Error('Только проверка: отправка отключена');
        const key=this.agentSourceKey(),direct=this.agentConnection()==='google',rows=structuredClone(this.agentRows);let data;
        if(!rows.length)throw Error('Ведомость пуста');if(this.agentWriteGuard)throw Error('Предыдущая отправка не сверена. Сначала нажмите «Обновить из таблицы» для прежнего источника.');
        if(direct){
            const target=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);
            await this.googleAgent.ensureAccess();
            if(!await this.confirm(`Отправить ${rows.length} строк в Google Таблицу, вкладка «${target.sheet}» (ID ${target.id})? Проверьте назначение. Дубли при одновременной записи с разных устройств возможны.`))return;
            if(key!==this.agentSourceKey())throw Error('Источник изменён');
            try{data=await this.googleAgent.push(target,rows,{beforeWrite:()=>this.markAgentWrite(key)});}catch(e){await this.handleSheetError42(target,e);throw e;}
            if(data.accepted>0)this.observeSheet42(target,'write',null,{rowCount:data.rows?.length});else if(data.rows)this.observeSheet42(target,'read',null,{rowCount:data.rows.length});if(data.rows&&this.googleAgent.connected)this.cloudVerifiedKey42=key;
        }else{
            const url=agentBridgeURL($('pg34BridgeURL').value),token=$('pg34Token').value;if(token.length<24)throw Error('Укажите AGENT_TOKEN (от 24 символов)');
            if(!await this.confirm(`Отправить ${rows.length} строк в настроенный Google Apps Script?`))return;
            if(key!==this.agentSourceKey())throw Error('Источник изменён');await this.markAgentWrite(key);try{data=await pushAgentRegistry(url,token,rows);}catch(e){throw Error(e.message+' Запись могла состояться. Сначала нажмите «Обновить из таблицы».');}
        }
        if(key!==this.agentSourceKey())throw Error('Источник изменился после отправки; обновите прежний реестр для сверки');
        if(data.rows)await this.installAgentRegistry(data.rows,key);else this.invalidateAgentRegistry('Запись подтверждена, но обновить снимок не удалось.');
        const confirmed=new Set(data.acceptedNumbers||[]);
        // Direct API: remove only acknowledged numbers, retain all conflict groups for explicit reconciliation.
        const matched=r=>{const nums=agentNumbers(r['Номер']);return nums.length>0&&nums.every(n=>confirmed.has(n)||(!direct&&(this.agentMap.get(n)||[]).some(h=>['Агент','ФИО','Препарат','Комментарии'].every(k=>String(h.row[k])===String(r[k]))&&(()=>{try{return agentBonus(h.row['Бонус'])===agentBonus(r['Бонус']);}catch{return false;}})())));};
        const acceptedIndexes=new Set(data.acceptedIndexes||[]);const left=this.agentRows.filter((r,i)=>direct?!acceptedIndexes.has(i):!matched(r));await this.persistDraft42(left);this.agentRows=left;if(!data.refreshError){await this.saveDraftState('pg38_uncertain',null);this.agentWriteGuard=null;}this.renderAgent();
        this.agentStatus(`Подтверждено сервером: ${data.accepted}; осталось ${left.length} строк. Конфликты: ${(data.conflicts||[]).join(', ')||'нет'}.`+(data.refreshError?' Снимок не обновлён: '+data.refreshError+'; нажмите «Обновить из таблицы».':''),Boolean(data.refreshError));
    },

    initSheetManager42(){
        if(this.sheetManager42Ready)return;this.sheetManager42Ready=true;
        const stored=read(SAVED_SHEETS_KEY,null);this.savedSheets42=normalizeSavedSheets42(stored);if(stored!==null)this.saveSheetDirectory42();this.agentParked42=[];this.agentDraftSource42=null;this.cloudPage42=0;
        const fail=e=>{this.agentStatus(e.message,true);$('pg42SettingsStatus').textContent=e.message;};
        const action=fn=>{void this.cloudExclusive42(fn).catch(fail);};
        for(const id of ['pg42ScannerSelect','pg42SettingsSelect'])$(id).addEventListener('change',()=>{const key=$(id).value;const entry=this.savedSheets42.find(x=>x.id===key);this.renderSavedSheets42();if(entry)action(()=>this.selectSavedSheet42(entry));});
        for(const id of ['pg42ScannerRefresh','pg42SettingsRefresh','pg42ViewerRefresh'])$(id).addEventListener('click',()=>action(()=>this.refreshAgentCloud()));
        for(const id of ['pg42ScannerCreate','pg42SettingsCreate'])$(id).addEventListener('click',()=>action(()=>this.createSavedSheet42()));
        $('pg42RestoreDraft').addEventListener('click',()=>action(async()=>{if(this.agentWriteGuard)throw Error('Сначала сверка с прежним реестром.');const key=this.agentSourceKey();if(!await this.confirm('Сохранить текущую ведомость за её исходной таблицей и восстановить черновик выбранного источника?'))return;await this.activateDraft42(key);this.renderAgent();}));
        $('pg42RebindDraft').addEventListener('click',()=>action(async()=>{if(!this.draftDetached42())return;if(this.agentWriteGuard)throw Error('Сначала сверка с прежним реестром.');const key=this.agentSourceKey();if(key.startsWith('["google-invalid"'))throw Error('Укажите действительную таблицу.');if(this.agentParked42.some(([k,rs])=>k===key&&rs.length))throw Error('У этого источника уже есть черновик. Сначала восстановите его либо экспортируйте текущий.');if(!await this.confirm('Перенести текущую ведомость в другой источник? Это изменит таблицу назначения всех её строк. Проверьте назначение и дубли перед отправкой.'))return;await this.saveDraftState('pending',this.agentRows,{pg42_pending_source:key,pg42_parked:this.agentParked42});this.agentDraftSource42=key;this.renderAgent();}));
        $('pg42CloudSearch').addEventListener('input',()=>{this.cloudPage42=0;this.renderCloudViewer42();});$('pg42CloudViewer').addEventListener('toggle',()=>this.renderCloudViewer42());
        $('pg42CloudPrev').onclick=()=>{this.cloudPage42=Math.max(0,this.cloudPage42-1);this.renderCloudViewer42();};$('pg42CloudNext').onclick=()=>{this.cloudPage42++;this.renderCloudViewer42();};
        const d=$('pg42EditDialog');$('pg42EditCancel').onclick=()=>{if(!this.cloudBusy42)d.close();};d.addEventListener('cancel',e=>{if(this.cloudBusy42)e.preventDefault();});d.addEventListener('close',()=>{this.cloudEdit42=null;});
        $('pg42EditForm').addEventListener('submit',e=>{e.preventDefault();if(!this.cloudEdit42||this.cloudBusy42)return;const ctx=this.cloudEdit42,changes={'Препарат':$('pg42EditDrug').value,'Бонус':$('pg42EditBonus').value,'ФИО':$('pg42EditDoctor').value,'Комментарии':$('pg42EditComments').value};$('pg42EditStatus').textContent='Проверяем исходную строку…';void this.cloudExclusive42(()=>this.saveCloudRow42(ctx,changes)).then(()=>{if(d.open)d.close();}).catch(error=>{if(d.open)$('pg42EditStatus').textContent=error.message;fail(error);});});
        this.renderSavedSheets42();
    },

    async cloudExclusive42(fn){if(this.cloudBusy42||this.agentBusy||this.agentScanInFlight||this.agentPushInFlight||this.agentLoginBusy)throw Error('Дождитесь завершения текущей операции.');this.cloudBusy42=true;this.renderSavedSheets42();try{return await this.agentExclusive(fn);}finally{this.cloudBusy42=false;this.renderSavedSheets42();this.renderCloudViewer42();}},

    draftDetached42(){return Boolean(this.agentRows?.length&&this.agentDraftSource42&&this.agentDraftSource42!==this.agentSourceKey());},

    assertDraftSource42(){if(this.draftDetached42())throw Error('Ведомость принадлежит другому источнику. Восстановите его черновик или явно перенесите строки.');},

    async persistDraft42(rows){this.assertDraftSource42();const owner=rows.length?(this.agentDraftSource42||this.agentSourceKey()):null;if(this.agentParked42?.some(([k,r])=>k===owner&&r.length))throw Error('У этого источника есть отложенная ведомость. Сначала восстановите её.');await this.saveDraftState('pending',rows,{pg42_pending_source:owner,pg42_parked:this.agentParked42||[]});this.agentDraftSource42=owner;},

    async activateDraft42(target){const plan=planDraftSwitch42(this.agentRows,this.agentDraftSource42||this.agentSourceKey(),this.agentParked42||[],target);await this.saveDraftState('pending',plan.rows,{pg42_pending_source:plan.owner,pg42_parked:plan.parked});this.agentRows=plan.rows;this.agentDraftSource42=plan.owner;this.agentParked42=plan.parked;this.clearUndo41();},

    saveSheetDirectory42(){try{localStorage.setItem(SAVED_SHEETS_KEY,JSON.stringify(this.savedSheets42));this.sheetStorageFailed42=false;}catch{this.sheetStorageFailed42=true;}},

    resetSavedAccess42(){this.cloudVerifiedKey42=null;if(!this.savedSheets42)return;this.savedSheets42=this.savedSheets42.map(x=>({...x,accessStatus:'unknown'}));this.saveSheetDirectory42();this.renderSavedSheets42();},

    observeSheet42(target,event,error,details={}){
        if(!this.savedSheets42)return;const old=this.savedSheets42.find(x=>x.id===target.key);
        if(!old&&!['read','write','created'].includes(event)&&sheetAccessAfter42('unknown',event,error)==='unknown')return;
        const next=savedSheetEntry42({spreadsheetId:target.id,sheetName:target.sheet,title:details.title||old?.title||target.id,accessStatus:sheetAccessAfter42(old?.accessStatus,event,error),rowCount:details.rowCount??old?.rowCount??0,updatedAt:Date.now()});if(!next)return;
        this.savedSheets42=[next,...this.savedSheets42.filter(x=>x.id!==next.id)];this.saveSheetDirectory42();this.renderSavedSheets42();
    },

    async handleSheetError42(target,error){
        this.observeSheet42(target,error.uncertainWrite?'write-error':'error',error);
        this.cloudVerifiedKey42=null;
        if(error.httpStatus===401||error.httpStatus===404||(!error.uncertainWrite&&error.permissionDenied)){
            if(this.agentSourceKey()===target.key)this.invalidateAgentRegistry('Доступ к реестру изменился.');
            // Do not show a stale private snapshot on reload after explicit revocation/404.
            const cached=await agentStore('registry');if(cached?.key===target.key)await agentStore('registry',null);
        }
        this.renderCloudViewer42?.();
    },

    renderSavedSheets42(){
        if(!this.sheetManager42Ready||!$('pg42ScannerSelect'))return;
        const busy=Boolean(this.cloudBusy42||this.agentBusy||this.agentLoginBusy||this.agentPushInFlight||this.agentStorageFailed||this.draftGuard?.stale),key=this.agentSourceKey(),selected=this.savedSheets42.find(x=>x.id===key),connected=Boolean(this.googleAgent?.connected);
        $('pg42ScannerSheets').hidden=this.agentMode!=='agent';
        for(const prefix of ['Scanner','Settings']){
            const select=$('pg42'+prefix+'Select'),access=$('pg42'+prefix+'Access'),placeholder=this.agentConnection()==='script'?'Apps Script / CSV — другой источник':selected?'Выберите таблицу':'Текущая таблица ещё не сохранена';
            const optionsKey=JSON.stringify([placeholder,this.savedSheets42.map(x=>[x.id,x.title,x.sheetName,x.accessStatus,x.rowCount])]);
            if(select.dataset.optionsKey!==optionsKey){select.replaceChildren(option('',placeholder));for(const sheet of this.savedSheets42){const status=SHEET_ACCESS42[sheet.accessStatus],mark=status.split(' ')[0],label=`${mark} ${sheet.title} / ${sheet.sheetName} · ${status.slice(mark.length+1)} · ${sheet.rowCount} строк`;select.append(option(sheet.id,label));}select.dataset.optionsKey=optionsKey;}
            if(select.value!==(selected?.id||''))select.value=selected?.id||'';select.disabled=busy;access.dataset.access=selected?.accessStatus||'unknown';access.textContent=(selected?SHEET_ACCESS42[selected.accessStatus]:'⚪ Доступ не проверен')+(selected?.updatedAt?' · '+new Date(selected.updatedAt).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'}):'')+(!connected&&selected?' · нужен вход для проверки':'')+(this.sheetStorageFailed42?' · список не сохранён на устройстве':'');
            $('pg42'+prefix+'Refresh').disabled=busy;$('pg42'+prefix+'Create').disabled=busy;const link=$('pg42'+prefix+'Open');let sheetId;try{if(this.agentConnection()==='google')sheetId=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value).id;}catch{}link.hidden=!sheetId;if(sheetId)link.href=sheetURL42(sheetId);else link.removeAttribute('href');
            const drafts=$('pg42'+prefix+'Drafts'),parked=(this.agentParked42||[]).reduce((n,[,rs])=>n+rs.length,0),detached=this.draftDetached42();drafts.hidden=!parked&&!detached;drafts.textContent=(parked?`Сохранено в отложенных ведомостях: ${parked} строк. При выборе прежней таблицы её черновик восстановится. `:'')+(detached?'Текущая ведомость привязана к другому источнику; отправка блокируется.':'');
        }
        const parkedHere=(this.agentParked42||[]).some(([k,rs])=>k===key&&rs.length);$('pg42RestoreDraft').hidden=!parkedHere&&!this.draftDetached42();$('pg42RestoreDraft').disabled=busy||Boolean(this.agentWriteGuard);$('pg42RebindDraft').hidden=!this.draftDetached42();$('pg42RebindDraft').disabled=busy||Boolean(this.agentWriteGuard);$('pg42ViewerRefresh').disabled=busy;
        for(const id of ['pg42EditSave','pg42EditCancel'])$(id).disabled=busy;
    },

    async selectSavedSheet42(entry,confirmed=false){
        const target=googleSheetTarget(sheetURL42(entry.spreadsheetId),entry.sheetName),current=this.agentSourceKey();
        if(this.agentWriteGuard&&this.agentWriteGuard!==target.key)throw Error('Сначала обновите прежний реестр после неопределённой записи.');
        const switching=target.key!==current||this.draftDetached42()||(this.agentParked42||[]).some(([k])=>k===target.key);
        if(switching){if(!confirmed&&this.agentRows.length&&!await this.confirm(`В текущей ведомости ${this.agentRows.length} неотправленных строк. Сохранить их за исходной таблицей и открыть «${entry.title} / ${target.sheet}»?`))return;await this.activateDraft42(target.key);this.stopCamera();this.clearUndo41();this.cloudPage42=0;$('pg42CloudSearch').value='';$('pg34URL').value=sheetURL42(target.id);$('pg37Sheet').value=target.sheet;$('pg37Connection').value='google';save('pg34_url',$('pg34URL').value);save('pg37_sheet',target.sheet);$('pg37Connection').dispatchEvent(new Event('change'));}
        $('pg42SettingsStatus').textContent='Выбрана таблица «'+entry.title+'».';await this.refreshAgentCloud();$('pg42SettingsStatus').textContent='Реестр «'+entry.title+'» обновлён.';
    },

    async createSavedSheet42(){
        if(this.agentAction==='check'&&this.agentMode==='agent')throw Error('Только проверка: переключитесь в режим записи для создания таблицы.');if(this.agentWriteGuard)throw Error('Сначала обновите прежний реестр после неопределённой записи.');await this.googleAgent.ensureAccess();
        const message='Будет создан новый файл Google Таблиц с вкладкой Лист1 и восьмью заголовками.'+(this.agentRows.length?' Текущие '+this.agentRows.length+' неотправленных строк сохранятся за исходной таблицей.':'');
        const response=this.app.studio?.dialogs?await this.app.studio.dialogs.ask({title:'Создать новую таблицу на Google Диске',message,fields:[{name:'title',label:'Название таблицы',value:'Реестр агента '+new Date().toLocaleDateString('ru-RU')}],submit:'Создать и открыть'}):{title:globalThis.prompt(message,'Реестр агента')};if(!response||response.title==null)return;
        let data;try{data=await this.googleAgent.create(response.title,{onCreated:({target,title})=>{this.observeSheet42(target,'created',null,{title,rowCount:0});$('pg42SettingsStatus').textContent='Файл создан: '+title+'. Записываем заголовки…';}});}catch(e){if(e.createdTarget)this.observeSheet42(e.createdTarget,e.permissionDenied?'write-error':'created',e);throw e;}
        this.observeSheet42(data.target,'write',null,{title:data.title,rowCount:data.rows.length});const entry=this.savedSheets42.find(x=>x.id===data.target.key);await this.selectSavedSheet42(entry,true);$('pg42SettingsStatus').textContent='Создана и подключена таблица «'+data.title+'».';
    },

    canEditCloud42(){const current=this.savedSheets42?.find(x=>x.id===this.agentSourceKey());return Boolean(this.app.studio?.role!=='basic'&&!this.draftGuard?.stale&&this.agentMode==='agent'&&this.agentAction!=='check'&&this.agentConnection()==='google'&&this.agentReady&&this.cloudVerifiedKey42===this.agentSourceKey()&&this.googleAgent?.connected&&current?.accessStatus!=='readonly'&&current?.accessStatus!=='denied'&&!this.agentWriteGuard&&!this.draftDetached42()&&!this.agentStorageFailed&&this.agentCacheKind!=='локальный файл');},

    renderCloudViewer42(){
        const root=$('pg42CloudViewer');if(!this.sheetManager42Ready||!root)return;
        const ready=this.agentReady,rows=ready?this.agentRegistry:(this.cloudEmpty42??=[]),editable=this.canEditCloud42(),busy=Boolean(this.agentBusy||this.cloudBusy42||this.agentLoginBusy||this.agentPushInFlight),source=this.agentSourceKey();
        if(this.cloudSummaryRows42!==rows||this.cloudSummarySource42!==source||!this.cloudSummary42){this.cloudSummaryRows42=rows;this.cloudSummarySource42=source;this.cloudSummary42=summarizeCloudRows42(rows);this.cloudPage42=0;}
        const total=this.cloudSummary42,fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});$('pg42TotalPackages').textContent=ready?fmt(total.packages):'—';$('pg42TotalBonus').textContent=ready?fmt(total.bonus):'—';$('pg42UniquePackages').textContent=ready?fmt(total.unique):'—';
        $('pg42ViewerStatus').textContent=ready?`${agentCacheInfo(this.agentCacheAt,rows.length).text} · ${this.agentCacheKind||'снимок'}. `+(editable?'Редактирование через Google OAuth доступно; права записи подтвердятся при сохранении.':'Просмотр. Для редактирования нужен актуальный Google OAuth, доступ на запись и режим записи.')+(total.invalidBonus?' ⚠ Неверный бонус в '+total.invalidBonus+' строках; эти суммы не учтены.':'')+(total.quantityMismatch?' ⚠ Кол-во отличается от числа номеров в '+total.quantityMismatch+' строках.':''):'Снимок не загружен. Нажмите «Обновить из таблицы».';
        if(!root.open){this.cloudRendered42=null;return;}
        const q=$('pg42CloudSearch').value,renderKey=JSON.stringify([source,ready,editable,busy,this.cloudPage42,q]);if(this.cloudRendered42?.rows===rows&&this.cloudRendered42.key===renderKey)return;this.cloudRendered42={rows,key:renderKey};
        const totals=$('pg42AgentTotals');totals.replaceChildren();for(const a of total.agents){const item=el('div');item.className='pg42-agent-total';item.append(el('strong',a.name),el('span',`${fmt(a.packages)} шт. · ${fmt(a.bonus)} ₽`));totals.append(item);}
        const filtered=filterCloudRows42(rows,q,this.agentMap),size=25,pages=Math.max(1,Math.ceil(filtered.length/size));this.cloudPage42=Math.max(0,Math.min(this.cloudPage42||0,pages-1));const offset=this.cloudPage42*size,body=$('pg42CloudRows');body.replaceChildren();
        const cell=(label,value)=>{const td=el('td',value);td.dataset.label=label;return td;};
        for(const r of filtered.slice(offset,offset+size)){const tr=el('tr');tr.append(cell('Строка',r._sourceRow??'—'));for(const k of AGENT_COLUMNS)tr.append(cell(k,display(r[k])));const td=cell('Действия',''),b=el('button','✎ Изменить');b.type='button';b.disabled=!editable||busy||!Number.isSafeInteger(r._sourceRow);b.title=b.disabled?'Для редактирования обновите реестр через Google и проверьте доступ.':'Изменить строку '+r._sourceRow;b.onclick=()=>this.openCloudEdit42(r);td.append(b);tr.append(td);body.append(tr);}
        if(!filtered.length){const tr=el('tr'),td=el('td',ready?'Нет подходящих записей.':'Сначала загрузите реестр.');td.colSpan=10;tr.append(td);body.append(tr);}$('pg42CloudPage').textContent=filtered.length?`${offset+1}–${Math.min(offset+size,filtered.length)} из ${filtered.length} · стр. ${this.cloudPage42+1}/${pages}`:'Нет записей';$('pg42CloudPrev').disabled=this.cloudPage42===0;$('pg42CloudNext').disabled=this.cloudPage42>=pages-1;
    },

    openCloudEdit42(row){if(!this.canEditCloud42()||this.agentBusy||this.cloudBusy42)return;this.stopCamera();this.cloudEdit42={row:structuredClone(row),key:this.agentSourceKey(),revision:this.agentSourceRevision,session:this.googleAgent.sessionVersion};$('pg42EditIdentity').textContent=`Строка ${row._sourceRow} · Номер ${row['Номер']} · Агент ${row['Агент']} · ${row['Дата']}`;$('pg42EditDrug').value=row['Препарат']??'';$('pg42EditBonus').value=row['Бонус']??'';$('pg42EditDoctor').value=row['ФИО']??'';$('pg42EditComments').value=row['Комментарии']??'';$('pg42EditStatus').textContent='';$('pg42EditDialog').showModal();},

    async saveCloudRow42(ctx,changes){
        if(!this.canEditCloud42()||ctx.key!==this.agentSourceKey()||ctx.revision!==this.agentSourceRevision||(ctx.session!==undefined&&ctx.session!==this.googleAgent.sessionVersion))throw Error('Источник или доступ изменён. Закройте редактор и обновите реестр.');
        const target=googleSheetTarget($('pg34URL').value,$('pg37Sheet').value);let result;
        try{result=await this.googleAgent.updateAgentRow(target,ctx.row,changes,{beforeWrite:()=>{if(!this.canEditCloud42()||ctx.key!==this.agentSourceKey()||ctx.revision!==this.agentSourceRevision||(ctx.session!==undefined&&ctx.session!==this.googleAgent.sessionVersion))throw Error('Источник или доступ изменён.');return this.markAgentWrite(ctx.key);}});}catch(e){await this.handleSheetError42(target,e);throw e;}
        if(result.changed)this.observeSheet42(target,'write',null,{rowCount:result.rows?.length});if(result.rows){await this.installAgentRegistry(result.rows,ctx.key);this.cloudVerifiedKey42=ctx.key;if(result.changed){await this.saveDraftState('pg38_uncertain',null);this.agentWriteGuard=null;}this.renderAgent();}else{this.invalidateAgentRegistry('Изменение подтверждено, но снимок не обновлён.');}
        this.agentStatus(result.refreshError?'Изменение сохранено. Обновите реестр: '+result.refreshError:result.changed?'Облачная строка обновлена.':'Изменений нет.',Boolean(result.refreshError));
    }
};
