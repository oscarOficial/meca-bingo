#!/usr/bin/env python3
"""Share images (og:image), one per language.

    python3 tools/site/og_images.py      # all languages
    python3 tools/site/og_images.py sk   # one language

Renders a small card in a headless browser and saves public/img/og/<lang>.jpg, 1200×630: the logo,
the language's heroTitle (site/landing.i18n.json) and a phone with the default skin's player card in
that language (public/img/skins/<default>/<lang>/player.jpg, whole), in the default skin's colours
and fonts. Run it by hand when heroTitle, the logo or those shots change (after
tools/site/screenshots.py for the default skin), then tools/site/build_site.py; commit the images.
"""
import functools, html, http.server, io, json, os, sys, threading
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUB = os.path.join(ROOT, 'public')
OUT = os.path.join(PUB, 'img', 'og')
L = json.load(open(os.path.join(ROOT, 'site', 'landing.i18n.json'), encoding='utf-8'))
SKIN = json.load(open(os.path.join(ROOT, 'site', 'skins', 'skins.json'), encoding='utf-8'))['default']
PORT = 8097
W, H = 1200, 630

# the default skin's tokens and fonts (css/app.css + css/skins.css), as on the landing
CARD = '''<!DOCTYPE html><html lang="{lang}" data-skin="{skin}"><head><meta charset="utf-8">
<link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/css/skins.css">
<style>
body{{width:1200px;height:630px;min-height:0;overflow:hidden;display:flex;align-items:center;gap:56px;padding:0 72px 0 80px}}
main{{flex:1;min-width:0}}
.logo{{display:flex;align-items:center;gap:18px;font:var(--heading-weight) 44px var(--font-display);color:var(--logo-color);text-shadow:var(--logo-shadow)}}
.logo img{{width:76px;height:76px;border-radius:16px}}
.logo span{{color:var(--brand-color);background:var(--brand-bg);-webkit-background-clip:var(--brand-clip);background-clip:var(--brand-clip);text-shadow:var(--brand-shadow)}}
h1{{margin-top:44px;font:var(--heading-weight) 58px/1.18 var(--font-display);letter-spacing:var(--heading-tracking);color:var(--text)}}
/* the inner box (516px tall) has the shot's 390:760 ratio, so the whole card shows */
.phone{{flex:none;width:calc(516px * 390 / 760 + 24px);height:540px;padding:10px;border-radius:40px;background:var(--surface-2);border:2px solid var(--border);
  box-shadow:0 0 48px color-mix(in srgb,var(--selected) 35%,transparent),0 0 90px color-mix(in srgb,var(--accent) 25%,transparent)}}
.phone img{{display:block;width:100%;height:100%;object-fit:fill;border-radius:30px}}
</style></head><body>
<main><div class="logo"><img src="/img/logo.png" alt="">Meca <span>Bingo</span></div><h1>{title}</h1></main>
<div class="phone"><img src="{shot}" alt=""></div>
</body></html>'''


def shoot(page, base, lang):
    page.route(base + '/og-card.html', lambda r: r.fulfill(content_type='text/html; charset=utf-8',
               body=CARD.format(lang=lang, skin=SKIN, shot=f'/img/skins/{SKIN}/{lang}/player.jpg', title=html.escape(L[lang]['heroTitle']))))
    page.goto(base + '/og-card.html'); page.evaluate('document.fonts.ready')
    # the headline must fit: fail rather than ship a clipped title
    over = page.evaluate("(h => h.getBoundingClientRect().bottom > innerHeight - 40 || h.scrollWidth > h.clientWidth)(document.querySelector('h1'))")
    if over: raise SystemExit(f'{lang}: the headline does not fit, shorten heroTitle or lower the h1 font size')
    img = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
    img.save(os.path.join(OUT, lang + '.jpg'), quality=82, optimize=True, progressive=True)
    page.unroute(base + '/og-card.html')
    print('saved', f'public/img/og/{lang}.jpg')


def main():
    want = sys.argv[1:] or list(L)
    for l in want:
        if l not in L: raise SystemExit(f'unknown language {l}; languages: {", ".join(L)}')
    os.makedirs(OUT, exist_ok=True)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=PUB))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
        browser = p.chromium.launch(**kw)
        page = browser.new_page(viewport={'width': W, 'height': H}, device_scale_factor=1)
        for l in want: shoot(page, f'http://127.0.0.1:{PORT}', l)
        browser.close()
    srv.shutdown()


if __name__ == '__main__':
    main()
