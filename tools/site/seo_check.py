#!/usr/bin/env python3
"""Basic SEO checks for the landing pages, the occasion pages and the playlist pages (runs in CI).

    python3 tools/site/seo_check.py
"""
import json, os, re, sys, urllib.parse
from html.parser import HTMLParser
sys.stdout.reconfigure(encoding='utf-8'); sys.stderr.reconfigure(encoding='utf-8')

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LANGS = list(json.load(open(os.path.join(ROOT, 'site', 'landing.i18n.json'), encoding='utf-8')))
SITE = json.load(open(os.path.join(ROOT, 'site.config.json'), encoding='utf-8'))['canonical']
OCCASIONS = json.load(open(os.path.join(ROOT, 'site', 'occasions', 'occasions.json'), encoding='utf-8'))
PLAYLISTS = json.load(open(os.path.join(ROOT, 'site', 'playlists', 'playlists.json'), encoding='utf-8'))


class Page(HTMLParser):
    def __init__(self):
        super().__init__(); self.tags = []; self.text = {'title': '', 'h1': ''}; self._in = None
    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))
        if tag in self.text: self._in = tag
    def handle_endtag(self, tag):
        if tag == self._in: self._in = None
    def handle_data(self, d):
        if self._in: self.text[self._in] += d


def jpeg_size(path):
    """(width, height) from a JPEG's SOF header, or None if it is not a JPEG."""
    with open(path, 'rb') as f: b = f.read()
    if b[:2] != b'\xff\xd8': return None
    i = 2
    while i + 9 < len(b) and b[i] == 0xff:
        m, size = b[i + 1], int.from_bytes(b[i + 2:i + 4], 'big')
        if 0xc0 <= m <= 0xcf and m not in (0xc4, 0xc8, 0xcc):
            return int.from_bytes(b[i + 7:i + 9], 'big'), int.from_bytes(b[i + 5:i + 7], 'big')
        i += 2 + size
    return None


fails, n = [], 0
def check(ok, msg):
    global n; n += 1
    if not ok: fails.append(msg)


def page(path, label, url, alts, xdefault, ld_types):
    """One built page: <html lang>, title, description, h1, canonical, hreflang (alts: lang -> URL), OG, images, JSON-LD."""
    lang = label.split('/')[1]
    src = open(path, encoding='utf-8').read()
    p = Page(); p.feed(src)
    tags = lambda t, **kw: [a for g, a in p.tags if g == t and all(a.get(k) == v for k, v in kw.items())]
    title = p.text['title'].strip()
    desc = (tags('meta', name='description') or [{}])[0].get('content', '')
    check(tags('html') and tags('html')[0].get('lang') == lang, f'{label}: <html lang="{lang}">')
    check(10 <= len(title) <= 70, f'{label}: title 10–70 characters ({len(title)})')
    check(70 <= len(desc) <= 160, f'{label}: description 70–160 characters ({len(desc)})')
    check(len(tags('h1')) == 1 and p.text['h1'].strip(), f'{label}: exactly one non-empty <h1>')
    check([a.get('href') for a in tags('link', rel='canonical')] == [url], f'{label}: canonical is {url}')
    hl = {a.get('hreflang'): a.get('href') for a in tags('link', rel='alternate') if a.get('hreflang')}
    check(all(hl.get(l) == u for l, u in alts.items()) and hl.get('x-default') == xdefault, f'{label}: hreflang for every language + x-default')
    check(any(a.get('property') == 'og:url' and a.get('content') == url for a in tags('meta')), f'{label}: og:url')
    og = {a.get('property'): a.get('content', '') for a in tags('meta') if a.get('property', '').startswith('og:image')}
    img = os.path.join(ROOT, 'public', 'img', 'og', f'{lang}.jpg')
    check(og.get('og:image') == f'https://{SITE}/img/og/{lang}.jpg', f'{label}: og:image is https://{SITE}/img/og/{lang}.jpg')
    check(os.path.exists(img) and jpeg_size(img) == (1200, 630), f'{label}: public/img/og/{lang}.jpg is a 1200×630 JPEG')
    check(og.get('og:image:width') == '1200' and og.get('og:image:height') == '630', f'{label}: og:image:width/height 1200×630')
    check(og.get('og:image:alt', '').strip(), f'{label}: og:image:alt')
    imgs = tags('img')
    check(all('alt' in a for a in imgs), f'{label}: every image has alt')
    check(all(a.get('width') and a.get('height') for a in imgs), f'{label}: every image has width/height')
    lds = re.findall(r'<script type="application/ld\+json">(.*?)</script>', src, re.S)
    try: types = [json.loads(x)['@type'] for x in lds]
    except Exception: types = []
    check(set(ld_types) <= set(types), f'{label}: structured data ({", ".join(ld_types)})')
    check(not re.search(r'data-(?:t|list)="\w+"></', src) and '{{' not in src, f'{label}: all text is in the HTML')
    return tags


