/**
 * sw.js - Service Worker для 100% автономной работы PWA без интернета.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

const CACHE_NAME = 'pharmagate-pwa-v2026.2.11';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.json',
    './css/tabulator_custom.css',
    './css/webos_theme.css',
    './css/tailwind.built.css',
    './css/vendor/tabulator_midnight.min.css',
    './js/app.js',
    './js/engine/app_config.js',
    './js/engine/history_manager.js',
    './js/engine/shortcut_manager.js',
    './js/engine/dbf_engine.js',
    './js/engine/date_engine.js',
    './js/engine/pharma_math.js',
    './js/engine/text_engine.js',
    './js/engine/pipeline_sanitizers.js',
    './js/domain/models.js',
    './js/domain/network_profiles.js',
    './js/domain/formats/format_registry.js',
    './js/domain/formats/nakl_format.js',
    './js/domain/formats/price_format.js',
    './js/domain/flk_engine.js',
    './js/domain/commercial_guard.js',
    './js/domain/pharma_vocab.js',
    './js/services/universal_importer.js',
    './js/services/upd_xml_importer.js',
    './js/services/access_wasm_driver.js',
    './js/workers/import_worker.js',
    './js/services/reconciler_service.js',
    './js/services/export_service.js',
    './js/ui/grid_controller.js',
    './js/ui/context_menu.js',
    './js/ui/column_mapper_modal.js',
    './js/vendor/tabulator.min.js',
    './js/vendor/xlsx.full.min.js',
    './js/vendor/pako.min.js',
    './js/vendor/sql-wasm.js',
    './js/vendor/sql-wasm.wasm',
    './js/domain/formats/format_registry.js',
    './js/domain/formats/nakl_format.js',
    './js/domain/formats/price_format.js',
    './js/domain/formats/otkaz_format.js',
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(async cache => {
            console.log('[PWA] Кэширование модулей для автономной работы...');
            await Promise.allSettled(
                ASSETS_TO_CACHE.map(url => cache.add(url).catch(err => console.warn(`[PWA] Пропущен кэш ${url}:`, err)))
            );
        }).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys => {
            return Promise.all(
                keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
            );
        }).then(() => self.clients.claim())
    );
});

// Стратегия Network-First: при наличии интернета всегда берём свежий код и обновляем кэш,
// а при отсутствии сети отдаём сохранённую копию.
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    event.respondWith(
        fetch(event.request)
            .then(networkResponse => {
                if (networkResponse && networkResponse.status === 200) {
                    const responseClone = networkResponse.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
                }
                return networkResponse;
            })
            .catch(() => {
                return caches.match(event.request).then(cachedResponse => {
                    if (cachedResponse) return cachedResponse;
                    if (event.request.mode === 'navigate') {
                        return caches.match('./index.html');
                    }
                });
            })
    );
});
