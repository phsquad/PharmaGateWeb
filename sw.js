/**
 * sw.js - Service Worker для 100% автономной работы PWA без интернета.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

const CACHE_NAME = 'pharmagate-pwa-v2026.3.8';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.json',
    './css/tabulator_custom.css',
    './css/webos_theme.css',
    './css/os_themes.css',
    './css/tailwind.built.css',
    './css/vendor/tabulator_midnight.min.css',
    './js/app.js',
    './js/services/demo_tour_service.js',
    './js/engine/window_engine.js',
    './js/ui/desktop_ux.js',
    './js/services/session_vault.js',
    './js/engine/adaptive_brain.js',
    './js/engine/edge_case_guard.js',
    './js/ui/resilience_panel.js',
    './js/engine/studio_bus.js',
    './js/engine/csv_engine.js',
    './js/services/vfs_manager.js',
    './js/domain/studio_file_classifier.js',
    './js/ui/studio_dialogs.js',
    './js/ui/studio_shell.js',
    './js/domain/scanner_engine.js',
    './js/data/ru_pharma_catalog.js',
    './js/domain/scanner_registry.js',
    './js/services/scanner_online.js',
    './js/engine/scanner_camera.js',
    './js/services/scanner_catalog.js',
    './js/services/phone_terminal_bridge.js',
    './js/services/print_forms_service.js',
    './js/services/webos_module5.js',
    './js/ui/scanner_controller.js',
    './js/domain/action_inspector_engine.js',
    './js/domain/advisor_engine.js',
    './js/domain/column_presets.js',
    './js/domain/commercial_guard.js',
    './js/domain/flk_engine.js',
    './js/domain/formats/format_registry.js',
    './js/domain/formats/nakl_format.js',
    './js/domain/formats/otkaz_format.js',
    './js/domain/formats/price_format.js',
    './js/domain/fuzzy_column_matcher.js',
    './js/domain/jnvlp_regions.js',
    './js/domain/knowledge_base_data.js',
    './js/domain/models.js',
    './js/domain/editor_tools.js',
    './js/domain/network_profiles.js',
    './js/domain/pharma_vocab.js',
    './js/engine/app_config.js',
    './js/engine/date_engine.js',
    './js/engine/dbf_doctor_engine.js',
    './js/engine/dbf_engine.js',
    './js/engine/history_manager.js',
    './js/engine/pharma_math.js',
    './js/engine/pipeline_sanitizers.js',
    './js/engine/shortcut_manager.js',
    './js/engine/subsystem_kernel.js',
    './js/engine/text_engine.js',
    './js/services/access_wasm_driver.js',
    './js/services/access_transfer.js',
    './js/vendor/access_reader.bundle.js',
    './js/vendor/mdb-reader.standalone.js',
    './js/vendor/buffer.standalone.js',
    './js/vendor/zxing.standalone.js',
    './js/vendor/zxing-library.standalone.js',
    './js/workers/access_worker.js',
    './js/services/cross_platform_hub.js',
    './js/services/export_service.js',
    './js/services/guide_service.js',
    './js/services/reconciler_service.js',
    './js/services/session_cache.js',
    './js/services/sqlite_wasm_service.js',
    './js/services/universal_importer.js',
    './js/services/upd_xml_importer.js',
    './js/ui/column_mapper_modal.js',
    './js/ui/context_menu.js',
    './js/ui/grid_controller.js',
    './js/vendor/tabulator.min.js',
    './js/vendor/xlsx.full.min.js',
    './js/vendor/pako.min.js',
    './js/vendor/sql-wasm.js',
    './js/vendor/sql-wasm.wasm',
    './js/workers/import_worker.js',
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
                keys.filter(key => key.startsWith('pharmagate-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key))
            );
        }).then(() => self.clients.claim())
    );
});

// Стратегия Network-First: при наличии интернета всегда берём свежий код и обновляем кэш,
// а при отсутствии сети отдаём сохранённую копию.
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    const requestUrl = new URL(event.request.url);
    const isSameOrigin = requestUrl.origin === self.location.origin;
    if (!isSameOrigin) return; // Public data is cached by PharmaScan in IndexedDB only.
    // Never persist a legacy provisioning URL containing the token in CacheStorage.
    const secretNavigation = event.request.mode === 'navigate' && requestUrl.searchParams.has('token');
    if (secretNavigation) requestUrl.searchParams.delete('token');
    const networkFetch = secretNavigation
        ? fetch(requestUrl.href, { cache: 'no-cache', credentials: 'same-origin', referrerPolicy: 'no-referrer' })
        : fetch(event.request, { cache: 'no-cache' });

    event.respondWith(
        networkFetch
            .then(networkResponse => {
                if (!secretNavigation && networkResponse && networkResponse.status === 200) {
                    const responseClone = networkResponse.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
                }
                return networkResponse;
            })
            .catch(() => {
                return caches.match(secretNavigation ? './index.html' : event.request).then(cachedResponse => {
                    if (cachedResponse) return cachedResponse;
                    if (event.request.mode === 'navigate') {
                        return caches.match('./index.html');
                    }
                    return Response.error();
                });
            })
    );
});
