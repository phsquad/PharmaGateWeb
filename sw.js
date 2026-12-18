/**
 * sw.js - Service Worker для 100% автономной работы PWA без интернета.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

const CACHE_NAME = 'pharmagate-pwa-v2026.9.12';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.json',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './css/tabulator_custom.css',
    './css/webos_theme.css',
    './css/os_themes.css',
    './css/tailwind.built.css',
    './css/vendor/tabulator_midnight.min.css',
    './js/app.js',
    './js/ui/studio_release.js',
    './js/data/release_history.js',
    './js/domain/access_lite_table.js',
    './js/services/access_lite_storage.js',
    './js/ui/access_lite.js',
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
    './js/services/smart_habits_engine.js',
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
    './js/app_documents.js',
    './js/app_erp.js',
    './js/app_reconciliation.js',
    './js/services/desktop_customization.js',
    './js/services/desktop_gadgets.js',
    './js/services/guide_content.js',
    './js/services/guide_sandbox.js',
    './js/ui/guide_quests.js',
    './js/ui/module_popovers.js',
    './js/ui/scanner_cloud.js',
    './js/ui/scanner_optics.js',
    './js/ui/scanner_tab_guard.js',
    './js/ui/scanner_workspace.js',
    './js/ui/shell_geometry.js',
    './js/ui/studio_icons.js',
    './js/ui/studio_workbench.js',
];

// A release is activated only after every declared resource has been fetched.
// A failed update must not discard the previous working offline shell.
const assetURLs = new Set(ASSETS_TO_CACHE.map(path => new URL(path, self.registration.scope).href));
const indexURL = new URL('./index.html', self.registration.scope).href;
self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        try { await cache.addAll([...assetURLs].map(url => new Request(url, {cache:'reload'}))); }
        catch (error) { await caches.delete(CACHE_NAME); throw error; }
    })());
});
// User-confirmed update from Settings; otherwise normal browser activation
// waits until existing clients close. Never force a reload from this worker.
self.addEventListener('message', event => {
    if (event.data?.type === 'PG_SKIP_WAITING') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys=await caches.keys();
        await Promise.all(keys.filter(key=>key.startsWith('pharmagate-pwa-')&&key!==CACHE_NAME).map(key=>caches.delete(key)));
        await self.clients.claim();
    })());
});
self.addEventListener('fetch', event => {
    if(event.request.method!=='GET')return;
    const url=new URL(event.request.url),scope=new URL(self.registration.scope);
    if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
    // Never use navigation query/fragment (including provisioning or relay
    // secrets) as a cache key. Serve the release-pinned application entry only.
    const navigation=event.request.mode==='navigate'&&(url.pathname===scope.pathname||url.pathname===new URL(indexURL).pathname);
    const key=navigation?indexURL:url.href;
    if(!assetURLs.has(key))return;
    event.respondWith((async()=>{
        const cache=await caches.open(CACHE_NAME),hit=await cache.match(key);
        if(hit)return hit;
        // Missing files indicate an evicted or incomplete cache. Fetch, but do
        // not repopulate with arbitrary future-version modules.
        if(navigation)return fetch(indexURL,{cache:'no-cache',credentials:'same-origin',referrerPolicy:'no-referrer'});
        return fetch(event.request);
    })());
});
