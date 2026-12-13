import { UniversalImporter } from "./services/universal_importer.js";
import { WebDBFEngine } from "./engine/dbf_engine.js";
import { ReconcilerService } from "./services/reconciler_service.js";
import { SQLiteWasmService } from "./services/sqlite_wasm_service.js";

export const reconcileActions = {
    _bindReconciliation() {
        const input = document.getElementById('orderFileInput');
        document.getElementById('btnLoadOrderFile')?.addEventListener('click', () => input?.click());
        input?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                try {
                    if(this.studio){await this.studio.routeFile(file,{preferred:"order"});return;}
                    const rep = await UniversalImporter.importFile(file, file.name, null, { order:true });
                    await this._calculateReconciliation(rep.mappedRecords, this.scannerReconciliationRows || this.records);
                    this.orderRecords = rep.mappedRecords;
                    await this._runReconciliation();
                } catch (error) { this._showToast(`❌ Заказ: ${error.message}`); }
                finally { input.value = ''; }
            }
        });

        document.getElementById('btnRefreshReconcile')?.addEventListener('click', async () => { try { await this._runReconciliation(false); } catch (error) { this._showToast(`❌ Сверка: ${error.message}`); } });
        document.getElementById('btnSaveOtkazDbf')?.addEventListener('click', async () => {
            try {
                if (!this.orderRecords?.length) return;
                const report = await this._runReconciliation(false);
                if (!report?.otkazRecords.length) return this._showToast('Нет недопоставок для выгрузки');
                const buf = ReconcilerService.saveOtkazDBF(report.otkazRecords);
                await this.studio?.archiveExport("otkaz.dbf",new Blob([buf],{type:"application/x-dbf"}),{type:"otkaz",route:"otkaz",rows:report.otkazRecords.length});
                WebDBFEngine.downloadAsFile(buf, "otkaz.dbf");
                this._showToast("💾 Файл дефектуры otkaz.dbf успешно скачан!");
            } catch (error) { this._showToast(`❌ Дефектура: ${error.message}`); }
        });

        document.getElementById('btnSaveReconcileActExcel')?.addEventListener('click', async () => {
            try { if (this.orderRecords?.length) await this._runReconciliation(false); }
            catch (error) { this._showToast(`❌ Сверка: ${error.message}`); return; }
            if (this.currentReconciliation?.discrepancies?.length > 0) {
                const wsData = [
                    ["АКТ РАСХОЖДЕНИЙ И ДЕФЕКТУРНАЯ ВЕДОМОСТЬ"],
                    [`Дата формирования: ${new Date().toLocaleDateString('ru-RU')}`],
                    [`Закрыто позиций: ${this.currentReconciliation.fulfillmentRatePercent}% · По количеству: ${this.currentReconciliation.unitRatePercent}%`],
                    [],
                    ["№", "Статус", "Артикул", "Наименование", "Заказано", "Привезено", "Разница", "Описание инцидента"]
                ];

                this.currentReconciliation.discrepancies.forEach((d, idx) => {
                    wsData.push([idx + 1, d.badge, d.code, d.name, d.ordered, d.delivered, d.difference, d.message]);
                });

                const ws = window.XLSX.utils.aoa_to_sheet(wsData);
                const wb = window.XLSX.utils.book_new();
                window.XLSX.utils.book_append_sheet(wb, ws, "Акт расхождений");
                if(this.studio) await this.studio.archiveWorkbook(wb,"Акт_расхождений_поставки.xlsx",{type:"print",rows:this.currentReconciliation.discrepancies.length});
                window.XLSX.writeFile(wb, "Акт_расхождений_поставки.xlsx");
                this._showToast("📄 Акт расхождений сохранен в Excel!");
            }
        });
    },

    _calculateReconciliation(order, delivery) {
        if (order.length + delivery.length < 4000 || typeof Worker !== 'function')
            return ReconcilerService.reconcile(order, delivery);
        return this._runDocumentWorker('RECONCILE', { order, delivery }, 45000);
    },

    _runReconciliation(log = true) {
        if (!this.orderRecords || this.orderRecords.length === 0) return this._showToast("⚠️ Загрузите файл заказа!");

        if(this.studio&&this.scannerReconciliationRows){try{this.scannerReconciliationRows=this.scanner.productionRows();}catch(e){this.currentReconciliation=null;this.studio.invalidateReconcile('Сканкод: '+e.message);throw e;}}
        const deliveryRows = this.scannerReconciliationRows || this.records;
        const order = this.orderRecords;
        const editor = this.records;
        const useScanner = Boolean(this.scannerReconciliationRows);
        const versions = this.studioBus?.getState();
        const calculated = this._calculateReconciliation(order, deliveryRows);
        const render = report => {
            const current = this.studioBus?.getState();
            if (this.orderRecords !== order || this.records !== editor ||
                Boolean(this.scannerReconciliationRows) !== useScanner ||
                versions?.[useScanner ? 'scanner' : 'editor'].revision !== current?.[useScanner ? 'scanner' : 'editor'].revision)
                throw Error('Данные изменились во время сверки. Запустите её повторно.');
            return this._renderReconciliation(report, deliveryRows, log);
        };
        return calculated instanceof Promise ? calculated.then(render) : render(calculated);
    },

    _renderReconciliation(rep, deliveryRows, log) {
        this.currentReconciliation = rep;
        this.studio?.reconciled(rep);

        const rateEl = document.getElementById('recFulfillmentRate');
        const refusedEl = document.getElementById('recTotalRefusedSum');
        if (rateEl) rateEl.innerText = `${rep.fulfillmentRatePercent}%`;
        const units = document.querySelector('[data-unit-rate]');
        if (units) units.textContent = rep.orderedUnits ? `${rep.unitRatePercent.toLocaleString('ru-RU')}% (${rep.fulfilledUnits} из ${rep.orderedUnits})` : '—';
        if (refusedEl) refusedEl.innerText = `${rep.totalRefusedSum.toFixed(2)} ₽`;

        const btnOtkaz = document.getElementById('btnSaveOtkazDbf');
        const btnAct = document.getElementById('btnSaveReconcileActExcel');

        if (btnOtkaz) btnOtkaz.disabled = rep.otkazRecords.length === 0;
        if (btnAct) btnAct.disabled = rep.discrepancies.length === 0;

        const cols = [
            { title: "Статус", field: "badge", width: 240, formatter: c => {
                const label = c.getValue(); const badge = document.createElement('span'); badge.className = 'm4-badge';
                badge.dataset.tone = label === 'Недостача' ? 'red' : label === 'Излишек' ? 'blue' : 'yellow';
                const icon=document.createElement('span');icon.setAttribute('aria-hidden','true');
                icon.textContent=c.getRow().getData().severity==='CRITICAL'?'⛔ ':'⚠ ';
                badge.append(icon,label);return badge;
            } },
            { title: "Артикул", field: "code", width: 110, hozAlign: "center", formatter: 'plaintext' },
            { title: "Наименование", field: "name", width: 220, formatter: 'plaintext' },
            { title: "Заказано", field: "ordered", width: 100, hozAlign: 'right', sorter:'number' },
            { title: "Привезено", field: "delivered", width: 100, hozAlign: 'right', sorter:'number' },
            { title: "Разница", field: "difference", width: 100, hozAlign: 'right', sorter:'number', formatter: c => {
                const value = Number(c.getValue()); const badge = document.createElement('span'); badge.className = 'm4-badge'; badge.dataset.tone = value < 0 ? 'red' : value > 0 ? 'blue' : 'green'; badge.textContent = (value > 0 ? '+' : '') + value; return badge;
            } },
            { title: "Описание расхождения", field: "message", width: 450, formatter: 'plaintext' }
        ];

        if (!this.reconcilerGrid) {
            this.reconcilerGrid = new window.Tabulator("#reconcilerGridContainer", { data: rep.discrepancies, columns: cols, layout: "fitDataFill", height: "100%" });
        } else {
            this.reconcilerGrid.setColumns(cols);
            this.reconcilerGrid.setData(rep.discrepancies);
        }

        if (log) this._showToast(`⚖️ Сверка завершена: ${rep.fulfillmentRatePercent}% позиций · ${rep.unitRatePercent}% по количеству, ${rep.discrepancies.length} расхождений`);
        if (log && rep.otkazRecords.length > 0) {
            return SQLiteWasmService.logDefectura(rep.otkazRecords, deliveryRows[0]?.NDOC || '1').then(
                ({ persisted }) => {
                    if (!persisted) this._showToast('Журнал дефектуры доступен только в памяти.');
                    return rep;
                },
                error => {
                    this._showToast('Журнал дефектуры: ' + error.message);
                    return rep;
                }
            );
        }
        return rep;
    }
};
