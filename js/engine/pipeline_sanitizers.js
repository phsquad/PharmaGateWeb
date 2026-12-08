/**
 * js/engine/pipeline_sanitizers.js - Пакетная очистка строк и детектор призраков Excel.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

import { EncodingGuard } from './text_engine.js';
import { DateEngine } from './date_engine.js';
import { PharmaMath } from './pharma_math.js';

export class PipelineSanitizers {
    static isGhostRow(row) {
        if (!row || typeof row !== 'object') return true;

        // A nonstandard supplier header may have no known name/code synonym.
        // Only truly empty rows can be dropped before the manual mapper.
        return !Object.entries(row).some(([k,v])=>k&&v!==null&&v!==undefined&&(typeof v!=='string'||v.replace(/[\s\u200b\ufeff]/g,'')!==''));
    }

    static sanitizeRow(row) {
        const cleaned = {};
        for (const [k, v] of Object.entries(row)) {
            if (!k) continue;
            const cleanKey = k.trim().toUpperCase().replace(/[\s.-]/g, '_');
            cleaned[cleanKey] = v;
        }
        return cleaned;
    }

    static cleanBatch(records,{preserveHeaders=false}={}) {
        const cleaned = [];
        let ghostsCount = 0;

        for (const r of records) {
            if (this.isGhostRow(r)) {
                ghostsCount++;
                continue;
            }
            cleaned.push(preserveHeaders?{...r}:this.sanitizeRow(r));
        }
        return { records: cleaned, ghostsCount };
    }
}
