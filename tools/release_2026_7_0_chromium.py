"""Run from the root of 2026.7.0 after installing Python Playwright and its Chromium."""
from argparse import ArgumentParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

from playwright.sync_api import expect, sync_playwright


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def finish_route(page):
    dialog = page.locator("#pgStudioDialog")
    expect(dialog).to_be_visible()
    dialog.locator("[data-pg-dialog-submit]").click()
    expect(dialog).not_to_be_visible()
    page.wait_for_function("!PharmaGate.studio.routing")


def documents(page, fixtures, output):
    page.evaluate("PharmaGate.openApp('winEditor')")
    page.locator("#fileInput").set_input_files(fixtures / "tax-reference.xml")
    finish_route(page)
    page.wait_for_function("PharmaGate.records.length === 7 && !PharmaGate.studio.editorDemo")
    assert page.evaluate("PharmaGate.records.map(r => r.NDS)") == [0, 5, 7, 10, 18, 20, 22]
    page.evaluate("PharmaGate._revalidateDocument(true)")
    page.locator("#orderFileInput").set_input_files(fixtures / "order.csv")
    finish_route(page)
    page.wait_for_function("PharmaGate.currentReconciliation?.fulfilledUnits === 7")
    page.evaluate("PharmaGate.openApp('winEditor')")
    with page.expect_download() as downloaded:
        page.locator("#btnExportUpd").click()
    xml_path = output / "actual.xml"
    downloaded.value.save_as(xml_path)
    root = ET.fromstring(xml_path.read_bytes().decode("windows-1251"))
    amounts = [(int(r.attrib["НалСт"][:-1]), float(r.attrib["СумНал"])) for r in root.findall(".//СведТов")]
    assert amounts == [(rate, float(rate)) for rate in [0, 5, 7, 10, 18, 20, 22]]
    assert root.find(".//КИЗ") is None
    page.evaluate("PharmaGate.openSettingsTab('tabStorage')")
    with page.expect_download() as downloaded:
        page.locator("#pgVaultSave").click()
    session = output / "shift.pgsession"
    downloaded.value.save_as(session)
    page.evaluate("PharmaGate.records=[]; PharmaGate.orderRecords=[]; PharmaGate.studio.editorChanged()")
    page.locator("#pgVaultFile").set_input_files(session)
    dialog = page.locator("#pgStudioDialog")
    expect(dialog.get_by_text("Загрузка рабочей смены", exact=True)).to_be_visible()
    dialog.locator("[data-pg-dialog-submit]").click()
    expect(dialog.get_by_text("Дополнительные настройки", exact=True)).to_be_visible()
    dialog.locator("[data-pg-dialog-cancel]").click()
    expect(page.locator("#pgVaultStatus")).to_have_text("Смена восстановлена")
    assert page.evaluate("PharmaGate.currentReconciliation.fulfilledUnits") == 7


def history(page):
    page.evaluate("PharmaGate.studio.goHome41()")
    page.locator("#osTopBar [data-history]").click()
    dialog = page.get_by_role("dialog", name="История изменений и Дорожная карта")
    expect(dialog.locator(".pg60-feed article")).to_have_count(17)
    assert dialog.locator(".pg60-feed article").first.locator("strong").inner_text() == "2026.6.0"
    search = dialog.get_by_role("searchbox")
    search.fill("несуществующий маркер 726")
    expect(dialog.locator(".pg60-feed article:visible")).to_have_count(0)
    search.fill("УПД")
    assert 0 < dialog.locator(".pg60-feed article:visible").count() < 17
    dialog.locator(".pg60-feed article:visible").first.get_by_text("Полный список изменений").click()
    expect(dialog.locator(".pg70-release-notes:visible")).to_have_count(1)
    dialog.get_by_role("button", name="Закрыть", exact=True).click()


def lite(page, mobile):
    if not mobile:
        page.locator("#pg41ShellSelect").select_option("modern-os")
        icon = page.locator("#desktopIconsLayer [data-app=winDb]")
        expect(icon).to_be_visible()
        icon.click()
    else:
        page.evaluate("PharmaGate.toggleStartMenu()")
        item = page.locator("#pg40CleanNav [data-pg40-open=winDb]")
        expect(item).to_be_visible()
        item.click()
    app = page.locator(".pg70-access-pane")
    expect(app).to_be_visible()
    book = page.evaluate("""
        () => {
            const book=XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['GTIN','Сумма'],['001',5],['002',9]]),'Заказы');
            XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Код','Партия'],['001','А'],['002','Б']]),'Склад');
            return Array.from(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})));
        }
    """)
    app.locator("input[type=file]").set_input_files({
        "name":"tables.xlsx","mimeType":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "buffer":bytes(book)
    })
    dialog = page.locator("#pgStudioDialog")
    dialog.get_by_label("Таблица или лист").select_option("all")
    dialog.locator("[data-pg-dialog-submit]").click()
    expect(app.locator(".pg70-access-status")).to_have_text("Открыто таблиц: 2.")
    app.get_by_role("button",name="Карточка-форма").click()
    app.get_by_label("Сумма",exact=True).fill("12,5")
    app.get_by_role("button",name="Сохранить запись",exact=True).click()
    expect(app.get_by_label("Сумма",exact=True)).to_have_value("12.5")
    app.get_by_role("button",name="След.",exact=True).click()
    expect(app.get_by_label("GTIN",exact=True)).to_have_value("002")
    app.get_by_role("button",name="Поля и связи").click()
    app.get_by_label("Поле для суммы").select_option("1")
    app.get_by_role("button",name="Создать результат").click()
    expect(app.locator(".pg70-access-status")).to_contain_text("Сумма: 21,5")
    app.get_by_role("searchbox",name="Поиск").fill("001")
    expect(app.locator(".tabulator-row")).to_have_count(1)
    assert page.evaluate("PharmaGate.accessLite.current.rows.length") == 2


def main():
    parser = ArgumentParser()
    parser.add_argument("--chromium-executable")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    fixtures = root / "tools/fixtures/release_2026_7_0"
    os.chdir(root)
    with ThreadingHTTPServer(("127.0.0.1",0),StaticHandler) as server, sync_playwright() as playwright, TemporaryDirectory() as output:
        Thread(target=server.serve_forever,daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        browser = playwright.chromium.launch(executable_path=args.chromium_executable)
        for width,height in [(1360,900),(390,844)]:
            context = browser.new_context(viewport={"width":width,"height":height},accept_downloads=True)
            context.add_init_script("""
                localStorage.setItem('pharmagate_tour_seen_v1','1');
                localStorage.setItem('pg41_onboarded','1');
            """)
            page=context.new_page()
            errors=[]
            page.on("pageerror",lambda error: errors.append(str(error)))
            page.goto(url)
            page.wait_for_function("window.PharmaGate?.resilience?.vault?.ready")
            history(page)
            if width>600:
                documents(page,fixtures,Path(output))
            lite(page,width<600)
            page.wait_for_function("!!navigator.serviceWorker.controller")
            context.set_offline(True)
            page.reload()
            page.wait_for_function("window.PharmaGate?.resilience?.vault?.ready")
            page.evaluate("PharmaGate.openApp('winDb')")
            page.wait_for_function("PharmaGate.accessLite.tables.size === 3")
            assert not errors, errors
            context.close()
            print(f"Chromium {width}×{height}: PASS")
        browser.close()


if __name__ == "__main__":
    main()
