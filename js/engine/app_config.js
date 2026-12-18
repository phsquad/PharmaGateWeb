/**
 * js/engine/app_config.js - Единая точка правды (Single Source of Truth) конфигурации.
 * Developed by Alexander Talents Agency
 * Support: phsquad@internet.ru
 * © 2026 Alexander Talents Agency. All Rights Reserved.
 */

export const APP_CONFIG = Object.freeze({
    NAME: "PharmaGate_EDI_Pro",
    DISPLAY_NAME: "PharmaGate AccessForge Studio · Interactive Client Demo",
    VERSION: "2026.9.11",
    get version() { return this.VERSION; },
    RELEASE_DATE: "2026-12-13",
    COMPANY: "Alexander Talents Agency",
    COPYRIGHT: "© 2026 Alexander Talents Agency. All Rights Reserved.",
    SUPPORT_EMAIL: "phsquad@internet.ru",
    DESCRIPTION: "Промышленный фармацевтический EDI / DBF Шлюз и валидатор ФЛК",
    GITHUB_REPO: "https://phsquad.github.io/pharmagate-web/",
    DEFAULT_STORAGE_LIMIT_MB: 300,
    MAX_FILE_RECORDS_WARNING: 100000
});
