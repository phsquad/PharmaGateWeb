import { decimal, vatRate, expiryDate } from '../../engine/edge_case_guard.js';
/**
 * js/domain/formats/nakl_format.js - Драйвер приходной накладной (EDI, ФЛК, ТОРГ-12, УПД).
 * Developed by Alexander Talents Agency
 */

import { DateEngine } from '../../engine/date_engine.js';
import { PharmaMath } from '../../engine/pharma_math.js';
import { EncodingGuard } from '../../engine/text_engine.js';
import { getNaklSchema } from '../models.js';
import { FLKEngine } from '../flk_engine.js';
import { CommercialGuard } from '../commercial_guard.js';

export const NaklFormatDriver = {
    id: 'nakl',
    title: 'Редактор Накладной — PharmaGate EDI Grid',
    badgeText: 'Накладная · EDI',
    defaultFileName: 'Накладная_№407.dbf',
    defaultEncoding: 'cp866',
    enableFlk: true,
    enableTotals: true,

    detect(fieldNames) {
        if (!Array.isArray(fieldNames) || fieldNames.length === 0) return true;
        const set = new Set(fieldNames.map(f => String(f).trim().toUpperCase()));
        return set.has('NDOC') || set.has('SUMSTR') || set.has('PODRCD') || set.has('BILLNUM');
    },

    getSchema() {
        return getNaklSchema();
    },

    normalizeRecord(r, schema) {
        return { ...r };
    },

    serializeForDbf(records, schema) {
        return records;
    },

    onCellEdit(cell, rowData, schema) {
        const fieldName = cell.getField().toUpperCase();
        let rawVal = cell.getValue();
        const fieldRule = schema?.fields?.find(f => f.name.toUpperCase() === fieldName);
        const rules = FLKEngine.getActiveRules();

        if (fieldRule) {
            if (['N', 'F'].includes(fieldRule.type)) {
                const n=fieldName==='NDS'?vatRate(rawVal):decimal(rawVal);rowData[fieldName]=Number.isFinite(n)?n:rawVal??null;
            } else if (fieldRule.type === 'D') {
                rowData[fieldName] = (expiryDate(rawVal)||(rawVal??null));
            } else if (fieldRule.type === 'C') {
                if (fieldName === 'CODEPST') {
                    rowData[fieldName]=String(rawVal??'').trim();
                } else if (['EAN13', 'GTIN'].includes(fieldName)) {
                    rowData[fieldName] = EncodingGuard.sanitizeBarcode(rawVal);
                } else if (fieldName === 'SER') {
                    rowData[fieldName]=String(rawVal??'');
                } else {
                    rowData[fieldName] = EncodingGuard.sanitizeText366(String(rawVal || ''));
                }
            }
        }

        // Автобалансировка сумм и ставок НДС
        if (rules.chkAutoMath && ['QNT', 'PRICE2', 'PRICE2N', 'NDS'].includes(fieldName)) {
            const qnt = decimal(rowData.QNT);
            let p2 = decimal(rowData.PRICE2);
            let p2n = decimal(rowData.PRICE2N);
            if (!(qnt > 0) || !Number.isFinite(qnt)) return rowData;
            const ndsRaw = rowData.NDS;

            const parsedNds = vatRate(ndsRaw);
            if(!Number.isFinite(parsedNds))return rowData;
            let nds = parsedNds;
            if (fieldName!=='NDS' && rules.chkZeroVat && p2 > 0 && Number.isFinite(p2n) && Math.abs(p2 - p2n) < 0.01) nds = 0;

            if (fieldName === 'PRICE2N' && p2n > 0) {
                const ndsRate = 1.0 + (nds / 100.0);
                p2 = PharmaMath.roundMoney(p2n * ndsRate);
                rowData.PRICE2 = p2;
            }

            if (Number.isFinite(p2) && p2 > 0) {
                const fin = PharmaMath.calculateLine(qnt, p2, nds);
                rowData.PRICE2N = fin.price2n;
                rowData.SUMSTR = fin.sumstr;
                rowData.SUMSNDS = fin.sumsnds;
                rowData.NDS = nds;
            }
        }

        return rowData;
    },

    computeSummary(records, issues = []) {
        const count = records.length;
        const totalSum = records.reduce((acc, r) => acc + PharmaMath.cleanDecimal(r.SUMSTR, 0), 0);
        const readiness = FLKEngine.calculateReadinessScore(issues, count);

        const badgeClass = readiness.score >= 90
            ? 'text-emerald-400 font-bold'
            : (readiness.score >= 50 ? 'text-amber-400 font-bold' : 'text-red-400 font-bold');

        const gadgetBadgeClass = readiness.score >= 90
            ? 'px-2 py-0.5 rounded font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-800'
            : (readiness.score >= 50
                ? 'px-2 py-0.5 rounded font-mono font-bold bg-amber-950 text-amber-300 border border-amber-800'
                : 'px-2 py-0.5 rounded font-mono font-bold bg-red-950 text-red-300 border border-red-800');

        return {
            totalSum,
            count,
            readinessPercent: `${readiness.score}%`,
            statusText: readiness.statusText,
            progressBarWidth: `${readiness.score}%`,
            progressColorClass: readiness.score >= 90 ? 'bg-emerald-500' : (readiness.score >= 50 ? 'bg-amber-500' : 'bg-red-500'),
            hudBadgeText: `${readiness.score}% ${readiness.statusText}`,
            hudBadgeClass: badgeClass,
            gadgetStatusClass: gadgetBadgeClass
        };
    },

    getColumnDefinitions(schema, issuesMap, getIssueForCell) {
        const cols = [
            { title: '#', formatter: 'rownum', hozAlign: 'center', width: 45, headerSort: false, frozen: true, resizable: false }
        ];

        schema.fields.forEach(f => {
            const fieldKey = f.name.toUpperCase();
            const isNumeric = ['N', 'F'].includes(f.type);
            const isDate = f.type === 'D';
            const isLogical = f.type === 'L';

            let colWidth = 120;
            if (['NAME', 'FIRM', 'SERTIF'].includes(fieldKey)) colWidth = 240;
            else if (['CODEPST', 'EAN13', 'GTIN', 'SER', 'SUBJID'].includes(fieldKey)) colWidth = 140;
            else if (['QNT', 'PRICE1', 'PRICE2', 'PRICE2N', 'SUMSTR', 'SUMSNDS', 'REGPRC', 'NDS'].includes(fieldKey)) colWidth = 110;
            else if (['DATEDOC', 'GDATE', 'DATEMADE', 'BILLDT', 'DATEZ', 'SERTDATE', 'PAYDATE'].includes(fieldKey)) colWidth = 105;

            let align = 'left';
            if (isNumeric) align = 'right';
            else if (isDate || isLogical || ['CODEPST', 'EAN13', 'GTIN', 'SER', 'NDOC', 'BILLNUM', 'NUMZ', 'PODRCD', 'NUMGTD'].includes(fieldKey)) align = 'center';

            cols.push({
                title: f.userName || f.name,
                field: fieldKey,
                editor: 'input',
                width: colWidth,
                hozAlign: align,
                headerSort: true,
                formatter: (cell) => {
                    let rowIdx = null;
                    try {
                        const row = cell.getRow();
                        rowIdx = (row && typeof row.getPosition === 'function') ? row.getPosition() : null;
                    } catch (e) {}
                    const val = cell.getValue();
                    const el = cell.getElement();
                    const issueKey = rowIdx !== null ? `${rowIdx}_${fieldKey}` : null;
                    const issue = typeof getIssueForCell === 'function'
                        ? getIssueForCell(cell.getRow(), fieldKey)
                        : ((issuesMap && issueKey) ? issuesMap.get(issueKey) : null);

                    if (el) {
                        el.classList.remove('flk-critical', 'flk-warning', 'flk-info');
                        if (issue) {
                            if (issue.severity === 'CRITICAL') el.classList.add('flk-critical');
                            else if (issue.severity === 'WARNING') el.classList.add('flk-warning');
                            else el.classList.add('flk-info');
                            el.title = `[${issue.severity}] ${issue.userText}`;
                        } else {
                            el.title = `${f.userName || f.name} (${fieldKey})`;
                        }
                    }

                    if (isDate) return DateEngine.formatForUI(val);
                    if (isNumeric) {
                        if (val !== null && val !== undefined && String(val).trim() !== '') {
                            const num = parseFloat(val);
                            if (isNaN(num)) return '';
                            return f.decimal > 0 ? num.toFixed(f.decimal) : String(Math.round(num));
                        }
                        return '';
                    }
                    if (isLogical) return val ? 'Да' : 'Нет';
                    return val !== null && val !== undefined ? String(val) : '';
                }
            });
        });

        return cols;
    }
};
