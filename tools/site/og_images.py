#!/usr/bin/env python3
"""Share images (og:image), one per language.

    python3 tools/site/og_images.py      # all languages
    python3 tools/site/og_images.py sk   # one language

Renders the landing's bingo card in a headless browser and saves public/img/og/<lang>.jpg, 1200×630:
the logo, the language's heroTitle, a row of songs one short of a line and lineOne under it
(site/landing.i18n.json), with the site's own styles (public/css/site.css). Run it by hand when those
texts, the logo or the look of the landing change, then tools/site/build_site.py; commit the images.
"""
import functools, html, http.server, io, json, os, sys, threading
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUB = os.path.join(ROOT, 'public')
OUT = os.path.join(PUB, 'img', 'og')
L = json.load(open(os.path.join(ROOT, 'site', 'landing.i18n.json'), encoding='utf-8'))
PORT = 8097
W, H = 1200, 630

# (song, marked) as on the landing: the column beside the headline, then the row
SIDE = [('Wannabe', 0), ('Torn', 1)]
ROW = [('Zombie', 1), ('Smooth', 1), ('Believe', 0), ('Blue', 1), ('Creep', 1)]
CARD = '''<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8"><link rel="stylesheet" href="/css/site.css">
<style>
body{{width:1200px;height:630px;overflow:hidden;padding:34px 40px 0}}
.card{{grid-template-rows:repeat(3,158px);border-width:3px;gap:3px}}
.wide{{grid-column:1/5;gap:26px;padding:0 36px}}
.logo{{font-size:36px;gap:16px;margin:0}}.logo img{{width:64px;height:64px;border-radius:12px}}
.wide h1{{font-size:58px;line-height:1.06}}
.song{{display:grid;place-items:center;font-size:32px}}
.song::before{{width:146px;height:140px;margin:-70px 0 0 -73px}}
.song.next::before{{border-width:5px!important}}
.linemsg{{margin-top:22px;font-size:36px;color:var(--red)}}
</style></head><body>
<div class="card"><div class="wide"><div class="logo"><img src="/img/logo.png" alt="">Meca Bingo</div><h1>{title}</h1></div>{songs}</div>
<p class="linemsg">{line}</p>
</body></html>'''


def songs():
    cell = lambda s, col='': f'<div class="song{"" if s[1] or col else " next"}" aria-pressed="{"true" if s[1] else "false"}"{col}>{s[0]}</div>'
    return ''.join(cell(s, ' style="grid-column:5"') for s in SIDE) + ''.join(cell(s) for s in ROW)


def shoot(page, base, lang):
    page.route(base + '/og-card.html', lambda r: r.fulfill(content_type='text/html; charset=utf-8',
               body=CARD.format(lang=lang, songs=songs(), title=html.escape(L[lang]['heroTitle']), line=html.escape(L[lang]['lineOne']))))
    page.goto(base + '/og-card.html'); page.evaluate('document.fonts.ready.then(() => 1)')
    # the texts must fit: fail rather than ship a clipped title or line
    over = page.evaluate('''[['.wide', '.wide'], ['.linemsg', 'body']].filter(([q, box]) => { const e = document.querySelector(q), r = e.getBoundingClientRect();
      return e.scrollWidth > e.clientWidth || (q === '.wide' && e.scrollHeight > e.clientHeight) || r.bottom > innerHeight - 20 || (q === '.linemsg' && r.height > 60); }).map(x => x[0])''')
    if over: raise SystemExit(f'{lang}: {", ".join(over)} does not fit, shorten the text or lower its font size')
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
