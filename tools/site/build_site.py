#!/usr/bin/env python3
"""Build the landing page, the occasion pages and the playlist pages in every language as plain HTML (good for search engines).

    python3 tools/site/build_site.py          # writes public/<lang>/index.html, public/<lang>/<slug>/index.html and public/index.html
    python3 tools/site/build_site.py --check  # fails if the committed pages are out of date (CI)

Sources:
  site/landing.template.html   layout; elements with data-t="key" get the text
  site/landing.i18n.json       texts per language (add a language = add a block here)
  site/occasion.template.html  layout of the occasion and playlist pages (Christmas…); shared strings come from the landing's
  site/occasions/              occasions.json (id -> URL slug per language) and <id>/occasion.json (texts); see its README
  site/playlists/              playlists.json (id -> URL, provider, players, slugs) and <id>/playlist.json (texts); see its README.
                               Playlist pages use the occasion template too, with the landing's how-it-works steps
  site.config.json             canonical domain
  site/skins/skins.json        default skin: the hero screenshots are /img/skins/<default>/<lang>/ ({{skin}}, {{lang}})
  public/img/og/<lang>.jpg     share image (og:image) per language, made by tools/site/og_images.py; the build fails if one is missing

The pages contain the final text (no JavaScript needed to read them), their own title and
description, canonical and hreflang links, Open Graph tags and structured data (JSON-LD).
"""
import html, json, os, re, shutil, sys, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TEMPLATE = os.path.join(ROOT, 'site', 'landing.template.html')
STRINGS = os.path.join(ROOT, 'site', 'landing.i18n.json')
OCC_TEMPLATE = os.path.join(ROOT, 'site', 'occasion.template.html')
OCC_DIR = os.path.join(ROOT, 'site', 'occasions')
OCC_KEYS = ['linkLabel', 'metaTitle', 'metaDesc', 'ogDesc', 'h1', 'lead', 'introTitle', 'intro', 'howTitle', 'howLead',
            *[f's{i}{k}' for i in range(1, 5) for k in 'tp'], 'ideasTitle', 'ideas', 'faq', 'cta', 'finalTitle', 'finalLead']
PL_DIR = os.path.join(ROOT, 'site', 'playlists')
PL_KEYS = ['linkLabel', 'metaTitle', 'metaDesc', 'ogDesc', 'h1', 'lead', 'introTitle', 'intro', 'faq', 'finalTitle', 'finalLead']
PLAYER_TIERS = (4, 8, 12, 20, 30)      # README "Songs and players go together"
SLUG = r'[a-z0-9]+(-[a-z0-9]+)*'
CONFIG = os.path.join(ROOT, 'site.config.json')
DEFAULT = 'en'                         # x-default (search engines, unknown languages)
OG_DIR = os.path.join(ROOT, 'public', 'img', 'og')    # share images, from tools/site/og_images.py
SKIN = json.load(open(os.path.join(ROOT, 'site', 'skins', 'skins.json'), encoding='utf-8'))['default']
OG_LOCALE = {'en': 'en_US', 'es': 'es_ES', 'fr': 'fr_FR', 'de': 'de_DE', 'it': 'it_IT', 'nl': 'nl_NL', 'pl': 'pl_PL', 'sk': 'sk_SK'}
esc = lambda s: html.escape(str(s), quote=True)


def head(lang, t, langs, site):
    url = f'https://{site}/{lang}/'
    alts = '\n'.join(f'<link rel="alternate" hreflang="{l}" href="https://{site}/{l}/">' for l in langs)
    alts += f'\n<link rel="alternate" hreflang="x-default" href="https://{site}/">'
    app = {
        '@context': 'https://schema.org', '@type': 'WebApplication', 'name': 'Meca Bingo', 'alternateName': 'MecaBingo', 'url': url,
        'description': t['metaDesc'], 'inLanguage': lang, 'applicationCategory': 'GameApplication',
        'operatingSystem': 'Any (web browser)', 'isAccessibleForFree': True,
        'image': f'https://{site}/img/og/{lang}.jpg', 'screenshot': f'https://{site}/img/host.jpg',
        'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'EUR'},
    }
    # the site's name for Google (site name, brand searches): people also write it as one word
    web = {
        '@context': 'https://schema.org', '@type': 'WebSite', 'name': 'Meca Bingo',
        'alternateName': ['MecaBingo', site], 'url': f'https://{site}/', 'inLanguage': lang,
    }
    return meta(lang, t, langs, url, alts, site, (web, app, faq_ld(lang, t), howto_ld(lang, t)))


