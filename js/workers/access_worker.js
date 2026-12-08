import { inspectAccessDatabase, readAccessTable } from '../services/access_wasm_driver.js';
self.onmessage = async ({ data }) => {
    const { action, buffer, tableName } = data;
    try {
        if (!['inspect', 'read'].includes(action)) throw new Error('Неизвестная операция Access');
        const value = action === 'inspect' ? await inspectAccessDatabase(buffer) : await readAccessTable(buffer, tableName);
        self.postMessage({ ok: true, value });
    } catch (error) { self.postMessage({ ok: false, code: error.code, message: error.message }); }
};
