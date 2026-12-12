"""Browser acceptance for PharmaGate 2026.8.1. Uses a fresh local origin and profile."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROLES = ("basic", "staff", "pro")
THEMES = ("pharma-light", "anthropic-warm", "office-classic", "obsidian-dark", "nebula", "matrix")
SHELLS = ("hub", "app", "modern-os", "retro-os", "tty-terminal")
WINDOWS = (
    "winEditor", "winScanner", "winReconcile", "winDb", "winFiles",
    "winSettings", "winGuide", "winWizard", "winKb", "winInspector", "winSchema"
)


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def ready(page):
    page.wait_for_function("window.PharmaGate?.resilience?.vault?.ready")
    expect(page.locator("body")).to_have_attribute("data-pg-role", ROLES[0], timeout=5000)


def open_window(page, name):
    page.evaluate("name => PharmaGate.openApp(name)", name)


def choose_role(page, role):
    page.evaluate("PharmaGate.studio.goHome41()")
    page.locator("#pg40ComplexityTop").select_option(role)
    expect(page.locator("body")).to_have_attribute("data-pg-role", role)
    assert page.evaluate("localStorage.getItem('pg_ui_role')") == role


def inclusive(page, checked):
    toggle = page.locator("#osTopBar [data-inclusive-toggle]")
    expect(toggle).to_be_visible()
    if toggle.get_attribute("aria-pressed") != str(checked).lower():
        toggle.click()
    expect(page.locator("body")).to_have_attribute("data-pg-ui-inclusive",str(checked).lower())
    expect(page.locator("#winSettings [data-inclusive-toggle]")).to_have_attribute("aria-pressed",str(checked).lower())


def inspect_windows(page, role, large):
    for window in WINDOWS:
        advanced = window in ("winInspector", "winSchema")
        open_window(page, window)
        target = page.locator("#" + window)
        if advanced and role != "pro":
            expect(target).to_be_hidden()
            continue
        expect(target).to_be_visible()
        assert target.get_attribute("aria-label")
        if large:
            assert target.evaluate("node => parseFloat(getComputedStyle(node).fontSize)") >= 17
    if role == "pro":
        open_window(page,"m5AppStack")
        expect(page.locator("#m5StackDialog")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator("#m5StackDialog")).to_be_hidden()
    else:
        open_window(page,"m5AppStack")
        expect(page.locator("#m5StackDialog")).to_be_hidden()


def inspect_features(page, role, large):
    open_window(page, "winEditor")
    expect(page.locator("#gridSearchInput")).to_be_visible()
    expect(page.locator("#winEditor input[aria-label='Поиск в накладной']:visible")).to_have_count(1)
    expect(page.locator("#btnOpenFile")).to_be_visible()
    expect(page.locator("#btnAutoRepair")).to_be_visible()
    expect(page.locator("#btnPriceSaveDbf")).to_be_hidden()
    page.locator("#winEditor").get_by_role("button", name="Разбор ошибок по шагам", exact=False).click()
    expect(page.locator("#winEditor .pg60-bar[role=status]")).to_be_visible()
    if large:
        page.locator("#gridSearchInput").focus()
        data = page.locator("#gridSearchInput").evaluate("""n => ({
            rect:n.getBoundingClientRect().height, outline:getComputedStyle(n).outlineWidth,
            border:getComputedStyle(n).borderTopWidth, focused:n.matches(':focus-visible')
        })""")
        assert data["rect"] >= 50 and data["outline"] == "3px" and data["focused"], data

    open_window(page, "winReconcile")
    expect(page.locator("#btnLoadOrderFile")).to_be_visible()
    if role == "basic":
        expect(page.locator("#m7ReconcileTorg2")).to_be_hidden()
    else:
        expect(page.locator("#m7ReconcileTorg2")).to_be_visible()

    open_window(page, "winScanner")
    page.locator("#pg34Agent").click()
    expect(page.locator("#pg39QRMode")).to_be_visible()
    expect(page.locator("#pg39CheckMode")).to_be_visible()
    expect(page.locator("#m5CameraStart")).to_be_hidden()
    expect(page.locator("#pg40CheckRole")).to_be_hidden()
    expect(page.locator("#pg42ScannerRefresh")).to_be_hidden()
    if role == "basic":
        expect(page.locator("#pg34Push")).to_be_hidden()
    else:
        expect(page.locator("#pg34Push")).to_be_visible()
        expect(page.get_by_role("button", name="📊 Итог дня")).to_be_visible()
    page.locator("#pg39ManualMode").click()
    page.locator("#pg39CheckMode").click()
    expect(page.locator("#pg39CheckMode")).to_have_attribute("aria-pressed","true")
    page.locator("#m5ScanInput").fill("401–403")
    expect(page.locator("#pg39Preview")).to_contain_text("3")
    page.locator("#pg34Pharmacy").click()
    expect(page.locator("#m5CameraStart")).to_be_visible()

    open_window(page, "winDb")
    expect(page.locator(".pg70-access-pane")).to_be_visible()
    expect(page.locator("#erpSqlPanel")).to_be_hidden()
    if role == "pro":
        page.get_by_role("button", name="SQLite Mini-ERP", exact=True).click()
        expect(page.locator("#erpSqlPanel")).to_be_visible()
        page.locator(".pg70-access-switch").get_by_role("button", name="Базы и Формы", exact=True).click()

    page.evaluate("PharmaGate.openSettingsTab('tabSystem')")
    expect(page.locator("#tabSystem")).to_be_visible()
    if role == "pro":
        expect(page.locator("#settingEncoding")).to_be_visible()
    else:
        expect(page.locator("#settingEncoding")).to_be_hidden()


def paint_all(page, large):
    for shell in SHELLS:
        if shell == "tty-terminal":
            page.evaluate("PharmaGate.studio.requestShell41('tty-terminal')")
            page.locator("#pg41TTYStep").click()
            page.locator("#pg41TTYCheck").check()
            page.locator("#pg41TTYWord").fill("TERMINAL")
            page.locator("#pg41TTYActivate").click()
            expect(page.locator("#pg41Terminal")).to_be_visible()
            expect(page.locator("#pg41Terminal [data-inclusive-toggle]")).to_be_visible()
        else:
            page.evaluate("shell=>PharmaGate.studio.requestShell41(shell)", shell)
            open_window(page, "winEditor")
            expect(page.locator("#winEditor")).to_be_visible()
        for theme in THEMES:
            page.evaluate("theme=>PharmaGate.crossPlatform.setTheme(theme,false)", theme)
            expect(page.locator("html")).to_have_attribute("data-palette",theme)
            expect(page.locator("body")).to_have_attribute("data-pg-ui-inclusive",str(large).lower())
            target = page.locator("#pg41TTYInput" if shell=="tty-terminal" else "#gridSearchInput")
            expect(target).to_be_visible()
            if large:
                assert target.evaluate("el=>el.getBoundingClientRect().height") >= 50, (shell,theme,target.bounding_box())
        if shell == "tty-terminal":
            page.locator("#pg41TTYExit").click()
    page.evaluate("PharmaGate.studio.requestShell41('hub')")


def import_and_edit_access(page):
    choose_role(page,"staff")
    open_window(page,"winDb")
    payload=page.evaluate("""() => {
        const book=XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Код','Количество'],['001',5],['002',9]]),'Партии');
        return Array.from(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})));
    }""")
    pane=page.locator(".pg70-access-pane")
    pane.locator("input[type=file]").set_input_files({
        "name":"batch-fixture.xlsx",
        "mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "buffer":bytes(payload)
    })
    expect(pane.locator(".pg70-access-status")).to_have_text("Открыто таблиц: 1.")
    expect(pane.get_by_role("button",name="Поля и связи")).to_be_hidden()
    pane.get_by_role("button",name="Карточка-форма").click()
    expect(pane.get_by_label("Код",exact=True)).to_have_value("001")
    pane.get_by_label("Количество",exact=True).fill("12")
    pane.get_by_role("button",name="Сохранить запись",exact=True).click()
    expect(pane.locator(".pg70-access-status")).to_have_text("Запись сохранена.")
    choose_role(page,"pro")
    open_window(page,"winDb")
    expect(pane.get_by_role("button",name="Поля и связи")).to_be_visible()
    pane.get_by_role("button",name="Поля и связи").click()
    choose_role(page,"staff")
    open_window(page,"winDb")
    expect(pane.get_by_role("button",name="Таблица",exact=True)).to_have_attribute("aria-pressed","true")
    assert page.evaluate("PharmaGate.accessLite.current.rows[0][1]") == 12


def main():
    parser=ArgumentParser()
    parser.add_argument("--chromium-executable")
    parser.add_argument("--screenshots",type=Path)
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(("127.0.0.1",0),partial(StaticHandler,directory=root)) as server, sync_playwright() as driver:
        Thread(target=server.serve_forever,daemon=True).start()
        url=f"http://127.0.0.1:{server.server_port}/"
        browser=driver.chromium.launch(executable_path=args.chromium_executable)
        for width,height in ((1360,900),(390,844)):
            context=browser.new_context(viewport={"width":width,"height":height})
            context.add_init_script("""if(window.top===window){
                localStorage.setItem('pharmagate_tour_seen_v1','1');
                localStorage.setItem('pg41_onboarded','1');
            }""")
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            page.on("console",lambda msg:errors.append(msg.text) if "Фатальный сбой инициализации" in msg.text else None)
            page.goto(url)
            ready(page)
            assert page.evaluate("new Set([...document.querySelectorAll('[id]')].map(n=>n.id)).size === document.querySelectorAll('[id]').length")
            for role in ROLES:
                choose_role(page,role)
                for large in (False,True):
                    inclusive(page,large)
                    inspect_windows(page,role,large)
                    inspect_features(page,role,large)
                    paint_all(page,large)
                    print(f"{width}×{height} {role} inclusive={large}: windows, controls, 5 shells × 6 themes PASS",flush=True)
            import_and_edit_access(page)
            if args.screenshots:
                args.screenshots.mkdir(parents=True,exist_ok=True)
                page.evaluate("PharmaGate.crossPlatform.setTheme('pharma-light',false);PharmaGate.openApp('winEditor');PharmaGate.release.refresh()")
                page.screenshot(path=args.screenshots/f"ui-{width}.png")
            page.wait_for_function("!!navigator.serviceWorker.controller")
            assert "pharmagate-pwa-v2026.8.1" in page.evaluate("caches.keys()")
            context.set_offline(True)
            page.reload()
            page.wait_for_function("window.PharmaGate?.resilience?.vault?.ready")
            expect(page.locator("body")).to_have_attribute("data-pg-role","staff")
            expect(page.locator("body")).to_have_attribute("data-pg-ui-inclusive","true")
            open_window(page,"winDb")
            page.wait_for_function("PharmaGate.accessLite.current?.rows[0][1]===12")
            assert not errors,errors
            context.close()
        browser.close()


if __name__=="__main__":
    main()