def faq_ld(lang, t):
    return {
        '@context': 'https://schema.org', '@type': 'FAQPage', 'inLanguage': lang,
        'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in t['faq']],
    }


def howto_ld(lang, t):
    return {
        '@context': 'https://schema.org', '@type': 'HowTo', 'name': t['howTitle'], 'description': t['howLead'], 'inLanguage': lang,
        'step': [{'@type': 'HowToStep', 'position': i, 'name': t[f's{i}t'], 'text': t[f's{i}p']} for i in range(1, 5)],
    }


# title, description, canonical, hreflang (alts), icons, Open Graph and the JSON-LD blocks (lds)
def meta(lang, t, langs, url, alts, site, lds):
    og_alts = '\n'.join(f'<meta property="og:locale:alternate" content="{OG_LOCALE.get(l, l)}">' for l in langs if l != lang)
    ld = '\n'.join(f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in lds)
    return f'''<title>{esc(t['metaTitle'])}</title>
<meta name="description" content="{esc(t['metaDesc'])}">
<link rel="canonical" href="{url}">
{alts}
<link rel="icon" href="/favicon.png">
<link rel="apple-touch-icon" href="/img/logo.png">
<meta name="theme-color" content="#ffffff" data-fixed>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Meca Bingo">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{esc(t['metaTitle'])}">
<meta property="og:description" content="{esc(t['ogDesc'])}">
<meta property="og:image" content="https://{site}/img/og/{lang}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{esc('Meca Bingo: ' + t['heroTitle'])}">
<meta property="og:locale" content="{OG_LOCALE.get(lang, lang)}">
{og_alts}
<meta name="twitter:card" content="summary_large_image">
{ld}'''


def langs_menu(lang, L, href):
    return ''.join(f'<a href="{href(l)}" hreflang="{l}" lang="{l}"' + (' aria-current="page"' if l == lang else '') + f'>{esc(L[l]["langName"])}</a>' for l in L)


def faq_html(t):
    return ''.join(f'<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>' for q, a in t['faq'])


# {{key}} and data-t="key" get the text ({{lang}}, {{skin}}: the language, the default skin), pictures get their WebP;
# fails if anything is left unfilled
def fill(s, lang, t, where):
    s = re.sub(r'\{\{(\w+)\}\}', lambda m: esc({'lang': lang, 'skin': SKIN}.get(m.group(1)) or t[m.group(1)]), s)
    # data-t="key": fill the element's text
    s = re.sub(r'(<(\w+)\b[^>]*\bdata-t="(\w+)"[^>]*>)(</\2>)', lambda m: m.group(1) + esc(t[m.group(3)]) + m.group(4), s)
    # modern image format with the JPEG as fallback
    s = re.sub(r'<img ([^>]*?)src="(/img/(?:skins/[\w-]+/\w+/)?(?:host|player|moment))\.jpg"([^>]*)>',
               lambda m: f'<picture><source srcset="{m.group(2)}.webp" type="image/webp"><img {m.group(1)}src="{m.group(2)}.jpg"{m.group(3)}></picture>', s)
    left = re.findall(r'\{\{\w+\}\}|data-t="\w+"></', s)
    if left: raise SystemExit(f'{where}: unfilled {left[:5]}')
    return s


