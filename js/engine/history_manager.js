/**
 * js/engine/history_manager.js - Движок Delta-истории (O(1) Undo / Redo).
 * 
 * Исключает блокировку основного потока и утечки памяти от JSON.stringify(records)
 * на накладных объёмом 50 000+ строк. Хранит только атомарные дельты и разреженные патчи.
 * 
 * Developed by Alexander Talents Agency
 */

export class HistoryManager {
    constructor(maxDepth = 50) {
        this.maxDepth = maxDepth;
        this.undoStack = [];
        this.redoStack = [];
    }

    clear() {
        this.undoStack = [];
        this.redoStack = [];
    }

    get depth() {
        return this.undoStack.length;
    }

    canUndo() {
        return this.undoStack.length > 0;
    }

    canRedo() {
        return this.redoStack.length > 0;
    }

    /**
     * Записывает готовый патч (ROW_PATCH, ROWS_ADD, ROWS_DELETE)
     */
    pushPatch(patch, clearRedo = true) {
        if (!patch) return;
        this.undoStack.push(patch);
        if (this.undoStack.length > this.maxDepth) {
            this.undoStack.shift();
        }
        if (clearRedo) {
            this.redoStack = [];
        }
    }

    /**
     * Вычисляет разреженный дифф для массовых операций (Авто-Ремонт, 1-Click Fix, Инспектор).
     * Сравнивает поля построчно за ~5мс на 50k строках и сохраняет ТОЛЬКО изменённые поля.
     */
    pushBatchDiff(oldRecords, newRecords, label = 'Массовое изменение') {
        if (!Array.isArray(oldRecords) || !Array.isArray(newRecords)) return;

        // Если изменилась длина массива (редко при массовом ремонте), сохраняем компактный снимок
        if (oldRecords.length !== newRecords.length) {
            this.pushPatch({
                type: 'REPLACE_ALL',
                label,
                before: oldRecords.map(r => ({ ...r })),
                after: newRecords.map(r => ({ ...r }))
            });
            return;
        }

        const diffs = [];
        for (let i = 0; i < oldRecords.length; i++) {
            const oldR = oldRecords[i];
            const newR = newRecords[i];
            if (oldR === newR) continue;

            let hasChanges = false;
            const oldFields = {};
            const newFields = {};

            const keys = new Set([...Object.keys(oldR), ...Object.keys(newR)]);
            for (const key of keys) {
                if (oldR[key] !== newR[key]) {
                    oldFields[key] = oldR[key];
                    newFields[key] = newR[key];
                    hasChanges = true;
                }
            }

            if (hasChanges) {
                diffs.push({ index: i, oldFields, newFields });
            }
        }

        if (diffs.length > 0) {
            this.pushPatch({
                type: 'BATCH_DIFF',
                label,
                diffs
            });
        }
    }

    /**
     * Откат последнего действия
     * @param {Array<Object>} currentRecords
     * @returns {{ records: Array<Object>, patch: Object } | null}
     */
    undo(currentRecords) {
        if (!this.canUndo()) return null;
        const patch = this.undoStack.pop();
        this.redoStack.push(patch);

        const nextRecords = this._applyPatch(currentRecords, patch, 'undo');
        return { records: nextRecords, patch };
    }

    /**
     * Повтор отменённого действия
     * @param {Array<Object>} currentRecords
     * @returns {{ records: Array<Object>, patch: Object } | null}
     */
    redo(currentRecords) {
        if (!this.canRedo()) return null;
        const patch = this.redoStack.pop();
        this.undoStack.push(patch);

        const nextRecords = this._applyPatch(currentRecords, patch, 'redo');
        return { records: nextRecords, patch };
    }

    _applyPatch(records, patch, direction) {
        const isUndo = direction === 'undo';
        const out = records;

        switch (patch.type) {
            case 'ROW_PATCH': {
                const target = isUndo ? patch.before : patch.after;
                if (patch.index >= 0 && patch.index < out.length) {
                    out[patch.index] = { ...target };
                }
                return out;
            }

            case 'ROWS_ADD': {
                if (isUndo) {
                    out.splice(patch.index, patch.rows.length);
                } else {
                    const cloned = patch.rows.map(r => ({ ...r }));
                    out.splice(patch.index, 0, ...cloned);
                }
                return out;
            }

            case 'ROWS_DELETE': {
                if (isUndo) {
                    // Восстанавливаем в порядке возрастания индексов
                    const sorted = [...patch.items].sort((a, b) => a.index - b.index);
                    for (const item of sorted) {
                        out.splice(item.index, 0, { ...item.row });
                    }
                } else {
                    // Удаляем в порядке убывания индексов, чтобы не сбились смещения
                    const sorted = [...patch.items].sort((a, b) => b.index - a.index);
                    for (const item of sorted) {
                        out.splice(item.index, 1);
                    }
                }
                return out;
            }

            case 'BATCH_DIFF': {
                for (const d of patch.diffs) {
                    if (d.index >= 0 && d.index < out.length) {
                        const fieldsToApply = isUndo ? d.oldFields : d.newFields;
                        out[d.index] = { ...out[d.index], ...fieldsToApply };
                    }
                }
                return out;
            }

            case 'REPLACE_ALL': {
                const source = isUndo ? patch.before : patch.after;
                return source.map(r => ({ ...r }));
            }

            default:
                return out;
        }
    }
}