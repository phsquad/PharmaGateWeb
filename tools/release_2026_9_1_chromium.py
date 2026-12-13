"""Verify toolbar, Hub icons and Guide layout in Chromium against the local PWA."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def toolbar(page, width):
    assert page.evaluate("""width => {
        const bar=document.querySelector('#osTopBar'), bounds=bar.getBoundingClientRect();
        const check=(node,{content=false}={})=>{
            const r=node.getBoundingClientRect();
            if(r.left<bounds.left-1 || r.right>bounds.right+1 || r.top<bounds.top-1 || r.bottom>bounds.bottom+1)
                throw Error(node.id+' is clipped by the toolbar: '+JSON.stringify(r)+' within '+JSON.stringify(bounds));
            if(content&&node.scrollWidth>node.clientWidth+1)
                throw Error(node.id+' is narrower than its content');
            return r;
        };
        const toggle=bar.querySelector('[data-inclusive-toggle]');
        check(toggle,{content:true});
        const start=bar.querySelector('[data-pg-start]');
        if(width>=1280){
            const logo=check(start,{content:true});
            const version=check(bar.querySelector('[data-history]'),{content:true});
            if(version.left < logo.right+3)throw Error('Missing gap between the logo and version');
            const bell=check(bar.querySelector('#m5NotificationsButton'),{content:true});
            const clock=check(bar.querySelector('#systemClock'),{content:true});
            const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
            if(overlaps(bell,check(toggle))||overlaps(bell,clock))throw Error('Overlapping notification control');
            for(const node of bar.querySelectorAll('#m5WorkspaceBar,#pg40Widgets,[data-pg34-terminal]'))
                if(node.getClientRects().length)check(node,{content:true});
        } else {
            check(start);
            check(bar.querySelector('#pg41ShellSelect'));
            check(bar.querySelector('#pg40ComplexityTop'));
        }
        return true;
    }""",width)


def guide(page, width):
    page.evaluate("""() => {
        PharmaGate.studio.applyShell41('modern-os');
        PharmaGate.studio.setRole('staff');
        PharmaGate.studio.setInclusive(false);
        PharmaGate.crossPlatform.setPersona('macos');
        PharmaGate.openApp('winGuide');
    }""")
    window=page.locator('#winGuide')
    expect(window).to_be_visible()
    controls=window.locator('.pg91-guide-window-controls')
    assert "mac-traffic-lights" in (controls.get_attribute("class") or "")
    langs=window.locator('.pg91-guide-languages')
    expect(langs).to_be_visible()
    a,b=controls.bounding_box(),langs.bounding_box()
    assert a and b
    assert a['x']+a['width']<=b['x'] or b['x']+b['width']<=a['x'] or         a['y']+a['height']<=b['y'] or b['y']+b['height']<=a['y'], (a,b)
    expect(window.locator(".pg91-quest-progress [role=status]")).to_have_text("0 / 3")
    assert window.locator(".pg91-quest-progress").evaluate("""node=>{
        const track=node.querySelector('progress').getBoundingClientRect(), count=node.querySelector('p').getBoundingClientRect();
        return track.width>0&&count.left>=track.left&&count.right<=track.right;
    }""")
    page.locator('#btnGuideLangEn').click()
    expect(window.locator(".pg90-guide-quests h3")).to_have_text("Try it in 30 seconds")
    page.locator('#btnGuideLangRu').click()
    expect(window.locator(".pg90-guide-quests h3")).to_have_text("Попробуй сам за 30 секунд")
    if width == 1366:
        assert window.evaluate("node=>parseFloat(getComputedStyle(node).paddingBottom)>=12")
        pane=page.locator('#guideStepContentContainer')
        pane.evaluate('node=>{node.scrollTop=node.scrollHeight;}')
        dock=page.locator('#dockBar').bounding_box()
        content=pane.bounding_box()
        assert dock and content and content['y']+content['height']<=dock['y'],(dock,content)


def main():
    parser=ArgumentParser()
    parser.add_argument("--chromium-executable")
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(("127.0.0.1",0),partial(StaticHandler,directory=root)) as server, sync_playwright() as driver:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=driver.chromium.launch(executable_path=args.chromium_executable)
        for width in (1280,1366,1440,390):
            page=browser.new_page(viewport={"width":width,"height":900 if width>390 else 844})
            page.add_init_script("""if(window.top===window){
                localStorage.setItem('pharmagate_tour_seen_v1','1');
                localStorage.setItem('pg41_onboarded','1');
            }""")
            errors=[]
            page.on("pageerror",lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.wait_for_function("window.PharmaGate?.resilience?.vault?.ready")
            for shell in ('hub','modern-os'):
                for role in ('basic','staff','pro'):
                    for inclusive in (False,True):
                        page.evaluate("""([s,r,i])=>{
                            PharmaGate.studio.applyShell41(s);
                            PharmaGate.studio.setRole(r);
                            PharmaGate.studio.setInclusive(i);
                        }""",[shell,role,inclusive])
                        expect(page.locator("body")).to_have_attribute("data-pg-ui-inclusive",str(inclusive).lower())
                        toolbar(page,width)
            if width in (1366,390):
                guide(page,width)
                page.evaluate("PharmaGate.studio.applyShell41('hub');PharmaGate.studio.goHome41()")
                expect(page.locator('#pg41TaskCards .pg41-task')).to_have_count(4)
                for card in page.locator('#pg41TaskCards .pg41-task').all():
                    expect(card.locator('svg')).to_have_count(1)
                    expect(card.locator('svg')).to_be_visible()
            assert not errors, errors
            print(f"{width}px · toolbar OK"+(" · Guide and four Hub cards OK" if width in (1366,390) else ""),flush=True)
            page.close()


if __name__=="__main__":
    main()