def render(lang, L, site, occ, pls):
    t = L[lang]
    slugs, texts = occ
    s = open(TEMPLATE, encoding='utf-8').read()
    s = s.replace('{{HEAD}}', head(lang, t, list(L), site))
    s = s.replace('{{LANGS}}', langs_menu(lang, L, lambda l: f'/{l}/'))
    s = s.replace('{{OCCASIONS}}', ', '.join(f'<a href="/{lang}/{slugs[o][lang]}/">{esc(texts[o][lang]["linkLabel"])}</a>' for o in slugs))
    s = s.replace('{{PLAYLISTS}}', pl_links(lang, t, pls, pls[0])).replace('{{FAQ}}', faq_html(t))
    return fill(s, lang, t, lang)


def load_occasions(langs):
    """occasions.json (id -> slug per language) and every <id>/occasion.json, checked: every language, every key."""
    rel = 'site/occasions/occasions.json'
    slugs, texts = json.load(open(os.path.join(OCC_DIR, 'occasions.json'), encoding='utf-8')), {}
    for o, sl in slugs.items():
        if [l for l in langs if l not in sl]: raise SystemExit(f'{rel}: "{o}" has no slug for {", ".join(l for l in langs if l not in sl)}')
        bad = [s for s in sl.values() if not re.fullmatch(SLUG, s)]
        if bad: raise SystemExit(f'{rel}: "{o}": slugs use only a-z, 0-9 and "-": {bad}')
        path, rel_t = os.path.join(OCC_DIR, o, 'occasion.json'), f'site/occasions/{o}/occasion.json'
        if not os.path.exists(path): raise SystemExit(f'{rel_t}: missing')
        T = json.load(open(path, encoding='utf-8'))
        for l in langs:
            if l not in T: raise SystemExit(f'{rel_t}: no "{l}" block')
            miss = [k for k in OCC_KEYS if not T[l].get(k)]
            if miss: raise SystemExit(f'{rel_t}: "{l}" is missing {", ".join(miss)}')
        texts[o] = T
    for l in langs:
        used = [sl[l] for sl in slugs.values()]
        if len(set(used)) < len(used): raise SystemExit(f'{rel}: two occasions share a slug in "{l}"')
    return slugs, texts


def load_playlists(langs, occ):
    """playlists.json and every <id>/playlist.json, checked: fields, every language, every key, slugs."""
    rel = 'site/playlists/playlists.json'
    rows, texts = json.load(open(os.path.join(PL_DIR, 'playlists.json'), encoding='utf-8')), {}
    for p, m in rows.items():
        if not re.fullmatch(r'https?://[^\s"<>]+', m.get('url', '')): raise SystemExit(f'{rel}: "{p}": url must be an http(s) link')
        if not m.get('name') or not m.get('provider'): raise SystemExit(f'{rel}: "{p}": needs a name and a provider')
        if m.get('players') not in PLAYER_TIERS: raise SystemExit(f'{rel}: "{p}": players must be one of {PLAYER_TIERS} (README table)')
        if m.get('occasion') is not None and m['occasion'] not in occ[0]: raise SystemExit(f'{rel}: "{p}": no occasion "{m["occasion"]}"')
        sl = m.get('slugs', {})
        if [l for l in langs if l not in sl]: raise SystemExit(f'{rel}: "{p}" has no slug for {", ".join(l for l in langs if l not in sl)}')
        bad = [s for s in sl.values() if not re.fullmatch(SLUG, s)]
        if bad: raise SystemExit(f'{rel}: "{p}": slugs use only a-z, 0-9 and "-": {bad}')
        path, rel_t = os.path.join(PL_DIR, p, 'playlist.json'), f'site/playlists/{p}/playlist.json'
        if not os.path.exists(path): raise SystemExit(f'{rel_t}: missing')
        T = json.load(open(path, encoding='utf-8'))
        for l in langs:
            if l not in T: raise SystemExit(f'{rel_t}: no "{l}" block')
            miss = [k for k in PL_KEYS if not T[l].get(k)]
            if miss: raise SystemExit(f'{rel_t}: "{l}" is missing {", ".join(miss)}')
        texts[p] = T
    for l in langs:
        used = [m["slugs"][l] for m in rows.values()]
        if len(set(used)) < len(used): raise SystemExit(f'{rel}: two playlists share a slug in "{l}"')
        clash = set(used) & {sl[l] for sl in occ[0].values()}
        if clash: raise SystemExit(f'{rel}: "{l}" slug {", ".join(sorted(clash))} is also an occasion slug')
    return rows, texts


