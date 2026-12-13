import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(import.meta.url);
const root = path.dirname(entry);
const noStore = 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0';

export function createDevApp() {
    const app = express();
    app.use((req, res, next) => {
        res.setHeader('Cache-Control', noStore);
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Surrogate-Control', 'no-store');
        next();
    });
    app.use(express.static(root, {
        etag: false,
        maxAge: 0,
        cacheControl: false,
        setHeaders: (res, filePath) => {
            if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
            if (filePath.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        }
    }));
    app.use((req, res) => {
        let pathname;
        try { pathname = decodeURIComponent(req.path); }
        catch { return res.status(400).type('text').send('Invalid path'); }
        if (/\.(?:js|css|wasm|json)$/i.test(pathname))
            return res.status(404).type('text').send('Static file not found');
        return res.sendFile(path.join(root, 'index.html'));
    });
    return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === entry) {
    const port = 3000;
    const host = '0.0.0.0';
    createDevApp().listen(port, host, () => {
        console.log(`[PharmaGate] Server listening on http://${host}:${port}`);
    });
}