for lang in LANGS:
    tags = page(os.path.join(ROOT, 'public', lang, 'index.html'), f'/{lang}/', f'https://{SITE}/{lang}/',
                {l: f'https://{SITE}/{l}/' for l in LANGS}, f'https://{SITE}/', ('WebApplication', 'FAQPage'))
    links = {a.get('href') for a in tags('a')}
    for o, sl in OCCASIONS.items():
        check(f'/{lang}/{sl[lang]}/' in links, f'/{lang}/: links to the {o} page /{lang}/{sl[lang]}/')
    for p, m in PLAYLISTS.items():
        check(f'/{lang}/{m["slugs"][lang]}/' in links, f'/{lang}/: links to the {p} playlist page /{lang}/{m["slugs"][lang]}/')

# occasion pages: /<lang>/<slug>/, x-default is the English one
for o, sl in OCCASIONS.items():
    alts = {l: f'https://{SITE}/{l}/{sl[l]}/' for l in LANGS}
    for lang in LANGS:
        page(os.path.join(ROOT, 'public', lang, sl[lang], 'index.html'), f'/{lang}/{sl[lang]}/', alts[lang],
             alts, alts['en'], ('FAQPage', 'HowTo', 'BreadcrumbList'))

# playlist pages: like the occasion ones, plus the Play button, the Open link, no provider picture, and the occasion link both ways
for p, m in PLAYLISTS.items():
    sl = m['slugs']
    alts = {l: f'https://{SITE}/{l}/{sl[l]}/' for l in LANGS}
    play = '/host.html?playlist=' + urllib.parse.quote(m['url'], safe="-_.!~*'()")
    for lang in LANGS:
        label = f'/{lang}/{sl[lang]}/'
        tags = page(os.path.join(ROOT, 'public', lang, sl[lang], 'index.html'), label, alts[lang], alts, alts['en'], ('FAQPage', 'HowTo', 'BreadcrumbList'))
        links = {a.get('href') for a in tags('a')}
        check(play in links, f'{label}: a Play button to {play}')
        check(any(a.get('href') == m['url'] and a.get('target') == '_blank' and a.get('rel') == 'noopener' for a in tags('a')), f'{label}: an Open link to {m["url"]} (new tab, noopener)')
        check(not any(m['provider'].lower() in (a.get('src', '') + a.get('alt', '')).lower() for a in tags('img')), f'{label}: no {m["provider"]} picture')
        o = m.get('occasion')
        if o:
            check(f'/{lang}/{OCCASIONS[o][lang]}/' in links, f'{label}: links to the {o} occasion page')
            occ = os.path.join(ROOT, 'public', lang, OCCASIONS[o][lang], 'index.html')
            check(f'href="/{lang}/{sl[lang]}/"' in open(occ, encoding='utf-8').read(), f'/{lang}/{OCCASIONS[o][lang]}/: links to the {p} playlist page')

print(f'{n - len(fails)}/{n} SEO checks passed')
for f in fails: print('- ❌', f)
sys.exit(1 if fails else 0)