# one line of a list of links (.rows): the name, big, and a short fact about it
def row(href, name, fact=''):
    return f'<a href="{href}"><b>{esc(name)}</b>' + (f'<span>{esc(fact)}</span>' if fact else '') + '</a>'


def pl_links(lang, T, pls, ids):
    return ''.join(row(f'/{lang}/{pls[0][p]["slugs"][lang]}/', pls[1][p][lang]['linkLabel'], T['playlistPlayers'].replace('{n}', str(pls[0][p]['players']))) for p in ids)


def host_link(url):
    return '/host.html?playlist=' + urllib.parse.quote(url, safe="-_.!~*'()")   # = encodeURIComponent


# a link block (title, lead, .rows) between the page's sections; more: HTML after the list
def links_block(id_, title, lead, links, more=''):
    return f'<section class="ticket" id="{id_}"><div class="in"><h2 class="t">{esc(title)}</h2><p class="lead">{esc(lead)}</p><div class="rows">{links}</div>{more}</div></section>' if links else ''


# occasion pages (kind "occasion") and playlist pages (kind "playlist") share the template
def render_page(kind, o, lang, L, site, occ, pls):
    slugs, texts = (occ[0], occ[1]) if kind == 'occasion' else ({p: m['slugs'] for p, m in pls[0].items()}, pls[1])
    sl = slugs[o]
    url = f'https://{site}/{lang}/{sl[lang]}/'
    T = L[lang]
    t = {**T, **texts[o][lang], 'pageUrl': url, 'ctaHref': '/host.html'}   # the landing's shared strings (nav, footer, steps…), then the page's
    facts = open_ = note = ''
    if kind == 'occasion':
        ideas = f'<section class="ticket yellow" id="ideas"><div class="in"><h2 class="t">{esc(t["ideasTitle"])}</h2><div class="ideas">' + ''.join(
            f'<div><h3>{esc(a)}</h3><p>{esc(b)}</p></div>' for a, b in t['ideas']) + '</div></div></section>'
        related = links_block('playlists', T['playlistsTitle'], T['playlistsLead'], pl_links(lang, T, pls, [p for p, m in pls[0].items() if m.get('occasion') == o]))
    else:
        m, sub = pls[0][o], lambda k: T[k].replace('{provider}', m['provider']).replace('{name}', m['name']).replace('{n}', str(m['players']))
        t.update(cta=T['playlistPlay'], ctaHref=host_link(m['url']), faq=t['faq'] + [[sub('playlistFaqChangeQ'), sub('playlistFaqChangeA')], [sub('playlistFaqOtherQ'), sub('playlistFaqOtherA')]])
        facts = f'<ul class="facts"><li>{esc(sub("playlistSource"))}</li><li>{esc(sub("playlistPlayers"))}</li></ul>'
        open_ = f'<a class="btn" href="{esc(m["url"])}" target="_blank" rel="noopener">{esc(sub("playlistOpen"))}</a>'
        note = f'<p class="note">{esc(sub("playlistNote"))}</p>'
        ideas = ''
        oc = m.get('occasion')
        related = (links_block('occasion', T['occasionsTitle'], T['occasionsLead'], row(f'/{lang}/{occ[0][oc][lang]}/', occ[1][oc][lang]['linkLabel'])) if oc else '') \
            + links_block('playlists', T['playlistsTitle'], T['playlistsLead'], pl_links(lang, T, pls, [p for p in pls[0] if p != o]),
                          f'<p class="party"><a href="/{lang}/#playlists">{esc(T["playlistsBack"])}</a></p>')
    alts = '\n'.join(f'<link rel="alternate" hreflang="{l}" href="https://{site}/{l}/{sl[l]}/">' for l in L)
    alts += f'\n<link rel="alternate" hreflang="x-default" href="https://{site}/{DEFAULT}/{sl[DEFAULT]}/">'
    crumbs = {
        '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Meca Bingo', 'item': f'https://{site}/{lang}/'},
                            {'@type': 'ListItem', 'position': 2, 'name': t['linkLabel'], 'item': url}],
    }
    s = open(OCC_TEMPLATE, encoding='utf-8').read()
    s = s.replace('{{HEAD}}', meta(lang, t, list(L), url, alts, site, (faq_ld(lang, t), howto_ld(lang, t), crumbs)))
    s = s.replace('{{LANGS}}', langs_menu(lang, L, lambda l: f'/{l}/{sl[l]}/'))
    s = s.replace('{{FACTS}}', facts).replace('{{OPEN}}', open_).replace('{{NOTE}}', note)
    s = s.replace('{{INTRO}}', ''.join(f'<p class="lead">{esc(p)}</p>' for p in t['intro']))
    s = s.replace('{{IDEAS}}', ideas).replace('{{RELATED}}', related)
    s = s.replace('{{FAQ}}', faq_html(t))
    return fill(s, lang, t, f'{o}/{lang}')


