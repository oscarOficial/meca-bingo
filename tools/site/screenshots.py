#!/usr/bin/env python3
"""Landing screenshots, one set per skin and language.

    python3 tools/site/screenshots.py                            # all skins, all languages
    python3 tools/site/screenshots.py flamenco-fair              # one skin, all languages
    python3 tools/site/screenshots.py --lang es de               # all skins, two languages
    python3 tools/site/screenshots.py flamenco-fair --lang fr    # one skin, one language

Plays a small game in a headless browser (host + one player, ?net=local) with the game in the
language being shot (the songs stay as in tools/ux/songs.txt) and saves:
  public/img/skins/<skin>/<lang>/host.jpg|webp     host screen, 1280×800
  public/img/skins/<skin>/<lang>/player.jpg|webp   player's card, 390×760
The languages are the landing's (site/landing.i18n.json). The landing pages and js/skin.js show
the pictures of the page's language and the chosen skin. The default skin's English pictures
are also copied to public/img/host.* and player.* (JSON-LD screenshot). The share images show the
default skin's player.jpg of each language, so after shooting the default skin run
tools/site/og_images.py.
"""
import datetime, functools, http.server, io, json, os, re, shutil, sys, threading, time
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUB = os.path.join(ROOT, 'public')
UX = os.path.join(ROOT, 'tools', 'ux')
INDEX = json.load(open(os.path.join(ROOT, 'site', 'skins', 'skins.json'), encoding='utf-8'))
DEFAULT, SKINS = INDEX['default'], INDEX['order']
LANGS = list(json.load(open(os.path.join(ROOT, 'site', 'landing.i18n.json'), encoding='utf-8')))
# the UX check's songs, plus a few more: a 5×5 game for 30 players needs 58
EXTRA = ['Rhythm Is a Dancer - Snap!', 'What Is Love - Haddaway', 'Blue (Da Ba Dee) - Eiffel 65', 'Freed from Desire - Gala',
         'Mr. Vain - Culture Beat', 'Believe - Cher', 'Tubthumping - Chumbawamba', 'Bailando - Paradisio',
         'The Rhythm of the Night - Corona', 'Gonna Make You Sweat (Everybody Dance Now) - C+C Music Factory',
         'Two Princes - Spin Doctors', 'MMMBop - Hanson', 'Common People - Pulp']
SONGS = open(os.path.join(UX, 'songs.txt'), encoding='utf-8').read().rstrip('\n') + '\n' + '\n'.join(EXTRA)
PORT = 8098
OFF_SEASON = datetime.datetime(2026, 6, 15, 12)   # no special event (Christmas…) in the pictures


def save(png, folder, name):
    img = Image.open(io.BytesIO(png)).convert('RGB')
    img.save(os.path.join(folder, name + '.jpg'), quality=82, optimize=True, progressive=True)
    img.save(os.path.join(folder, name + '.webp'), quality=80, method=6)


def shoot(browser, base, skin, lang):
    out = os.path.join(PUB, 'img', 'skins', skin, lang); os.makedirs(out, exist_ok=True)
    ctx = browser.new_context(device_scale_factor=1); ctx.clock.set_system_time(OFF_SEASON)
    ctx.add_init_script(f"localStorage.setItem('meca-skin', {json.dumps(skin)}); localStorage.setItem('meca-lang', JSON.stringify({json.dumps(lang)}))")
    host = ctx.new_page(); host.set_viewport_size({'width': 1280, 'height': 800})
    host.goto(base + '/host.html?net=local'); host.evaluate('localStorage.clear()'); host.reload(); time.sleep(0.6)
    host.click('#tOrPaste'); host.fill('#paste', SONGS); host.click('#useList')
    host.set_input_files('#photoIn', os.path.join(UX, 'test-photo.jpg')); time.sleep(0.8)
    host.click('#modePick [data-mode="manual"]')
    for _ in range(3): host.click('#stepNext'); time.sleep(0.2)     # the setup steps, up to Start
    host.click('#create'); time.sleep(0.6)
    code = host.inner_text('#codeBig')
    player = ctx.new_page(); player.set_viewport_size({'width': 390, 'height': 760})
    player.goto(f'{base}/play.html?r={code}&net=local')
    player.evaluate("localStorage.removeItem('meca-dev'); localStorage.setItem('meca-name', JSON.stringify('Ana')); localStorage.setItem('meca-help-seen', '1')")
    player.reload(); time.sleep(1)
    if player.is_visible('#help'): player.click('#helpOk')
    # play three songs on the host (closing each photo moment), then mark them on the card
    host.click('#unlock')
    for _ in range(3):
        if not host.is_visible('#todo'): host.click('#unlock')
        host.click('#todo .song >> nth=0'); time.sleep(1.2)
        if host.is_visible('#moment'): host.click('#moment'); time.sleep(0.9)
    played = host.evaluate("[...document.querySelectorAll('#done .song .t div')].map(e => e.textContent.trim())")
    if host.is_visible('#relock'): host.click('#relock')        # song names hidden, as in a real game
    cells = player.query_selector_all('.cell[data-i]')
    marked = 0
    for c in cells:
        if any(t and t in c.inner_text() for t in played): c.click(); marked += 1
    for c in cells[:max(0, 3 - marked)]: c.click()          # the card may hold none of them
    time.sleep(0.5)
    # show the real address instead of the local test server
    site = json.load(open(os.path.join(ROOT, 'site.config.json'), encoding='utf-8'))['canonical']
    host.evaluate('''([from, to]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) if (w.currentNode.nodeValue.includes(from)) w.currentNode.nodeValue = w.currentNode.nodeValue.replaceAll(from, to); }''', [base.split('//')[1], site])
    host.evaluate('scrollTo(0, 0)'); time.sleep(0.3)
    save(host.screenshot(), out, 'host'); save(player.screenshot(), out, 'player')
    ctx.close()
    if skin == DEFAULT and lang == 'en':
        for n in ('host', 'player'):
            for ext in ('jpg', 'webp'): shutil.copyfile(os.path.join(out, f'{n}.{ext}'), os.path.join(PUB, 'img', f'{n}.{ext}'))
    print('saved', skin, lang)


def main():
    args = sys.argv[1:]
    i = args.index('--lang') if '--lang' in args else len(args)
    want, langs = args[:i] or SKINS, args[i + 1:] or LANGS
    for s in want:
        if s not in SKINS: raise SystemExit(f'unknown skin {s}; skins: {", ".join(SKINS)}')
    for l in langs:
        if l not in LANGS: raise SystemExit(f'unknown language {l}; languages: {", ".join(LANGS)}')
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=PUB))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
        browser = p.chromium.launch(**kw)
        for s in want:
            for l in langs: shoot(browser, f'http://127.0.0.1:{PORT}', s, l)
        browser.close()
    srv.shutdown()


if __name__ == '__main__':
    main()
