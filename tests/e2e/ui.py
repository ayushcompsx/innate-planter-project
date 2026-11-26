"""UI smoke test. Intercepts /api/* with fixtures so the real React app runs end-to-end without API keys.
Run: npm run build && npm start -- -p 3100 & python3 tests/e2e/ui.py"""
import base64, json, sys
from playwright.sync_api import sync_playwright

def du(p): return 'data:image/jpeg;base64,' + base64.b64encode(open(p, 'rb').read()).decode()
BEFORE, AFTER = du('tests/e2e/fixtures/before.jpg'), du('tests/e2e/fixtures/after.jpg')
def venue(i, name):
    return dict(id=f'places/{i}', name=name, address=f'{i} Rye Ln, London SE15 4AA, UK', postcode='SE15 4AA', lat=51.47, lng=-0.07, types=['cafe'], primaryType='cafe', rating=4.6, ratingCount=120, websiteUri=None, photoNames=[], area='Peckham')
DEC = [dict(venue=venue(1, 'Fox Cafe'), score=90, accepted=True, reasons=[]), dict(venue=venue(2, 'Moss Hair'), score=85, accepted=True, reasons=[]),
       dict(venue=venue(3, 'Starbucks'), score=60, accepted=False, reasons=['known chain'])]
ASSESS = dict(entranceVisible=True)
SCORES = dict(fidelity=9, scale=8, perspective=8, grounding=8, lighting=8, blocksEntrance=False, artefacts=[], summary='Looks real.')

def main():
    fails = []
    def check(c, m):
        print(('PASS ' if c else 'FAIL ') + m); (not c) and fails.append(m)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = b.new_page(viewport=dict(width=1440, height=900))
        def route(r):
            u, body = r.request.url, json.loads(r.request.post_data or '{}')
            if u.endswith('/api/discover'): return r.fulfill(json=dict(total=3, decisions=DEC))
            if u.endswith('/api/capture'):
                if body['venue']['name'] == 'Moss Hair':
                    return r.fulfill(json=dict(frame=None, attempts=[dict(source='streetview', label='h', accepted=False, reasons=['facade too oblique (60°)'])]))
                return r.fulfill(json=dict(frame=dict(source='streetview', imageDataUrl=BEFORE, width=1024, height=768, assessment=ASSESS, attribution='© Google Street View', imageryDate='2024-05'),
                                        attempts=[dict(source='streetview', label='heading 90°', accepted=True, reasons=[])]))
            if u.endswith('/api/composite'):
                return r.fulfill(json=dict(result=dict(productId='planter-a-black-round', method='deterministic', imageDataUrl=AFTER, scores=SCORES, pxPerMetre=180, attempts=[]), attempts=[dict(method='deterministic', accepted=True, reasons=[])]))
            r.continue_()
        pg.route('**/api/**', route)
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:3100/console')
        check(pg.locator('text=No venues yet').is_visible(), 'empty state shown')
        check(pg.locator('button:has-text("Run pipeline")').is_disabled(), 'run disabled before discovery')
        pg.click('text=1 · Discover venues'); pg.wait_for_selector('text=Fox Cafe')
        check(pg.locator('tbody tr').count() == 3, 'three venues listed')
        check(pg.locator('text=Filtered out').count() == 1, 'chain flagged as filtered out')
        pg.click('text=2 · Run pipeline'); pg.wait_for_selector('text=Ready to send >> nth=1', timeout=10000)
        pg.wait_for_function("document.querySelectorAll('tbody .badge.ok').length>=1")
        check(pg.locator('tbody .badge.ok:has-text("Ready to send")').count() == 1, 'one venue delivered')
        check(pg.locator('tbody .badge.bad:has-text("Auto-rejected")').count() == 1, 'capture failure auto-rejected')
        check(pg.locator('.bar:has-text("Poor framing")').count() == 1, 'rejection chart bucketed reason')
        pg.click('button.chip:has-text("Delivered")'); check(pg.locator('tbody tr').count() == 1, 'filter -> delivered only')
        pg.click('tbody tr'); check(pg.locator('[role=dialog]').is_visible(), 'modal opens'); check(pg.locator('.score').count() == 5, 'five score bars')
        check(pg.locator('text=Illustrative concept').is_visible(), 'illustrative-concept disclosure visible')
        pg.keyboard.press('Escape'); check(pg.locator('[role=dialog]').count() == 0, 'Esc closes modal')
        check(not errors, f'no page errors {errors}')
        # config error state
        pg2 = b.new_page(); pg2.route('**/api/discover', lambda r: r.fulfill(status=503, json=dict(error='Missing environment variable GOOGLE_MAPS_API_KEY.', code='CONFIG')))
        pg2.goto('http://localhost:3100/console'); pg2.click('text=1 · Discover venues'); pg2.wait_for_selector('.alert')
        check('configured' in pg2.locator('.alert').inner_text(), 'config error explained to the user')
        # responsive
        pg3 = b.new_page(viewport=dict(width=390, height=844)); pg3.goto('http://localhost:3100/')
        check(pg3.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'landing has no horizontal overflow at 390px')
        pg3.goto('http://localhost:3100/console')
        check(pg3.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'console has no horizontal overflow at 390px')
        pg.screenshot(path='/tmp/console_done.png'); b.close()
    sys.exit(1 if fails else 0)
main()