def root_page(L):
    # Only used when the files are served without the Worker (local tests); the Worker sends "/"
    # to /<lang>/ by itself, using the browser's language.
    langs = json.dumps(list(L))
    return f'''<!DOCTYPE html>
<html lang="{DEFAULT}"><head><meta charset="utf-8"><title>Meca Bingo</title>
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=/{DEFAULT}/">
<script>const L = {langs}, l = (navigator.language || '').slice(0, 2); location.replace('/' + (L.includes(l) ? l : '{DEFAULT}') + '/');</script>
</head><body><a href="/{DEFAULT}/">Meca Bingo</a></body></html>
'''


def build():
    L = json.load(open(STRINGS, encoding='utf-8'))
    site = json.load(open(CONFIG, encoding='utf-8'))['canonical']
    occ = load_occasions(list(L))
    pls = load_playlists(list(L), occ)
    miss = [l for l in L if not os.path.exists(os.path.join(OG_DIR, f'{l}.jpg'))]
    if miss: raise SystemExit(f'public/img/og/: no share image for {", ".join(miss)}; run: python3 tools/site/og_images.py {" ".join(miss)}')
    out = {os.path.join('public', l, 'index.html'): render(l, L, site, occ, pls) for l in L}
    for o, sl in occ[0].items():
        out.update({os.path.join('public', l, sl[l], 'index.html'): render_page('occasion', o, l, L, site, occ, pls) for l in L})
    for p, m in pls[0].items():
        out.update({os.path.join('public', l, m['slugs'][l], 'index.html'): render_page('playlist', p, l, L, site, occ, pls) for l in L})
    out[os.path.join('public', 'index.html')] = root_page(L)
    return out, list(L)


def leftovers(pages, langs):
    """Folders under public/<lang>/ that no page writes any more (an occasion or playlist removed or renamed)."""
    return [os.path.join('public', l, d) for l in langs if os.path.isdir(os.path.join(ROOT, 'public', l))
            for d in sorted(os.listdir(os.path.join(ROOT, 'public', l)))
            if os.path.isdir(os.path.join(ROOT, 'public', l, d)) and os.path.join('public', l, d, 'index.html') not in pages]


if __name__ == '__main__':
    pages, langs = build()
    old = leftovers(pages, langs)
    if '--check' in sys.argv:
        stale = [p for p, c in pages.items() if not os.path.exists(os.path.join(ROOT, p)) or open(os.path.join(ROOT, p), encoding='utf-8').read() != c]
        if stale or old:
            print('Out of date, run: python3 tools/site/build_site.py\n  ' + '\n  '.join(stale + [d + ' (no longer built: remove it)' for d in old])); sys.exit(1)
        print('landing, occasion and playlist pages up to date'); sys.exit(0)
    for p, c in pages.items():
        os.makedirs(os.path.dirname(os.path.join(ROOT, p)), exist_ok=True)
        open(os.path.join(ROOT, p), 'w', encoding='utf-8').write(c)
        print('wrote', p)
    for d in old:
        shutil.rmtree(os.path.join(ROOT, d)); print('removed', d)
