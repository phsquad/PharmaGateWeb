"""Local Chromium acceptance. Install Playwright and pass a Chromium executable."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def ready(page, url):
    page.goto(url)
    page.wait_for_function("window.PharmaGate?.resilience?.vault?.ready")
    page.evaluate("PharmaGate.scanner.agentRestore")


def matrix(page, width):
    count = 0
    for shell in ("hub", "app", "modern-os", "retro-os", "tty-terminal"):
        for role in ("basic", "staff", "pro"):
            for inclusive in (False, True):
                for scanner_mode in ("pharmacy", "agent"):
                    page.evaluate("""([shell,role,inclusive,mode])=>{
                        const app=PharmaGate;
                        app.studio.applyShell41(shell,true);
                        app.studio.setRole(role);
                        app.studio.setInclusive(inclusive);
                        app.scanner.setAgentMode(mode);
                        if(shell!=='tty-terminal')app.openApp('winScanner');
                    }""", [shell, role, inclusive, scanner_mode])
                    body = page.locator("body")
                    expect(body).to_have_attribute("data-ui-shell", shell)
                    expect(body).to_have_attribute("data-pg-role", role)
                    expect(body).to_have_attribute("data-pg-ui-inclusive", str(inclusive).lower())
                    if shell == "tty-terminal":
                        expect(page.locator("#pg41Terminal")).to_be_visible()
                        expect(page.locator("#winScanner")).to_be_hidden()
                    else:
                        expect(page.locator("#m5ScanInput")).to_be_visible()
                        tabs = page.locator(".pg90-scan-tabs button:visible")
                        expect(tabs).to_have_count(3 if scanner_mode=="agent" else 2)
                        for tab in tabs.all():
                            tab.click()
                            expect(tab).to_have_attribute("aria-selected","true")
                            expect(page.locator(".pg90-scan-pane:visible")).to_have_count(1)
                            expect(page.locator("#m5ScanInput")).to_be_visible()
                        if width == 1360:
                            assert page.locator(".pg90-scan-workspace").evaluate("node=>getComputedStyle(node).display") == "grid"
                        else:
                            assert page.locator(".pg90-scan-workspace").evaluate("node=>getComputedStyle(node).display") == "flex"
                    count += 1
    return count


def interactions(page, width):
    page.evaluate("""() => {
        PharmaGate.studio.applyShell41('modern-os');
        PharmaGate.studio.setRole('staff');
        PharmaGate.studio.setInclusive(false);
        PharmaGate.openApp('winEditor');
    }""")
    for button in ("btnOpenFile", "btnAutoRepair", "btnSaveDbf"):
        expect(page.locator("#"+button)).to_be_visible()
    expect(page.locator("#winEditor").get_by_text("Действия ▾", exact=True)).to_be_visible()
    button = page.locator("#winEditor .pg90-module-info")
    button.click()
    expect(page.locator("#winEditor .pg90-module-popover")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#winEditor .pg90-module-popover")).to_be_hidden()
    page.evaluate("PharmaGate.openSettingsTab('tabSystem')")
    expect(page.locator(".pg90-settings-group")).to_have_count(5)
    expect(page.locator("#tabSystem a[href='mailto:phsquad@internet.ru']")).to_be_visible()
    toggle = page.locator("input[name=pg_module_popovers]")
    if not toggle.is_visible():
        page.evaluate("PharmaGate.openSettingsTab('tabPersonalization')")
    toggle.uncheck()
    expect(button).to_be_hidden()
    toggle.check()
    page.evaluate("PharmaGate.openApp('winGuide')")
    expect(page.locator(".pg90-guide-quests progress")).to_be_visible()
    page.locator(".pg90-guide-quests button").first.click()
    expect(page.locator(".pg90-quest-target")).to_be_focused()
    page.locator(".pg90-quest-target").click()
    expect(page.locator(".pg90-guide-quests progress")).to_have_attribute("value","1")
    if width == 1360:
        page.evaluate("PharmaGate.openApp('winScanner')")
        splitter = page.locator(".pg90-scan-workspace .pg90-splitter")
        expect(splitter).to_be_visible()
        before = int(splitter.get_attribute("aria-valuenow"))
        splitter.press("ArrowRight")
        expect(splitter).to_have_attribute("aria-valuenow",str(before+3))
        page.evaluate("PharmaGate.geometry90.setLocked(true)")
        expect(splitter).to_have_attribute("aria-disabled","true")
        page.evaluate("PharmaGate.geometry90.setLocked(false)")
    assert page.evaluate("new Set([...document.querySelectorAll('[id]')].map(n=>n.id)).size === document.querySelectorAll('[id]').length")


def data_actions(page):
    page.evaluate("""() => {
        const app=PharmaGate, sc=app.scanner;
        app.studio.applyShell41('modern-os');
        app.studio.setRole('staff');
        sc.setAgentMode('agent');
        sc.agentRows=[{'Номер':'00032, 00035','ФИО':'Учебная запись'}];
        sc.agentReady=true;
        sc.agentMap=new Map([['31',[{}]]]);
        sc.renderAgent();
        app.openApp('winScanner');
        sc.workspace90.select('ledger');
    }""")
    cell=page.locator('#pg34Rows td[data-pg40-label="Номер"] span').first
    cell.click(button="right")
    menu=page.get_by_role("menu")
    expect(menu.get_by_role("menuitem")).to_have_count(3)
    menu.get_by_role("menuitem",name="Проверить соседние",exact=False).click()
    dialog=page.get_by_role("dialog",name="Соседние номера по снимку")
    expect(dialog).to_contain_text("31 · есть в снимке (1)")
    dialog.get_by_role("button",name="Закрыть").click()
    cell.click(button="right")
    menu.get_by_role("menuitem",name="Сгенерировать диапазон +10 шт.").click()
    expect(page.locator("#m5ScanInput")).to_have_value("33, 34, 35, 36, 37, 38, 39, 40, 41, 42")
    page.evaluate("""() => {
        const app=PharmaGate, sc=app.scanner;
        sc.agentRows=[];sc.renderAgent();
        sc.setAgentMode('pharmacy');
        app.openApp('winEditor');
        app.records=[{NAME:'Контрольная позиция',CODEPST:'A1',SER:'B11',QNT:1,PRICE2:12.345},
                     {NAME:'Другая позиция',CODEPST:'A2',SER:'B12',QNT:1,PRICE2:21}];
        return app.mainGrid.updateData(app.records);
    }""")
    name=page.locator('#tabulatorGridContainer .tabulator-cell[tabulator-field=NAME]').first
    expect(name).to_contain_text('Контрольная позиция')
    name.click(button="right")
    menu.get_by_role("menuitem",name="Открыть строку в карточке Access Lite").click()
    card=page.get_by_role("dialog",name="Карточка Access Lite")
    expect(card).to_contain_text("Контрольная позиция")
    card.get_by_role("button",name="Закрыть").click()
    page.evaluate("""() => {
        const app=PharmaGate;
        app.openApp('winScanner');
        app._scannerStops={camera:0,wake:0,aborts:0};
        app.scanner.camera.stop=()=>app._scannerStops.camera++;
        app.scanner.releaseAgentWake=()=>app._scannerStops.wake++;
        app.scanner.lookupAbort=new AbortController();
        app.scanner.lookupAbort.signal.addEventListener('abort',()=>app._scannerStops.aborts++);
        app.minimizeApp('winScanner');
    }""")
    assert page.evaluate("Object.values(PharmaGate._scannerStops).every(count => count>0)")


def collision(context, page, url):
    peer = context.new_page()
    ready(peer, url)
    page.evaluate("""PharmaGate.scanner.draftGuard.save('pending', [], {pg42_pending_source:null})""")
    peer.wait_for_function("PharmaGate.scanner.draftGuard.stale")
    assert peer.evaluate("""async() => {
        try { await PharmaGate.scanner.draftGuard.save('pending', []); return false; }
        catch(error) { return error.message.includes('другой вкладке'); }
    }""")
    peer.close()


def main():
    parser = ArgumentParser()
    parser.add_argument("--chromium-executable")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(("127.0.0.1",0),partial(StaticHandler,directory=root)) as server, sync_playwright() as driver:
        Thread(target=server.serve_forever,daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        browser = driver.chromium.launch(executable_path=args.chromium_executable)
        for width, height in ((1360,900),(390,844)):
            context = browser.new_context(viewport={"width":width,"height":height})
            context.add_init_script("""if(window.top===window){
                localStorage.setItem('pharmagate_tour_seen_v1','1');
                localStorage.setItem('pg41_onboarded','1');
            }""")
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if "Фатальный сбой инициализации" in msg.text else None)
            ready(page,url)
            print(f"{width}px · combinations: {matrix(page,width)}",flush=True)
            interactions(page,width)
            if width == 1360:
                data_actions(page)
            collision(context,page,url)
            page.wait_for_function("navigator.serviceWorker.controller")
            assert page.evaluate("""async() => {
                const key=(await caches.keys()).find(name=>name.startsWith('pharmagate-pwa-v2026.9.'));
                if(!key)return false;
                const cache=await caches.open(key);
                return (await cache.keys()).length===107 && Boolean(await cache.match('./js/ui/scanner_workspace.js'));
            }""")
            context.set_offline(True)
            ready(page,url)
            page.evaluate("PharmaGate.openApp('winScanner')")
            expect(page.locator("#m5ScanInput")).to_be_visible()
            assert not errors, errors
            context.close()
    print("Chromium acceptance passed")


if __name__ == "__main__":
    main()
