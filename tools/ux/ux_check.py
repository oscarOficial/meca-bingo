#!/usr/bin/env python3
"""Automatic UX/UI check for Meca Bingo.

Plays a small game in a headless browser (host + player, ?net=local), takes screenshots of every
screen on several devices and runs layout checks. Results go to ux-report/ (report.md + PNGs).
Exit code 1 if a check fails, so CI marks the commit.

    pip install playwright && python -m playwright install chromium
    python3 tools/ux/ux_check.py            # uses ./public, port 8099
    CHROME=/usr/bin/google-chrome python3 tools/ux/ux_check.py
    SKIN=flamenco-fair python3 tools/ux/ux_check.py   # check one skin (default: dance-floor); report in ux-report/
    EVENT=test python3 tools/ux/ux_check.py   # with a special event on; meant for hidden or out-of-season events
                                              # (the saved choice only holds while no shown event is in season)
    UX_PORT=8098 python3 tools/ux/ux_check.py # another port, e.g. to run two checks at once
    UX_OUT=/tmp/ux2 UX_PORT=8098 python3 tools/ux/ux_check.py  # and its own report folder, so the
                                              # two runs don't delete each other's screenshots
    UX_ONLY=player python3 tools/ux/ux_check.py  # only one area: host, player or landing (default: all);
                                              # the host is still driven to make the player's game
"""
import datetime, functools, http.server, json, os, re, sys, threading, time, urllib.parse
from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout
sys.stdout.reconfigure(encoding='utf-8'); sys.stderr.reconfigure(encoding='utf-8')

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.abspath(os.environ['UX_OUT']) if os.environ.get('UX_OUT') else os.path.join(ROOT, 'ux-report')
SONGS = open(os.path.join(os.path.dirname(__file__), 'songs.txt'), encoding='utf-8').read()
SONG_LIST = SONGS.rstrip('\n') + '\n' + '\n'.join(f'Extra Song {i} - Extra Artist' for i in range(20))  # enough songs for 30 players
PORT = int(os.environ.get('UX_PORT', 8099))
EVENT = os.environ.get('EVENT')
SECTIONS = ('host', 'player', 'landing')
ONLY = os.environ.get('UX_ONLY', '')
if ONLY and ONLY not in SECTIONS: sys.exit(f"UX_ONLY={ONLY}: use one of {', '.join(SECTIONS)} (or leave it unset for all)")
# pages see this date, outside every event's season, so the result is the same on any day of the
# year: no event unless EVENT= picks one (an event in season would override it)
OFF_SEASON = datetime.datetime(2026, 6, 15, 12)
DEVICES = {  # name: (width, height)
    'phone-portrait': (375, 740), 'phone-small': (320, 600), 'phone-landscape': (740, 375),
    'tablet': (820, 1180), 'desktop': (1366, 850)
}
MIN_TAP = 40  # px, smallest acceptable tap target
results = []
section = 'host'  # the area the next checks and screenshots belong to; under UX_ONLY the others record nothing

def on(s):
    return not ONLY or ONLY == s

def part(s):
    global section; section = s

def check(name, ok, detail=''):
    if on(section): results.append((name, bool(ok), detail))

# Layout checks run inside the page
JS_CHECKS = r"""
(() => {
  const out = {};
  out.hscroll = document.documentElement.scrollWidth - innerWidth;
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  out.overflowCells = [...document.querySelectorAll('.cell[data-i]')].filter(c => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1).map(c => c.innerText.slice(0, 30));
  out.smallTaps = [...document.querySelectorAll('button, a.btn, .cell[data-i], [data-c], [data-s]')].filter(vis)
    .filter(e => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) < %MIN%; }).map(e => (e.id || e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)).slice(0, 8);
  out.minFont = Math.min(...[...document.querySelectorAll('.cell[data-i] .tt')].filter(vis).map(e => parseFloat(getComputedStyle(e).fontSize)), 99);
  // fixed bars covering the card, measured at the end of the page: on a page taller than the
  // screen the bar covers rows while scrolling, but the last row must come out from under it
  const bar = document.getElementById('callbar');
  if (bar && vis(bar)) {
    const y = scrollY; scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    const b = bar.getBoundingClientRect(); out.coveredCells = [...document.querySelectorAll('.cell[data-i]')].filter(c => { const r = c.getBoundingClientRect(); return r.bottom > b.top + 8 && r.top < b.top; }).length;
    scrollTo({ top: y, behavior: 'instant' });
  }
  return out;
})()
""".replace('%MIN%', str(MIN_TAP))

# A dropdown (details.dd): is it open, its arrow's rotate, where its list is and the sideways scroll
DROPDOWN_JS = r"""
(() => {
  const d = document.querySelector('%SEL%'), r = d.querySelector('.dd-pop').getBoundingClientRect();
  return { left: Math.round(r.left), right: Math.round(innerWidth - r.right), open: d.open,
    rot: getComputedStyle(d.querySelector('summary'), '::after').rotate, hscroll: document.documentElement.scrollWidth - innerWidth };
})()
"""
# Chips (.svc, .pill) whose text is below WCAG AA (4.5:1) on their effective background:
# own background-color composited over the ancestors' until one is opaque, --page as the last fallback
CHIP_CONTRAST_JS = r"""
(() => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#0000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (f, b) => { const a = f[3] + b[3] * (1 - f[3]); return a ? [0, 1, 2].map(i => (f[i] * f[3] + b[i] * b[3] * (1 - f[3])) / a).concat(a) : [0, 0, 0, 0]; };
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const page = rgba(getComputedStyle(document.documentElement).getPropertyValue('--page').trim() || '#fff');
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  return [...document.querySelectorAll('.svc, .pill')].filter(vis).map(e => {
    let bg = [0, 0, 0, 0];
    for (let n = e; n && bg[3] < 1; n = n.parentElement) bg = over(bg, rgba(getComputedStyle(n).backgroundColor));
    if (bg[3] < 1) bg = over(bg, [...page.slice(0, 3), 1]);
    const fg = over(rgba(getComputedStyle(e).color), bg), [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    return { text: e.textContent.trim().slice(0, 24) || e.id, ratio: Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100 };
  }).filter(c => c.ratio < 4.5);
})()
"""

def chip_contrast(page, label):
    low = page.evaluate(CHIP_CONTRAST_JS)
    check(f'{label}: chip text contrast ≥ 4.5:1', not low, ', '.join(f"{c['text']} {c['ratio']}:1" for c in low))

MENU_ROT = "getComputedStyle(document.querySelector('%SEL% > summary'), '::after').rotate"

# the arrow's turn has ended (by then the list has been moved off the screen edges too)
MENU_IDLE = "!document.querySelector('.prefs > summary').getAnimations({subtree: true}).length"

# the event list is open, its arrow has turned and the list has been moved inside the screen
EVENT_OPEN = """(() => { const m = document.getElementById('eventMenu'), p = document.getElementById('eventPick').getBoundingClientRect(), r = getComputedStyle(document.getElementById('eventCur'), '::after').rotate;
  return m.open && !['none', '0deg', ''].includes(r) && !m.getAnimations({subtree: true}).length && p.left >= 0 && p.right <= innerWidth; })()"""

VISIBLE = "!!document.getElementById('%s')?.getClientRects().length"
# the host setup step: current one in the indicator, step blocks on screen, Next (hidden/disabled/enabled), the saved step
STEP_JS = """(() => { const c = document.querySelector('#stepper [aria-current=step]'), n = document.getElementById('stepNext');
  return { cur: c ? +c.dataset.go : 0, shown: [...document.querySelectorAll('#step2 [data-step]')].filter(e => e.getClientRects().length).map(e => +e.dataset.step),
    next: !n.getClientRects().length ? 'hidden' : n.disabled ? 'disabled' : 'enabled', label: document.getElementById('stepNav').getAttribute('aria-label'),
    saved: JSON.parse(localStorage.getItem('meca-host') || '{}').setupStep }; })()"""

def step_is(page, k, label):
    r = page.evaluate(STEP_JS)
    check(f'{label}: on step {k} of 4, only its cards shown', r['cur'] == k and r['shown'] == [k] and r['label'] == f'Step {k} of 4', str(r))
    return r

def next_step(page):
    page.click('#stepNext'); time.sleep(0.2)

def step_shot(page, k):
    vp = page.viewport_size; w, h = DEVICES['phone-portrait']; page.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
    shot(page, f'host-step-{k}-phone'); page_checks(page, f'host step {k} (phone-portrait)')
    page.set_viewport_size(vp); time.sleep(0.2)
# photo moment shown, not fading, entry animations done (the photo's slow zoom `kb` runs for the whole moment)
MOMENT_UP = """(() => { const m = document.getElementById('moment');
  return m.classList.contains('on') && !m.classList.contains('out') && m.getAnimations({subtree: true}).every(a => a.animationName === 'kb' || a.playState === 'finished'); })()"""

def settle(page, cond, timeout=3000):
    """Wait until a JS condition holds (an animation ended, a menu closed); the check reports it if not."""
    try: page.wait_for_function(cond, timeout=timeout)
    except PWTimeout: pass

def page_checks(page, label, card=False):
    if not on(section): return
    r = page.evaluate(JS_CHECKS)
    check(f'{label}: no sideways scroll', r['hscroll'] <= 1, f"{r['hscroll']}px wider than the screen")
    if card:
        check(f'{label}: song names fit their cell', not r['overflowCells'], ', '.join(r['overflowCells']))
        check(f'{label}: song names readable (≥ 9px)', r['minFont'] >= 9, f"smallest {r['minFont']}px")
        check(f'{label}: call button does not cover the card', not r.get('coveredCells'), f"{r.get('coveredCells')} cells under the button")
    small = [s for s in r['smallTaps'] if not s.startswith(('lang', 'fs', 'snap'))]
    check(f'{label}: tap targets ≥ {MIN_TAP}px', not small, ', '.join(small))
    chip_contrast(page, label)

# The leave confirmation (#modal, a native <dialog>): open with Cancel focused, Tab kept inside, Escape = Cancel
MODAL_JS = r"""
(() => { const d = document.getElementById('modal');
  return { open: d.open, modal: d.matches(':modal'), focus: document.activeElement.id,
    aria: [d.getAttribute('role'), d.getAttribute('aria-modal'), d.getAttribute('aria-labelledby'), d.getAttribute('aria-describedby')].join(' ') }; })()
"""

def confirm_checks(page, label, screen, shot_name, small=False):
    url = page.url
    page.click('#homeLink'); settle(page, "document.getElementById('modal').open")
    m = page.evaluate(MODAL_JS)
    check(f'{label}: leave confirmation opens as a modal dialog', m['open'] and m['modal'], str(m))
    check(f'{label}: confirmation is an alertdialog labelled by its title and text', m['aria'] == 'alertdialog true mTitle mText', m['aria'])
    check(f'{label}: confirmation focuses Cancel', m['focus'] == 'mNo', m['focus'])
    page.keyboard.press('Tab'); page.keyboard.press('Tab')
    check(f'{label}: Tab stays inside the confirmation', page.evaluate("document.getElementById('modal').contains(document.activeElement)"), page.evaluate('document.activeElement.id'))
    page.keyboard.press('Shift+Tab'); page.keyboard.press('Shift+Tab')
    check(f'{label}: Shift+Tab stays inside the confirmation', page.evaluate("document.getElementById('modal').contains(document.activeElement)"), page.evaluate('document.activeElement.id'))
    if screen == '#game':
        behind = page.evaluate("(() => { const b = document.getElementById('endBtn'); b.focus(); return [b.matches(':focus'), document.activeElement.id]; })()")
        check(f'{label}: page behind the confirmation is inert', not behind[0], str(behind))
    shot(page, shot_name); page_checks(page, f'{label} confirmation')
    if small:
        vp = page.viewport_size; w, h = DEVICES['phone-small']; page.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
        page_checks(page, f'{label} confirmation (phone-small)'); page.set_viewport_size(vp); time.sleep(0.2)
    page.keyboard.press('Escape'); time.sleep(0.2)
    after = page.evaluate(f"[document.getElementById('modal').open, document.activeElement.id, !document.querySelector('{screen}').classList.contains('hidden')]")
    check(f'{label}: Escape closes the confirmation, back on the opener, still in the game', not after[0] and after[1] == 'homeLink' and after[2] and page.url == url, str(after) + ' ' + page.url)

# The verdict stage after a call: the claimed card, its marks and wrong cells, inside the viewport
STAGE_JS = r"""
(() => {
  const st = document.getElementById('stage'), card = st.querySelector('.scard'), stamp = st.querySelector('.stamp');
  const inV = e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5; };
  const cells = [...card.querySelectorAll('.sc')], songs = cells.filter(c => c.querySelector('.tt')), s = st.getBoundingClientRect(), k = stamp.getBoundingClientRect();
  return { on: st.classList.contains('on') && getComputedStyle(st).display !== 'none', fmt: card.className, songs: songs.length, cells: cells.length,
    marked: card.querySelectorAll('.sc.on').length, wrong: card.querySelectorAll('.sc.wrong').length, cardIn: inV(card), stampIn: inV(stamp),
    stampOff: !cells.some(e => { const r = e.getBoundingClientRect(); return k.left < r.right && k.right > r.left && k.top < r.bottom && k.bottom > r.top; }), stamp: stamp.textContent, nope: I18N.get(document.documentElement.lang).nope,
    scroll: Math.max(document.documentElement.scrollWidth - innerWidth, st.scrollWidth - st.clientWidth, st.scrollHeight - st.clientHeight),
    minFont: Math.min(...songs.map(e => parseFloat(getComputedStyle(e.querySelector('.tt')).fontSize))),
    over: songs.filter(e => { const a = e.getBoundingClientRect(), b = e.querySelector('.tt').getBoundingClientRect(); return b.left < a.left - 2 || b.right > a.right + 2 || b.top < a.top - 2 || b.bottom > a.bottom + 2; }).map(e => e.textContent.slice(0, 30)),
    // a word whose letters sit on two lines was split mid-word (tops a line apart; the card is slightly rotated)
    split: songs.flatMap(e => { const t = e.querySelector('.tt'), n = t.firstChild, h = parseFloat(getComputedStyle(t).fontSize) / 2, out = [], re = /\S+/g; let m;
      while (n && (m = re.exec(n.data))) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length);
        const tops = [...g.getClientRects()].filter(r => r.width > 0).map(r => r.top); if (Math.max(...tops) - Math.min(...tops) > h) out.push(m[0]); } return out; }),
    wrongTitle: [...card.querySelectorAll('.sc.wrong .tt')].every(e => getComputedStyle(e).opacity === '1' && e.getBoundingClientRect().width > 0) };
})()
"""

def stage_checks(page, label, min_font):
    r = page.evaluate(STAGE_JS)
    check(f'{label}: stage shown with the claimed 5x5 card', r['on'] and 'us' in r['fmt'].split() and r['cells'] == 25 and r['songs'] == 25, f"on={r['on']} {r['fmt']} cells={r['cells']} songs={r['songs']}")
    check(f'{label}: both marks of the player shown, at least one crossed as wrong', r['marked'] == 2 and r['wrong'] >= 1, f"marked={r['marked']} wrong={r['wrong']}")
    check(f'{label}: NOPE stamp shown, covering no card cell', r['stamp'] == r['nope'] and r['stampOff'], f"{r['stamp']!r} off the cells={r['stampOff']}")
    check(f'{label}: card and stamp inside the viewport, no scroll', r['cardIn'] and r['stampIn'] and r['scroll'] <= 1, f"card={r['cardIn']} stamp={r['stampIn']} scroll={r['scroll']}px")
    check(f'{label}: song titles ≥ {min_font}px and fit their cell', r['minFont'] >= min_font and not r['over'], f"smallest {r['minFont']}px; over: {', '.join(r['over'])}")
    check(f'{label}: titles break between words only, wrong titles readable', not r['split'] and r['wrongTitle'], f"split: {', '.join(r['split'])}; wrong title readable={r['wrongTitle']}")

# The lyrics panel, with the extension faked on its own page and /api/lyrics mocked: no button and no request before a
# song; the line being sung follows the position messages, holds on pause, jumps on a seek; the words are shown as text;
# a spoiler line on the first open; a failed request can be retried; no jump back to the start before the next song;
# the song the extension hears wins over one marked by hand; Escape closes only the topmost layer
LYRICS_ANSWER = {'synced': [{'t': 0, 'text': 'First line of the song'}, {'t': 4, 'text': 'Second line of the song'}, {'t': 8, 'text': '<img src=x onerror="window.__xss=1">'},
                            {'t': 12, 'text': 'Fourth line after the seek'}, {'t': 16, 'text': ''}] + [{'t': 20 + 4 * i, 'text': f'Line number {i + 6} goes on and on'} for i in range(10)],
                 'plain': 'Plain words', 'instrumental': False}
LYRICS_JS = """(() => { const b = document.getElementById('lyrBody'), c = b.querySelector('p.cur'), r = c && c.getBoundingClientRect(), T = I18N.get(document.documentElement.lang);
  return { on: document.getElementById('lyrics').classList.contains('on'), btn: !!document.getElementById('lyricsBtn').getClientRects().length, timed: b.classList.contains('timed'),
    cur: [...b.children].indexOf(c), past: b.querySelectorAll('p.past').length, size: c ? parseFloat(getComputedStyle(c).fontSize) : 0, inView: !!r && r.top >= 0 && r.bottom <= innerHeight,
    note: document.getElementById('lyrNote').textContent, text: b.innerText.trim().slice(0, 60), focus: document.activeElement.id,
    warn: (e => e.getClientRects().length ? e.textContent : null)(document.getElementById('lyrWarn')),
    retry: (e => e ? Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height) : 0)(document.getElementById('lyrRetry')),
    T: [T.lyricsUnsynced, T.lyricsNone, T.lyricsInstrumental, T.lyricsSpoiler, T.lyricsError] }; })()"""

def lyrics_checks(browser, base):
    asked, fail = [], [True]
    def answer(route):
        u = route.request.url; asked.append(u)
        if 'Broken+Song' in u and fail[0]: return route.fulfill(status=502, content_type='application/json', body=json.dumps({'error': 'upstream'}))
        body = {'notFound': True} if 'Nothing+Here' in u else {'synced': [], 'plain': '', 'instrumental': True} if 'Instrumental+Song' in u else LYRICS_ANSWER
        route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
    lc = skinned(off_season(browser.new_context(viewport={'width': 1366, 'height': 850})))
    ly = watch(lc.new_page()); ly.route('**/api/lyrics*', answer)
    ly.goto(base + '/host.html?net=local'); ready(ly)
    look = ly.evaluate("[document.documentElement.dataset.skin, document.documentElement.dataset.event || null]")
    check('host lyrics: page in the skin and event of this run', look == [os.environ.get('SKIN', 'dance-floor'), EVENT], str(look))
    ly.click('#tOrPaste'); ly.fill('#paste', SONG_LIST); ly.click('#useList')
    ly.evaluate("(() => { const s = JSON.parse(localStorage.getItem('meca-host')); s.setupStep = 4; localStorage.setItem('meca-host', JSON.stringify(s)); })()"); ly.reload(); ready(ly)
    ly.click('#create'); settle(ly, "document.body.classList.contains('ingame')")
    check('host lyrics: no lyrics button before a song', not ly.evaluate(LYRICS_JS)['btn'])
    say = "(m => postMessage({ __mbExt: true, ts: Date.now(), ...m }, '*'))"
    ly.evaluate(say + "({ type: 'ready', version: 'test', open: true })")
    ly.evaluate(say + "({ type: 'track', title: 'Lyric Song', artist: 'Tester', pos: 5, dur: 200.4 })"); time.sleep(0.3)
    r = ly.evaluate(LYRICS_JS)
    check('host lyrics: the button shows with a song, the panel stays closed and nothing is asked until the host opens it', r['btn'] and not r['on'] and not asked, f"{r} asked={asked}")
    ly.click('#lyricsBtn'); settle(ly, "!!document.querySelector('#lyrBody p.cur')")
    ly.evaluate(say + "({ type: 'pos', pos: 5, dur: 200, playing: true })"); r = ly.evaluate(LYRICS_JS)   # the clock from here, however long the page took
    check('host lyrics: opens on the line being sung (5 s in: line 2), focus on its close button', r['on'] and r['timed'] and r['cur'] == 1 and r['past'] == 1 and r['focus'] == 'lyrClose', str(r))
    check('host lyrics: the first open says everyone watching sees the lyrics (touch screens never see the tooltip)', r['warn'] == r['T'][3], str(r))
    check('host lyrics: asks for the song with its title, artist and rounded length', len(asked) == 1 and all(x in asked[0] for x in ('title=Lyric+Song', 'artist=Tester', 'duration=200')), str(asked))
    xss = ly.evaluate("[window.__xss === undefined, !document.querySelector('#lyrBody img'), document.querySelectorAll('#lyrBody p')[2].textContent]")
    check('host lyrics: words with HTML are shown as text', xss[0] and xss[1] and xss[2] == LYRICS_ANSWER['synced'][2]['text'], str(xss))
    time.sleep(3.4); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: the highlight moves on as the song plays (8 s: line 3)', r['cur'] == 2, str(r))
    ly.evaluate(say + "({ type: 'pos', pos: 9, dur: 200, playing: false })"); time.sleep(3.6); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: paused, the highlight holds', r['cur'] == 2, str(r))
    ly.evaluate(say + "({ type: 'pos', pos: 40.5, dur: 200, playing: true })"); time.sleep(1)   # the smooth scroll
    r = ly.evaluate(LYRICS_JS)
    check('host lyrics: a seek jumps to its line, scrolled into view, readable on a TV', r['cur'] == 10 and r['inView'] and r['size'] >= 24, str(r))
    shot(ly, 'host-lyrics-desktop'); page_checks(ly, 'host lyrics (desktop)')
    low = ly.evaluate(CHIP_CONTRAST_JS.replace("'.svc, .pill'", "'#lyrBody p:not(.past), #lyrTitle, #lyrWarn'"))
    check('host lyrics: text contrast ≥ 4.5:1', not low, ', '.join(f"{c['text']} {c['ratio']}:1" for c in low))
    w, h = DEVICES['phone-portrait']; ly.set_viewport_size({'width': w, 'height': h}); time.sleep(0.4)
    shot(ly, 'host-lyrics-phone'); page_checks(ly, 'host lyrics (phone-portrait)')
    ly.set_viewport_size({'width': 1366, 'height': 850}); time.sleep(0.2)
    moment = "document.getElementById('moment').classList"
    ly.evaluate(moment + ".add('on')"); ly.keyboard.press('Escape'); time.sleep(0.2); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: Escape under the photo moment closes nothing (only the topmost layer)', r['on'] and ly.evaluate(moment + ".contains('on')"), str(r))
    ly.evaluate(moment + ".remove('on')")
    ly.keyboard.press('Escape'); time.sleep(0.2); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: Escape closes the panel, back on the lyrics button', not r['on'] and r['focus'] == 'lyricsBtn', str(r))
    # music the extension can't follow: the host marks the song, the lyrics show whole, without a highlight
    ly.click('#unlock'); ly.click('#todo .song >> nth=0'); ly.click('#lyricsBtn'); settle(ly, "document.getElementById('lyrBody').children.length > 3")
    r = ly.evaluate(LYRICS_JS)
    check('host lyrics: without timing (song marked by the host) the whole lyrics show, no highlight, with a note', r['on'] and not r['timed'] and r['cur'] == -1 and r['note'] == r['T'][0], str(r))
    check('host lyrics: the spoiler line shows only on the first open', r['warn'] is None, str(r))
    settle(ly, "!document.getElementById('lyrics').getAnimations().length"); shot(ly, 'host-lyrics-unsynced-desktop')
    ly.evaluate(say + "({ type: 'track', title: 'Nothing Here', artist: 'Nobody', pos: 1, dur: 100 })"); time.sleep(0.2); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: the music moves on to another song by itself: the panel closes, focus back on the lyrics button', not r['on'] and r['focus'] == 'lyricsBtn', str(r))
    ly.click('#lyricsBtn'); settle(ly, "!!document.querySelector('#lyrBody .lyrmsg') && !document.querySelector('#lyrBody').innerText.includes('…')")
    r = ly.evaluate(LYRICS_JS)
    check('host lyrics: no lyrics found says so', r['text'] == r['T'][1], str(r))
    ly.evaluate(say + "({ type: 'track', title: 'Broken Song', artist: 'Band', pos: 1, dur: 100 })"); time.sleep(0.2)
    ly.click('#lyricsBtn'); settle(ly, "!!document.getElementById('lyrRetry')"); r = ly.evaluate(LYRICS_JS)
    check(f'host lyrics: a failed request says so (not "no lyrics"), no note, with a retry button ≥ {MIN_TAP}px', r['text'].startswith(r['T'][4]) and r['T'][1] not in r['text'] and not r['note'] and r['retry'] >= MIN_TAP, str(r))
    settle(ly, "!document.getElementById('lyrics').getAnimations().length"); shot(ly, 'host-lyrics-error-desktop'); page_checks(ly, 'host lyrics error (desktop)')
    low = ly.evaluate(CHIP_CONTRAST_JS.replace("'.svc, .pill'", "'#lyrBody .lyrmsg, #lyrRetry'"))
    check('host lyrics: error text contrast ≥ 4.5:1', not low, ', '.join(f"{c['text']} {c['ratio']}:1" for c in low))
    w, h = DEVICES['phone-portrait']; ly.set_viewport_size({'width': w, 'height': h}); time.sleep(0.4)
    shot(ly, 'host-lyrics-error-phone'); page_checks(ly, 'host lyrics error (phone-portrait)')
    ly.set_viewport_size({'width': 1366, 'height': 850}); time.sleep(0.2)
    fail[0] = False; ly.click('#lyrRetry'); settle(ly, "document.getElementById('lyrBody').children.length > 3"); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: the retry button asks again and shows the lyrics', r['timed'] and r['cur'] >= 0 and sum('Broken+Song' in u for u in asked) == 2, f"{r} asked={asked}")
    ly.evaluate(say + "({ type: 'track', title: 'Instrumental Song', artist: 'Band', pos: 1, dur: 100 })"); time.sleep(0.2)
    ly.click('#lyricsBtn'); settle(ly, f"document.getElementById('lyrBody').innerText.trim() === I18N.get(document.documentElement.lang).lyricsInstrumental")
    r = ly.evaluate(LYRICS_JS)
    check('host lyrics: an instrumental song says so, no note', r['text'] == r['T'][2] and not r['note'], str(r))
    ly.click('#lyrClose'); time.sleep(0.2)
    check('host lyrics: the close button closes the panel', not ly.evaluate(LYRICS_JS)['on'])
    ly.click('#lyricsBtn'); time.sleep(0.2); ly.click('[data-ctl=next]'); time.sleep(0.2); r = ly.evaluate(LYRICS_JS)
    check('host lyrics: the next-song control closes the panel, focus stays on it', not r['on'] and ly.evaluate("document.activeElement.dataset.ctl") == 'next', str(r))
    # on a song change the player's position (~0 s) comes before the song itself (held 1.5 s by the extension)
    ly.evaluate(say + "({ type: 'track', title: 'Lyric Song', artist: 'Tester', pos: 20, dur: 200.4 })"); time.sleep(0.2)
    ly.click('#lyricsBtn'); settle(ly, "!!document.querySelector('#lyrBody p.cur')")
    ly.evaluate(say + "({ type: 'pos', pos: 0.3, dur: 200, playing: true })"); time.sleep(0.3); r1 = ly.evaluate(LYRICS_JS); time.sleep(1); r2 = ly.evaluate(LYRICS_JS)
    check('host lyrics: timed at ~20 s, a jump to 0 s waits for the next song (line 6 held, also 1 s later)', r1['cur'] == 5 and r2['cur'] == 5, f"{r1['cur']} {r2['cur']}")
    ly.evaluate(say + "({ type: 'track', title: 'Next Song', artist: 'Tester', pos: 12.5, dur: 180 })"); time.sleep(0.2)
    ly.click('#lyricsBtn'); settle(ly, "!!document.querySelector('#lyrBody p.cur')"); r1 = ly.evaluate(LYRICS_JS); time.sleep(2.6); r2 = ly.evaluate(LYRICS_JS)
    check('host lyrics: the next song applies at once (12.5 s: line 4), and the held jump is dropped', r1['cur'] == 3 and r2['cur'] >= 3, f"{r1['cur']} {r2['cur']}")
    ly.evaluate(say + "({ type: 'pos', pos: 0, dur: 180, playing: true })"); time.sleep(1); r1 = ly.evaluate(LYRICS_JS); time.sleep(1.8); r2 = ly.evaluate(LYRICS_JS)
    check('host lyrics: with no song after it, the jump to 0 s applies ~2.5 s later (the song started again)', r1['cur'] >= 3 and r2['cur'] == 0, f"{r1['cur']} {r2['cur']}")
    # the extension hears a song: marking another one by hand doesn't take the lyrics from it (syncExt re-reports it every 2 s)
    ly.click('#lyrClose'); n = len(asked); again = say + "({ type: 'track', title: 'Next Song', artist: 'Tester', pos: 30, dur: 180 })"
    ly.evaluate(again); ly.click('#unlock'); ly.click('#todo .song >> nth=0'); ly.click('#lyricsBtn'); time.sleep(0.3); r1 = ly.evaluate(LYRICS_JS)
    ly.evaluate(again); time.sleep(2.2); r2 = ly.evaluate(LYRICS_JS)
    check('host lyrics: a song marked by hand while the extension plays another leaves the lyrics on the heard one (2+ s)', all(r['on'] and r['timed'] and r['cur'] >= 0 for r in (r1, r2)) and len(asked) == n, f"{r1} {r2} asked={asked[n:]}")
    lc.close()

def paper_checks(browser, base):
    """Paper cards (cards.html): from the playlist to the PDF, without a game."""
    ctx = skinned(off_season(browser.new_context(viewport={'width': 1100, 'height': 900}, locale='en-US'))); pg = watch(ctx.new_page())
    errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(base + '/host.html?net=local'); ready(pg); pg.click('#paperLink'); pg.wait_for_url('**/cards.html'); ready(pg, 'window.FX && document.getElementById("printBtn").textContent')
    page_checks(pg, 'paper cards: playlist'); shot(pg, 'paper-start')
    ctx.route('**/api/playlist*', lambda r: r.fulfill(status=404, json={'error': 'empty', 'provider': 'spotify'}))
    pg.fill('#plUrl', 'https://open.spotify.com/playlist/x'); pg.click('#importBtn'); settle(pg, "document.getElementById('toast').classList.contains('on')")
    check('paper cards: a playlist that cannot be read says so', pg.is_visible('#start') and len(pg.inner_text('#toast')) > 10, pg.inner_text('#toast'))
    songs = [dict(zip(('title', 'artist'), l.split(' - ', 1))) for l in SONG_LIST.splitlines() if ' - ' in l]
    ctx.unroute('**/api/playlist*'); ctx.route('**/api/playlist*', lambda r: r.fulfill(json={'title': 'Paper <b>list</b>', 'provider': 'spotify', 'tracks': songs, 'url': 'https://open.spotify.com/playlist/x'}))
    pg.click('#importBtn'); settle(pg, VISIBLE % 'setup')
    check('paper cards: the playlist title is shown as text', pg.inner_text('#plTitle') == 'Paper <b>list</b>', pg.inner_text('#plTitle'))
    pg.fill('#name', '<i>Eloi</i>'); pg.fill('#count', '7'); pg.press('#count', 'Tab'); pg.evaluate('document.fonts.ready.then(() => 1)'); time.sleep(0.3)
    look = """(() => { const over = c => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1, all = q => [...document.querySelectorAll(q)];
      const cards = all('.pcard').map(p => [...p.querySelectorAll('.tt')].map(e => e.textContent));
      return { cards: cards.length, cells: cards.every(c => c.length === 25 && new Set(c).size === 25), alike: cards.length - new Set(cards.map(c => [...c].sort().join('|'))).size, first: cards[0].join('|'),
        cut: all('.cell').filter(over).map(c => c.innerText), small: Math.min(...all('.cell .tt').map(e => parseFloat(getComputedStyle(e).fontSize))), names: all('.pcard .pgame').every(e => e.textContent === '<i>Eloi</i>'),
        songs: all('.songs div').length, sheets: all('.sheet').length, spill: all('.sheet').filter(s => s.scrollHeight > s.clientHeight + 1).length }; })()"""
    pages = lambda: len(re.findall(rb'/Type\s*/Page\b', pg.pdf(prefer_css_page_size=True)))
    r = pg.evaluate(look); n = pages()
    check('paper cards: 7 different cards of 25 songs, with the name', r['cards'] == 7 and r['cells'] and not r['alike'] and r['names'], str({k: r[k] for k in ('cards', 'cells', 'alike', 'names')}))
    check('paper cards: every song fits its square (≥ 10px)', not r['cut'] and r['small'] >= 10, f"{r['cut']} smallest {r['small']}px")
    check("paper cards: the host's sheet lists every song", r['songs'] == len(songs) and not r['spill'], f"{r['songs']} of {len(songs)}, {r['spill']} sheets spill")
    check('paper cards: the PDF has one page per sheet (4 of cards + 1)', n == r['sheets'] == 5, f"{n} pages, {r['sheets']} sheets")
    page_checks(pg, 'paper cards: options (desktop)'); shot(pg, 'paper-cards', full=True)
    pg.reload(); ready(pg, "document.querySelector('.pcard')"); time.sleep(0.2); check('paper cards: reloading keeps the same cards', pg.evaluate(look)['first'] == r['first'])
    pg.click('#newBtn'); check('paper cards: "Different cards" changes them', pg.evaluate(look)['first'] != r['first'])
    pg.click('[data-per="1"]'); r = pg.evaluate(look); n = pages(); check('paper cards: one card per page', n == r['sheets'] == 8 and not r['cut'], f"{n} pages, {r['sheets']} sheets, {r['cut']}")
    pg.check('#ink'); low = pg.evaluate(CHIP_CONTRAST_JS.replace("'.svc, .pill'", "'.pgame, .pno, .plogo, .cell .tt, .cell .ar'")); check('paper cards: saving ink keeps every text readable', not low, str(low))
    pg.uncheck('#ink'); pg.fill('#count', '99'); pg.press('#count', 'Tab'); check('paper cards: no more cards than the playlist allows', pg.input_value('#count') == '30' and pg.evaluate(look)['cards'] == 30, pg.input_value('#count'))
    w, h = DEVICES['phone-small']; pg.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2); page_checks(pg, 'paper cards: options (phone-small)'); shot(pg, 'paper-phone')
    check('paper cards: no errors on the page', not errors, str(errors)); ctx.close()

# Karaoke: optional videos for the songs of the playlist (copied for the converter, matched with the YouTube playlist, or links
# pasted by hand), and the game's Karaoke button, with YouTube's player faked (window.__yt drives it): only for songs with a video,
# nothing from YouTube before it, the music stops and stays stopped, a call holds the video, the marks and the clip timer don't move.
# Waits go through the page: time.sleep would hold back the mocked answers
YT_FAKE = """window.YT = { Player: class { constructor(el, o) { this.o = o; this.id = o.videoId; window.__yt = this; const f = document.createElement('iframe'); f.title = 'video'; document.getElementById(el).replaceWith(f); setTimeout(() => o.events.onReady(), 50); }
  say(s) { this.state = s; this.o.events.onStateChange({ data: s }); }
  playVideo() { this.id.startsWith('bad') ? this.o.events.onError({ data: 150 }) : this.say(1); } pauseVideo() { this.say(2); } destroy() { window.__yt = null; } } };
window.onYouTubeIframeAPIReady();"""
KAR_JS = """(() => { const p = document.getElementById('karaoke'), vis = e => !!e.getClientRects().length, f = document.getElementById('karFrame').getBoundingClientRect(), S = JSON.parse(localStorage.getItem('meca-host'));
  return { on: p.classList.contains('on'), btn: vis(document.getElementById('karaokeBtn')), song: document.getElementById('karNow').textContent, note: document.getElementById('karNote').textContent, yt: window.__yt ? [__yt.id, __yt.state] : null,
    w: Math.round(f.width), fits: f.top >= 0 && f.bottom <= innerHeight + 1, focus: document.activeElement.id, played: S.played, msg: document.getElementById('karFrame').innerText.trim(), left: (e => e ? +e.textContent : null)(document.querySelector('#timer .tl')) }; })()"""
def phone_setup_checks(browser, base):
    """On a phone, manual mode creates the game (with a note) and automatic mode only saves it. A tablet creates both."""
    songs = [{'title': f'Party Song {i}', 'artist': f'Band {i}'} for i in range(60)]
    for dev, mode in (('phone-portrait', 'manual'), ('phone-portrait', 'auto'), ('phone-small', 'auto'), ('tablet', 'auto')):
        saved = json.dumps({'phase': 'setup', 'setupStep': 4, 'cfg': {'mode': mode}, 'playlist': {'title': 'All Out 2000s', 'provider': 'spotify', 'tracks': songs, 'url': 'https://open.spotify.com/playlist/x'}})
        w, h = DEVICES[dev]; c = skinned(off_season(browser.new_context(viewport={'width': w, 'height': h}, screen={'width': w, 'height': h}, has_touch=True, is_mobile=True)))
        c.add_init_script(f"if (!localStorage.getItem('meca-host')) localStorage.setItem('meca-host', {json.dumps(saved)})")
        k = watch(c.new_page()); k.goto(base + '/host.html?net=local'); ready(k); phone = dev != 'tablet'; only = phone and mode == 'auto'; name = f'{dev}, {mode}'
        r = [k.is_visible(x) for x in ('#create', '#phoneSave', '#phoneCard')]
        check(f'host setup on a touch device ({name}): ' + ('saves the game instead of creating it' if only else 'creates the game'), r == [not only, only, phone], str(r))
        shot(k, f'host-touch-step-4-{dev}-{mode}'); page_checks(k, f'host setup on a touch device, step 4 ({name})')
        if only:
            with k.expect_download() as d: k.click('#phoneSave')
            check(f'host setup on a touch device ({name}): the button downloads the game', d.value.suggested_filename.startswith('meca-bingo-'), d.value.suggested_filename)
        k.click('#stepper [data-go="1"]'); time.sleep(0.2)
        r = k.evaluate("['plTitle', 'plChange'].map(i => { const b = document.getElementById(i).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; })")
        if phone: check(f'host step 1 ({name}): Change playlist, on its own line, starts at the left', r[1][1] > r[0][1] and abs(r[1][0] - r[0][0]) <= 1, str(r))
        shot(k, f'host-touch-step-1-{dev}-{mode}')
        if only:   # choosing manual gives the Start button back
            k.click('#modePick [data-mode=manual]')
            for _ in range(3): k.click('#stepNext'); time.sleep(0.15)
            check(f'host setup on a touch device ({name}): after choosing manual, the game can be created', k.is_visible('#create') and not k.is_visible('#phoneSave'))
        if mode == 'manual':
            for _ in range(3): k.click('#stepNext'); time.sleep(0.15)
            k.click('#create'); settle(k, "document.body.classList.contains('ingame')"); page_checks(k, f'host game on a touch device ({name})')
        c.close()


def karaoke_checks(browser, base):
    songs = [{'title': f'Party Song {chr(65 + i // 26)}{chr(65 + i % 26)}', 'artist': f'Band {i}'} for i in range(60)]
    vid = lambda i: f'video{i:06d}'
    videos = [{'id': vid(i), 'name': f"{s['artist']} - {s['title']} (Karaoke Version)", 'channel': 'Sing'} for i, s in enumerate(songs)]
    videos = videos[2:] + [{'id': 'extra000001', 'name': 'Other <b>Band</b> - Another Tune (Karaoke)', 'channel': 'Sing'}]   # the first two songs have no video
    videos[0] = {**videos[0], 'id': 'blocked0001'}
    names, asked = {vid(0): 'Band 0 - Party Song AA (Karaoke)', vid(1): 'Band 1 - Party Song AB (Karaoke)'}, []
    def info(route):
        ids = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query)['ids'][0].split(',')
        route.fulfill(json={'videos': [{'id': i, 'name': names.get(i, 'A video'), 'channel': 'Sing', 'state': 'blocked' if i.startswith('blocked') else 'gone' if i.startswith('gone') else 'ok'} for i in ids]})
    kc = skinned(off_season(browser.new_context(viewport={'width': 1366, 'height': 850})))
    kc.add_init_script("Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.__clip = s; } } })")
    kc.route('**/api/playlist*', lambda r: r.fulfill(json={'title': 'Karaoke list', 'provider': 'youtube', 'videos': videos, 'url': 'https://www.youtube.com/playlist?list=PLx'} if 'videos=1' in r.request.url else {'title': 'Party list', 'provider': 'spotify', 'tracks': songs, 'url': 'https://open.spotify.com/playlist/x'}))
    kc.route('**/api/videos*', info)
    kc.route('https://www.youtube.com/**', lambda r: (asked.append(r.request.url), r.fulfill(content_type='text/javascript', body=YT_FAKE)))
    k = watch(kc.new_page()); k.set_default_timeout(8000); k.goto(base + '/host.html?net=local'); ready(k)
    state = lambda js: k.evaluate(f"(S => {js})(JSON.parse(localStorage.getItem('meca-host')))")
    st = lambda: state("S.kar.rows.reduce((o, r) => (o[r.state] = (o[r.state] || 0) + 1, o), {})")
    k.fill('#plUrl', 'https://open.spotify.com/playlist/x'); k.click('#importBtn'); settle(k, "!document.getElementById('step2').classList.contains('hidden')")
    check('host karaoke: optional, the setup goes on without it', k.is_visible('#karLink') and k.is_enabled('#stepNext') and not k.is_visible('#karSetup'))
    k.click('#karLink'); k.click('#karCopy'); clip = k.evaluate('window.__clip').split('\n')
    check('host karaoke: one button copies every song with the word karaoke', len(clip) == 60 and clip[0] == 'Band 0 - Party Song AA karaoke', str(clip[:2]))
    # by hand, with no playlist: several links at once, and one in its song
    k.fill('#karAdd', f'https://www.youtube.com/watch?v={vid(1)}\nhttps://youtu.be/nosong00001'); k.click('#karAddBtn'); k.wait_for_timeout(300); r = st()
    check('host karaoke: with no playlist, a pasted link finds its song by name and one that matches none stays in the box', r == {'ok': 1, 'none': 59} and state('S.kar.rows[1].id') == vid(1) and 'nosong00001' in k.input_value('#karAdd') and vid(1) not in k.input_value('#karAdd'), str(r))
    k.evaluate("document.getElementById('karNoneList').open = true"); row = '#karRows [data-i="0"] '
    k.click(row + '[data-a=edit]'); k.fill(row + 'input', f'https://youtu.be/{vid(0)}'); k.click(row + '.kre button'); k.wait_for_timeout(300)
    check('host karaoke: with no playlist, a link pasted in a song is its video', st() == {'ok': 2, 'none': 58} and state('S.kar.rows[0].id') == vid(0), str(st()))
    # the YouTube playlist
    k.fill('#karListUrl', 'https://www.youtube.com/playlist?list=PLx'); k.click('#karListBtn'); settle(k, "JSON.parse(localStorage.getItem('meca-host')).kar.rows[2].out === true")
    r = st(); check('host karaoke: a playlist fills the songs and keeps the videos chosen by hand; one that only plays on YouTube is as good as the rest', r == {'ok': 60}, str(r))
    row = '#karRows [data-i="2"] '
    for dev in ('desktop', 'phone-small'):
        w, h = DEVICES[dev]; k.set_viewport_size({'width': w, 'height': h}); k.wait_for_timeout(300)
        shot(k, f'host-karaoke-setup-{dev}', full=True); page_checks(k, f'host karaoke setup ({dev})')
    k.set_viewport_size({'width': 1366, 'height': 850})
    k.evaluate("document.getElementById('karOkList').open = true"); k.click(row + '[data-a=edit]')
    k.fill(row + 'input', 'https://youtu.be/gone0000001'); k.click(row + '.kre button'); k.wait_for_timeout(300)
    check('host karaoke: a link to a video that does not exist is refused', state('S.kar.rows[2].id') == 'blocked0001', state('S.kar.rows[2].id'))
    k.fill(row + 'input', 'https://youtu.be/blocked0002'); k.click(row + '.kre button'); k.wait_for_timeout(300)
    check('host karaoke: a link that only plays on YouTube is taken', state('[S.kar.rows[2].id, S.kar.rows[2].state, S.kar.rows[2].out]') == ['blocked0002', 'ok', True], str(st()))
    k.click('#karRows [data-i="7"] [data-a=edit]'); k.fill('#karRows [data-i="7"] input', 'https://youtu.be/blocked0003'); k.click('#karRows [data-i="7"] .kre button'); k.wait_for_timeout(300)
    k.click(row + '[data-a=edit]')
    k.select_option(row + 'select', 'extra000001'); k.wait_for_timeout(300)
    check('host karaoke: a leftover video of the playlist can be given to a song', state('S.kar.rows[2].id') == 'extra000001', str(st()))
    k.evaluate("document.getElementById('karOkList').open = true"); k.click('#karRows [data-i="5"] [data-a=del]'); k.wait_for_timeout(200)
    k.click('#karRows [data-i="6"] [data-a=edit]'); k.fill('#karRows [data-i="6"] input', 'https://youtu.be/badvideo001'); k.click('#karRows [data-i="6"] .kre button'); k.wait_for_timeout(300)
    k.evaluate("scrollTo(0, 0)"); r = k.evaluate("(() => { const b = document.getElementById('karBack').getBoundingClientRect(); return b.height >= 40 && b.top >= 0 && b.bottom <= innerHeight; })()"); k.click('#karBack')
    check('host karaoke: a back button at the top leaves it', r and k.is_visible('#karLink') and not k.is_visible('#karSetup'), str(r)); k.click('#karLink')
    k.click('#karDone'); r = state('S.playlist.tracks.length')
    check('host karaoke: back in the setup, every song is still on the cards', r == 60 and k.is_visible('#step2') and '59' in k.inner_text('#karCardSum'), f"{r} {k.inner_text('#karCardSum')}")
    shot(k, 'host-karaoke-card-desktop'); page_checks(k, 'host karaoke card in the setup (desktop)')
    # a song the playlist lacks, added by hand with its video, and taken out again
    k.click('#tAddSong'); add = lambda title, artist, link: (k.fill('#addTitle', title), k.fill('#addArtist', artist), k.fill('#addLink', link), k.click('#addBtn'), k.wait_for_timeout(300))
    n = "[S.playlist.tracks.length, S.kar.rows.length]"; add('Missing Song', 'New Band', 'https://youtu.be/gone0000002'); bad = state(n); add(songs[0]['title'], songs[0]['artist'], ''); dup = state(n)
    add('Missing Song', 'New Band', 'https://youtu.be/blocked0009'); r = state('[S.playlist.tracks[60], S.kar.rows[60]]')
    check('host: a song can be added by hand with its karaoke video; not twice, nor with a video that does not exist', bad == dup == [60, 60] and state(n) == [61, 61] and r[0] == {'title': 'Missing Song', 'artist': 'New Band', 'added': True} and r[1]['id'] == 'blocked0009' and r[1]['out'] and '61' in k.inner_text('#plCount'), f'{bad} {dup} {r}')
    add('No Video <b>', '', ''); k.click('#tSongList'); esc_ok = k.locator('#plTracks b').count() == 0 and k.locator('#plTracks [data-del]').count() == 2; shot(k, 'host-added-songs-desktop'); page_checks(k, 'host with songs added by hand (desktop)')
    k.set_viewport_size({'width': DEVICES['phone-small'][0], 'height': DEVICES['phone-small'][1]}); k.wait_for_timeout(200); page_checks(k, 'host with songs added by hand (phone-small)'); k.set_viewport_size({'width': DEVICES['desktop'][0], 'height': DEVICES['desktop'][1]})
    k.click('#plTracks [data-del="60"]'); r = state('[S.playlist.tracks[60].title, S.kar.rows[60].id]'); k.click('#plTracks [data-del="60"]')
    check('host: only added songs can be taken out, and the videos stay with their songs', esc_ok and r == ['No Video <b>', ''] and state(n) == [60, 60] and k.locator('#plTracks [data-del]').count() == 0, f'{r} {state(n)}')
    # the prepared game as a file: saved, lost, loaded on the first screen
    k.set_input_files('#photoIn', os.path.join(os.path.dirname(__file__), 'test-photo.jpg')); k.wait_for_function("document.querySelectorAll('#thumbs img').length === 1")
    k.fill('#gameName', 'Party'); game = "(() => { const s = JSON.parse(localStorage.getItem('meca-host')); return JSON.stringify([s.playlist, s.kar.rows.map(r => [r.id, r.name, r.state, !!r.out, !!r.hand]), s.cfg.prizes, s.cfg.gameName, s.msgs, document.querySelector('#thumbs img').src]); })()"; had = k.evaluate(game)
    with k.expect_download() as d: k.click('#bkSave')
    saved = os.path.join(OUT, 'saved-game.json'); d.value.save_as(saved)
    k.evaluate("indexedDB.databases().then(() => new Promise(r => { const q = indexedDB.open('meca-photos'); q.onsuccess = () => { const x = q.result.transaction('p', 'readwrite'); x.objectStore('p').clear(); x.oncomplete = () => { q.result.close(); localStorage.removeItem('meca-host'); r(); }; }; }))")
    k.reload(); ready(k); empty = k.is_visible('#plUrl') and k.locator('#thumbs img').count() == 0; shot(k, 'host-load-game-desktop'); page_checks(k, 'host first screen with Load a saved game (desktop)')
    k.set_input_files('#bkFile', saved); k.wait_for_function("document.querySelectorAll('#thumbs img').length === 1")
    check('host: a game saved to a file comes back whole on an empty browser: songs, karaoke, prizes, messages, photo', empty and k.evaluate(game) == had and d.value.suggested_filename.startswith('meca-bingo-party-'), d.value.suggested_filename)
    k.fill('#gameName', 'Other'); k.set_input_files('#bkFile', {'name': 'x.json', 'mimeType': 'application/json', 'buffer': b'{"hello":1}'}); k.wait_for_timeout(300)
    check('host: a file that is not a saved game changes nothing', not k.is_visible('#modal') and state('S.cfg.gameName') == 'Other', state('S.cfg.gameName'))
    k.set_input_files('#bkFile', saved); k.wait_for_selector('#modal[open]'); k.click('#mNo'); kept = state('S.cfg.gameName'); k.set_input_files('#bkFile', saved); k.wait_for_selector('#modal[open]'); k.click('#mYes'); k.wait_for_timeout(400)
    check('host: loading over a prepared game asks first', kept == 'Other' and k.evaluate(game) == had, kept)
    # the same file, chosen on the landing page: on an empty browser, then with a game going
    from_landing = lambda: (k.goto(base + '/en/'), k.set_input_files('#savedFile', saved), k.wait_for_url('**/host.html'), ready(k))
    k.evaluate("localStorage.removeItem('meca-host'); document.getElementById('clearPhotos').click()"); k.wait_for_function("!document.querySelector('#thumbs img')"); from_landing(); k.wait_for_function("document.querySelectorAll('#thumbs img').length === 1")
    check('landing: a saved game chosen there opens whole on the host page', k.evaluate(game) == had and not k.is_visible('#modal'), k.url)
    k.evaluate("(() => { const s = JSON.parse(localStorage.getItem('meca-host')); s.setupStep = 4; s.cfg.gameName = 'Going'; localStorage.setItem('meca-host', JSON.stringify(s)); })()"); k.reload(); ready(k); k.click('#create'); settle(k, "document.body.classList.contains('ingame')")
    from_landing(); k.wait_for_selector('#modal[open]'); k.click('#mNo'); kept = state('[S.phase, S.cfg.gameName]'); from_landing(); k.wait_for_selector('#modal[open]'); k.click('#mYes'); k.wait_for_timeout(900)
    check('landing: with a game going, loading another asks before ending it', kept == ['game', 'Going'] and k.evaluate(game) == had and state('S.phase') == 'setup' and not k.is_visible('#thanks'), str(kept)); k.goto(base + '/host.html?net=local'); ready(k)
    k.evaluate("document.getElementById('clearPhotos').click()"); k.wait_for_function("!document.querySelector('#thumbs img')"); os.remove(saved)   # a photo covers the screen after each song
    k.evaluate("(() => { const s = JSON.parse(localStorage.getItem('meca-host')); s.setupStep = 4; s.cfg.maxPlayers = 2; s.cfg.clip = 60; localStorage.setItem('meca-host', JSON.stringify(s)); })()"); k.reload(); ready(k)
    k.click('#create'); settle(k, "document.body.classList.contains('ingame')")
    check('host karaoke: no button before a song', not k.evaluate(KAR_JS)['btn'])
    ph = watch(kc.new_page()); ph.goto(base + f"/play.html?r={state('S.code')}&net=local"); ph.fill('#nameIn', 'Ana'); ph.click('#nameForm button'); settle(ph, "!!document.querySelector('.cell')"); k.bring_to_front()
    def mark(i):   # the list hides itself 4 s after a song is marked, maybe right before the next click: open it again
        for left in (2, 1, 0):
            if k.is_visible('#unlock'): k.click('#unlock')
            try: k.click(f'#todo [data-s="{i}"]', timeout=1500 if left else 8000); break
            except PWTimeout:
                if not left: raise
        k.wait_for_timeout(200)
    mark(5); check('host karaoke: no button for a song without a video', not k.evaluate(KAR_JS)['btn'] and k.is_visible('#lyricsBtn'))
    mark(3); r = k.evaluate(KAR_JS)
    check('host karaoke: the button is next to the lyrics one, and nothing was asked of YouTube yet', r['btn'] and k.evaluate("document.getElementById('lyricsBtn').nextElementSibling.id") == 'karaokeBtn' and not asked, f'{r} {asked}')
    shot(k, 'host-karaoke-button-desktop'); page_checks(k, 'host karaoke button (desktop)')
    k.click('#karaokeBtn'); settle(k, "!!window.__yt && __yt.state === 1"); r = k.evaluate(KAR_JS)
    check('host karaoke: it plays the video of that song, big; without the extension it asks to pause the music by hand', r['on'] and r['yt'] == [vid(3), 1] and r['song'] == songs[3]['title'] and r['w'] >= 1000 and r['fits'] and r['note'] and r['focus'] == 'karClose', str(r))
    for dev in ('phone-small', 'desktop'):
        w, h = DEVICES[dev]; k.set_viewport_size({'width': w, 'height': h}); k.wait_for_timeout(300); shot(k, f'host-karaoke-video-{dev}'); page_checks(k, f'host karaoke video ({dev})')
    k.set_viewport_size({'width': 1366, 'height': 850}); a = k.evaluate(KAR_JS)['left']; k.wait_for_timeout(2300); b = k.evaluate(KAR_JS)['left']
    check('host karaoke: the song timer waits while they sing', a == b and a is not None, f'{a} → {b}')
    # a wrong call: the verdict covers the screen, so the video holds until it goes away
    ph.bring_to_front(); ph.evaluate("document.querySelectorAll('.cell')[0].click()"); ph.evaluate("document.getElementById('callBtn').click()"); k.bring_to_front(); settle(k, "document.getElementById('stage').classList.contains('on')")
    held = k.evaluate('__yt.state'); k.click('#stage'); k.wait_for_timeout(200)
    check('host karaoke: a call holds the video, closing the verdict plays it again', held == 2 and k.evaluate('__yt.state') == 1, f"{held} → {k.evaluate('__yt && __yt.state')}")
    k.click('#karClose'); r = k.evaluate(KAR_JS)
    check('host karaoke: closing takes the video away and leaves the marks alone', not r['on'] and r['yt'] is None and r['played'] == [5, 3] and r['focus'] == 'karaokeBtn', str(r))
    k.click('#karaokeBtn'); settle(k, "!!window.__yt && __yt.state === 1"); k.evaluate('__yt.say(0)'); r = k.evaluate(KAR_JS)
    check('host karaoke: the panel closes when the video ends', not r['on'] and r['played'] == [5, 3], str(r))
    mark(6); k.click('#karaokeBtn'); k.wait_for_timeout(400); r = k.evaluate(KAR_JS)
    check('host karaoke: a video that fails says so, with its link to YouTube', r['on'] and r['msg'] and k.get_attribute('#karFrame a', 'href').endswith('badvideo001'), str(r))
    k.keyboard.press('Escape'); check('host karaoke: Escape closes it', not k.evaluate(KAR_JS)['on'])
    mark(7)
    with kc.expect_page() as tab: k.click('#karaokeBtn')
    tab.value.close(); k.bring_to_front(); r = k.evaluate(KAR_JS)
    check('host karaoke: a video that only plays on YouTube opens there, and the panel waits', r['on'] and r['yt'] is None and r['msg'] and k.get_attribute('#karFrame a', 'href').endswith('blocked0003'), str(r))
    k.click('#karClose')
    # with the extension: the music is paused from here, and closing doesn't start it again nor change song
    k.evaluate("""(() => { window.__ctl = []; addEventListener('message', e => { const m = e.data; if (!m || !m.__mbPage || !m.id) return; if (m.type === 'control') __ctl.push(m.action);
      postMessage({ __mbExt: true, id: m.id, type: 'state', ok: true, player: true, playing: !__ctl.length }, '*'); }); })()""")
    say = "(m => postMessage({ __mbExt: true, ts: Date.now(), ...m }, '*'))"
    k.evaluate(say + "({ type: 'ready', version: 'test', open: true })"); k.evaluate(say + "({ type: 'state', player: true, playing: true })")
    k.evaluate(say + f"({{ type: 'track', title: '{songs[8]['title']}', artist: 'Band 8', pos: 5, dur: 200 }})"); k.wait_for_timeout(400)
    k.click('#karaokeBtn'); settle(k, "!!window.__yt && __yt.state === 1"); r = k.evaluate(KAR_JS); ctl = k.evaluate('__ctl')
    check('host karaoke: with the extension, the song it hears is the one shown and the music is paused', r['yt'] == [vid(8), 1] and ctl == ['pause'] and not r['note'], f'{r} {ctl}')
    k.click('#karClose'); k.wait_for_timeout(1000); ctl = k.evaluate('__ctl')
    check('host karaoke: closing leaves the music paused, the host goes on by hand', ctl == ['pause'], str(ctl))
    k.click('#endBtn'); k.click('#mYes'); k.wait_for_timeout(800)
    r = k.evaluate("[localStorage.getItem('meca-host'), document.getElementById('plUrl').value]")
    check('host: End game deletes the saved game and goes back to the first step', r == [None, ''] and k.is_visible('#plUrl') and not k.is_visible('#step2') and k.is_visible('#thanks'), str(r))
    kc.close()

# players of the same browser share its storage: each tab gets keys of its own, or they would all be the same player
OWN_STORE = """(() => { const id = sessionStorage.own || (sessionStorage.own = Math.random()), own = k => /^meca-(dev|name|play)/.test(k) ? k + id : k;
  for (const f of ['getItem', 'setItem', 'removeItem']) { const o = Storage.prototype[f]; Storage.prototype[f] = function (k, ...a) { return o.call(this, this === localStorage ? own(k) : k, ...a); }; }
  Element.prototype.requestFullscreen = undefined; })()"""
# stands in for the extension: takes the orders of the host page and says the music plays
EXT_FAKE = """(() => { window.__orders = []; addEventListener('message', e => { const m = e.data; if (!m || !m.__mbPage) return; if (m.type === 'control') __orders.push(m.action); postMessage({ __mbExt: true, type: 'reply', id: m.id, ok: true, playing: true, player: true }, '*'); });
  postMessage({ __mbExt: true, type: 'ready', version: '9', open: false }, '*'); })()"""

def remote_checks(browser, base):
    """The remote on a player's phone: given, asked for, passed and taken back; its orders act on the host, and the title never gets to the phone."""
    songs = [f'Secret Tune {i:02d} - Band {i}' for i in range(1, 61)]
    rc = skinned(off_season(browser.new_context(viewport={'width': 1366, 'height': 850})))
    rc.route('**/api/lyrics*', lambda r: r.fulfill(json={'synced': [], 'plain': 'first line\nsecond line', 'instrumental': False}))
    rc.route('https://www.youtube.com/**', lambda r: r.fulfill(content_type='text/javascript', body=YT_FAKE))
    h = watch(rc.new_page()); h.set_default_timeout(8000); h.goto(base + '/host.html?net=local'); ready(h)
    h.click('#tOrPaste'); h.fill('#paste', '\n'.join(songs)); h.click('#useList'); settle(h, "!document.getElementById('step2').classList.contains('hidden')")
    h.evaluate("""(() => { const s = JSON.parse(localStorage.getItem('meca-host')); s.setupStep = 4; s.cfg.mode = 'auto'; s.cfg.maxPlayers = 6; s.cfg.moment = 0;
      s.kar = { ...s.kar, rows: s.playlist.tracks.map((t, i) => i === 7 ? { id: 'video000007', name: 'Karaoke', state: 'ok' } : { id: '', name: '', state: 'none' }) }; localStorage.setItem('meca-host', JSON.stringify(s)); })()""")
    h.reload(); ready(h); h.click('#create'); settle(h, "document.body.classList.contains('ingame')")
    state = lambda js: h.evaluate(f"(S => {js})(JSON.parse(localStorage.getItem('meca-host')))")
    code = state('S.code'); phones = {}
    for name in ('Ana', 'Leo', 'Eva'):
        p = watch(rc.new_page()); p.set_default_timeout(8000); p.add_init_script(OWN_STORE); p.set_viewport_size({'width': 390, 'height': 844}); p.goto(base + f'/play.html?r={code}&net=local'); ready(p)
        p.fill('#nameIn', name); p.click('#nameForm button'); p.wait_for_selector('.cell')
        if p.is_visible('#helpOk'): p.click('#helpOk')
        phones[name] = p
    a, l, e = phones.values(); wait = lambda ms=300: h.wait_for_timeout(ms); mine = lambda: [n for n, p in phones.items() if p.locator('#rbar.mine').count()]
    act = lambda p, what: (p.locator(f'[data-act={what}]:visible').last.click(), wait())   # the remote covers the bar, which comes first
    part('player')
    h.click('#chips [data-card="1"]'); wait(); check('remote: the host offers it to a player, who is asked first', a.is_visible('#rask section') and mine() == []); shot(a, 'player-remote-offer-phone'); page_checks(a, 'player remote offer (phone)')
    act(a, 'take'); check('remote: taken, only that player has it', mine() == ['Ana'], str(mine())); wait(4200); page_checks(a, 'player with the remote (phone)', card=True)
    act(a, 'open'); check('remote: without the extension there is a button to mark the song, not the music ones', a.is_visible('#remote [data-act=mark]') and a.locator('#remote [data-act=next]').count() == 0)
    act(a, 'mark'); a.fill('#rFind', 'tune 08'); one = a.locator('.rsong').count(); a.click('.rsong'); shot(a, 'player-remote-mark-phone'); page_checks(a, 'player remote mark a song (phone)'); act(a, 'yes'); wait(600)
    check('remote: a song found and marked from the phone is marked on the host', one == 1 and state('S.played') == [7], f"{one} {state('S.played')}")
    act(a, 'lyrics'); wait(600); r = [h.evaluate('LYRICS.isOpen()'), a.inner_text('body')]
    check('remote: the lyrics open on the host, and neither they nor the title are on the phone', r[0] and 'second line' not in r[1] and 'Secret Tune' not in a.inner_text('#remote'), str(r[0]))
    act(a, 'karaoke'); wait(700); r = h.evaluate('[LYRICS.isOpen(), KARAOKE.isOpen()]'); check('remote: karaoke opens on the host in place of the lyrics', r == [False, True], str(r))
    act(a, 'karaoke'); wait(600); check('remote: karaoke closed from the phone', not h.evaluate('KARAOKE.isOpen()'))
    # an order from a phone that does not have it, sent as its own page would
    n = state('S.played.length'); l.evaluate("(() => { const b = document.createElement('button'); b.dataset.act = 'undo'; document.getElementById('remote').append(b); b.click(); b.remove(); })()"); wait(); check('remote: orders of a player who does not have it do nothing', n == 1 and state('S.played.length') == n and mine() == ['Ana'], f"{n} {state('S.played.length')}")
    act(a, 'undo'); wait(400); check('remote: the last song can be undone', state('S.played') == [], str(state('S.played')))
    h.evaluate(EXT_FAKE); a.wait_for_selector('#remote [data-act=next]'); act(a, 'next'); act(a, 'toggle'); act(a, 'prev'); r = h.evaluate('__orders'); check('remote: with the extension, its buttons run the music of the host', r == ['next', 'toggle', 'prev'], str(r))
    for dev, (w, ht) in DEVICES.items():
        if dev.startswith('phone'): a.set_viewport_size({'width': w, 'height': ht}); wait(); shot(a, f'player-remote-{dev}'); page_checks(a, f'player remote ({dev})')
    act(a, 'close')
    for dev, (w, ht) in DEVICES.items():
        if dev.startswith('phone'): a.set_viewport_size({'width': w, 'height': ht}); wait(); shot(a, f'player-remote-card-{dev}'); page_checks(a, f'player card with the remote ({dev})', card=True)
    a.set_viewport_size({'width': 390, 'height': 844}); wait()
    act(l, 'ask'); check('remote: whoever has it is told who asks for it', 'Leo' in a.inner_text('#rask') and mine() == ['Ana']); act(a, 'deny'); check('remote: not now, and it can be asked again', mine() == ['Ana'] and l.is_enabled('#rbar [data-act=ask]'))
    act(l, 'ask'); act(a, 'give'); check('remote: given to the one who asked', mine() == ['Leo'], str(mine()))
    act(l, 'open'); act(l, 'pass'); shot(l, 'player-remote-pass-phone'); page_checks(l, 'player remote pass (phone)'); l.click('.rlist [data-card="3"]'); wait(); was = mine(); act(e, 'take'); check('remote: passed to another player, once they take it', was == ['Leo'] and mine() == ['Eva'], f'{was} {mine()}')
    e.reload(); e.wait_for_selector('#rbar.mine'); h.reload(); ready(h); wait(1500); check('remote: it stays with its player after a reload of the phone and of the host', mine() == ['Eva'], str(mine()))
    part('host'); shot(h, 'host-remote-desktop'); page_checks(h, 'host with a player holding the remote (desktop)'); check('host: says who has the remote', 'Eva' in h.inner_text('#remoteBox'), h.inner_text('#remoteBox'))
    h.set_viewport_size({'width': DEVICES['phone-small'][0], 'height': DEVICES['phone-small'][1]}); wait(); page_checks(h, 'host with a player holding the remote (phone-small)'); h.set_viewport_size({'width': 1366, 'height': 850})
    act(h, 'back'); check('host: takes the remote back', mine() == [] and not e.is_visible('#remote'), str(mine())); part('player')
    # the same game as a manual one, with somebody who already had the remote
    h.evaluate("(() => { const s = JSON.parse(localStorage.getItem('meca-host')); s.mode = 'manual'; s.remote = Object.keys(s.players)[0]; localStorage.setItem('meca-host', JSON.stringify(s)); })()"); h.reload(); ready(h)
    for p in phones.values(): p.reload(); p.wait_for_selector('.cell')
    wait(1500); got = [h.is_visible('#remoteBox'), h.locator('#chips button').count(), h.locator('#chips .pill').count()] + [p.is_visible('#rbar') for p in phones.values()]
    check('remote: a manual game has none, on the host or on the phones', got == [False, 0, 3, False, False, False], str(got))
    rc.close()

def shot(page, name, full=False):
    if on(section): page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)

READY = "document.readyState === 'complete' && !!window.Events && !!window.FX"
# the host's language picker is not displayed and none of its options can be reached
LANG_HIDDEN = "getComputedStyle(document.getElementById('lang')).display === 'none' && ![...document.querySelectorAll('#lang summary, #lang [data-v]')].some(e => e.getClientRects().length)"
# Share without the Web Share API: the copy fallback, with the clipboard caught in window.__copied
NO_SHARE = "Object.defineProperty(navigator, 'share', { value: undefined }); navigator.clipboard.writeText = s => { window.__copied = s; return Promise.resolve(); }"
FAILED = {}  # page -> its failed requests, to say why it never got ready

def skinned(ctx):  # the skin and event this run checks (SKIN=, EVENT=), on a new context
    if os.environ.get('SKIN'): ctx.add_init_script(f"localStorage.setItem('meca-skin', {json.dumps(os.environ['SKIN'])})")
    if EVENT: ctx.add_init_script(f"localStorage.setItem('meca-event', JSON.stringify({{pick: {json.dumps(EVENT)}, sug: null}}))")
    return ctx

def off_season(x):  # a page or a context, before its first navigation
    x.clock.set_system_time(OFF_SEASON)
    return x


def watch(page):
    page.on('requestfailed', lambda r: FAILED.setdefault(page, []).append(f"{r.url.split('?')[0].rsplit('/', 1)[-1]}: {r.failure}"))
    return page

def ready(page, cond=READY):
    # wait for what the next step needs instead of a fixed pause (a busy machine loads the scripts late)
    try: page.wait_for_function(cond, timeout=15000)
    except PWTimeout: raise RuntimeError(f"{page.url} not ready after 15 s: {cond}; failed requests: {', '.join(FAILED.get(page, [])) or 'none'}") from None

def run():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.png'):
            try: os.remove(os.path.join(OUT, f))
            except FileNotFoundError: pass  # another run sharing the folder removed it first
    class Quiet(http.server.SimpleHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'  # keep-alive: a new connection per file times out under load
        def log_message(self, *a): pass
    handler = functools.partial(Quiet, directory=os.path.join(ROOT, 'public'))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{PORT}'
    with sync_playwright() as p:
        kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
        browser = p.chromium.launch(**kw)
        if ONLY != 'landing':
            part('host')
            ctx = skinned(off_season(browser.new_context()))
            logs = {'host': [], 'player': []}  # [mb-net] console lines per page
            host = watch(ctx.new_page()); host.set_viewport_size({'width': 1366, 'height': 850})
            host.on('console', lambda m: '[mb-net]' in m.text and logs['host'].append(m.text))
            host.goto(base + '/host.html?net=local'); host.evaluate('localStorage.clear()'); host.reload(); ready(host)
            dates = host.evaluate("[[2026,0,3],[2026,6,1],[2026,11,1]].map(([y,m,d]) => Events.inDates([{from:'12-01',to:'01-06'}], new Date(y,m,d)))")
            check('event dates: 12-01→01-06 has Jan 3 and Dec 1, not Jul 1 (wraps over New Year)', dates == [True, False, True], str(dates))
            if EVENT:
                check(f'host: special event "{EVENT}" on', host.evaluate('document.documentElement.dataset.event') == EVENT, str(host.evaluate('document.documentElement.dataset.event')))
                check('host: event picker shows it pressed', host.evaluate(f"!!document.querySelector('#eventPick [data-v={json.dumps(EVENT)}][aria-pressed=true]') && !document.getElementById('eventWrap').classList.contains('hidden')"))
            else:
                check('host: no special event', host.evaluate("!('event' in document.documentElement.dataset)"))
            if on('host'):
                # skins renamed to English ids: an old id saved on a device, or sent by an older host, maps to the new one
                old = watch(off_season(browser.new_page())); old.add_init_script("localStorage.setItem('meca-skin', 'pista')")
                old.goto(base + '/host.html?net=local'); ready(old)
                got = old.evaluate("[document.documentElement.dataset.skin, localStorage.getItem('meca-skin')]")
                check('skin: an old saved id (pista) migrates to dance-floor and is saved again', got == ['dance-floor', 'dance-floor'], str(got))
                got = old.evaluate("['pista', 'verbena', 'feria', 'mesa'].map(Skin.id)")
                check('skin: Skin.id maps the old ids to the new ones', got == ['dance-floor', 'street-party', 'flamenco-fair', 'board-game'], str(got))
                got = old.evaluate("['classic', 'clasico'].map(s => Skin.set(s, false))")
                check('skin: a removed skin (classic) falls back to the default', got == ['dance-floor', 'dance-floor'], str(got))
                old.close()
                # first screen: only "paste your playlist", the indicator on step 1 of 4, no Next
                for dev in ('desktop', 'phone-small'):
                    w, h = DEVICES[dev]; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                    shot(host, f'host-paste-{dev}'); page_checks(host, f'host paste ({dev})')
                    check(f'host paste ({dev}): playlist box visible without scrolling', host.evaluate("document.getElementById('plUrl').getBoundingClientRect().bottom < innerHeight"))
                r = host.evaluate(STEP_JS)
                check('host paste: indicator on step 1 of 4, no step cards, no Next, steps 2-4 not tappable', r['cur'] == 1 and r['shown'] == [] and r['next'] == 'hidden' and r['label'] == 'Step 1 of 4'
                      and host.evaluate("[...document.querySelectorAll('#stepper [data-go]')].slice(1).every(b => b.disabled)"), str(r))
                # header language dropdown: the arrow flips while open and the list keeps 24px off both edges
                w, h = DEVICES['phone-portrait']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                host.click('#lang>summary'); time.sleep(0.4); shot(host, 'host-lang-open-phone')
                r = host.evaluate(DROPDOWN_JS.replace('%SEL%', '#lang'))
                check('host lang dropdown (phone-portrait): open, arrow flipped', r['open'] and r['rot'] not in ('none', '0deg'), f"open={r['open']} rotate={r['rot']}")
                check('host lang dropdown (phone-portrait): list ≥ 24px from both edges, no sideways scroll', min(r['left'], r['right']) >= 24 and r['hscroll'] <= 1, f"left {r['left']}px, right {r['right']}px, scroll {r['hscroll']}px")
                host.keyboard.press('Escape'); time.sleep(0.2)
                check('host lang dropdown (phone-portrait): Escape closes it', host.evaluate("!document.getElementById('lang').open && document.activeElement === document.querySelector('#lang>summary')"))
                host.set_viewport_size({'width': 1366, 'height': 850})
                # too few songs: step 1 shows the failing check and Next stays disabled
                host.click('#tOrPaste'); host.fill('#paste', '\n'.join(SONGS.splitlines()[:10])); host.click('#useList'); time.sleep(0.2)
                r = step_is(host, 1, 'host setup with 10 songs')
                check('host setup with 10 songs: the songs check fails, Next disabled', r['next'] == 'disabled' and host.is_visible('#plCheck .bad'), str(r))
                host.click('#plChange'); time.sleep(0.2)
                # leaving Change playlist half way brings the old playlist back, on step 1 (its own storage)
                pg = watch(off_season(browser.new_page())); pg.goto(base + '/host.html?net=local'); ready(pg)
                pg.click('#tOrPaste'); pg.fill('#paste', SONG_LIST); pg.click('#useList'); pg.click('#stepNext'); pg.click('#stepNext')
                pg.reload(); ready(pg); r3 = pg.evaluate(STEP_JS)
                saved = "(() => { const s = JSON.parse(localStorage.getItem('meca-host')); return [s.playlist && s.playlist.tracks.length, s.kar && s.kar.rows.length]; })()"
                pg.click('#stepper [data-go="1"]'); pg.click('#karLink'); pg.click('#karDone'); had = pg.evaluate(saved)
                pg.click('#plChange'); r = [pg.is_visible('#plUrl'), pg.evaluate(saved) == had]; pg.click('#plKeep')
                check('host setup: Change playlist deletes nothing, and its back button returns to the old playlist', r == [True, True] and pg.is_visible('#plCount') and pg.evaluate(saved) == had and had[1] > 0, f'{r} {had}')
                pg.click('#plChange'); pg.fill('#plUrl', 'https://example.com/nope'); pg.click('#importBtn'); pg.wait_for_function("!document.getElementById('importBtn').disabled")
                check('host setup: an import that fails keeps the old playlist and its karaoke', pg.evaluate(saved) == had, str(pg.evaluate(saved)))
                pg.reload(); ready(pg); r1 = pg.evaluate(STEP_JS)
                check('host setup: reload on step 3 stays there; reloading while changing the playlist shows step 1 with the old one', r3['cur'] == 3 and r3['shown'] == [3] and r1['cur'] == 1 and r1['shown'] == [1] and pg.is_visible('#plCount'), f'{r3} / {r1}')
                # a step saved by the old layout (1 music, 2 how to play, 3 prizes, 4 extras) keeps its number and shows the new content
                pg.click('#plChange'); pg.click('#tOrPaste'); pg.fill('#paste', SONG_LIST); pg.click('#useList')
                check('host setup: a new playlist replaces the old one and its karaoke', pg.evaluate(saved)[1] in (None, 0), str(pg.evaluate(saved)))
                for k, sel in ((2, '#msgWait'), (4, '#create')):
                    pg.evaluate(f"(() => {{ const s = JSON.parse(localStorage.getItem('meca-host')); s.setupStep = {k}; localStorage.setItem('meca-host', JSON.stringify(s)); }})()"); pg.reload(); ready(pg)
                    r = pg.evaluate(STEP_JS)
                    check(f'host setup: an old saved step {k} reloads on step {k} with its new content', r['cur'] == k and r['shown'] == [k] and pg.is_visible(sel) and pg.is_visible('#tPhotos') == (k == 2), str(r))
                pg.close()
            if not host.evaluate("document.getElementById('tOrPaste').parentElement.open"): host.click('#tOrPaste')
            host.fill('#paste', SONG_LIST); host.click('#useList')
            host.set_input_files('#photoIn', os.path.join(os.path.dirname(__file__), 'test-photo.jpg')); time.sleep(0.8)
            # step 1, music: the list is checked, the host goes on with Next
            r = step_is(host, 1, 'host setup')
            check('host setup: enough songs, Next enabled, no Back, no Start', r['next'] == 'enabled' and not host.is_visible('#stepBack') and not host.is_visible('#create'), str(r))
            # step 1 also holds how to play: the mode picker under the playlist, the song list folded so it stays close
            m = host.evaluate("[!document.getElementById('plTracks').parentElement.open, document.getElementById('modePick').getBoundingClientRect().top > document.querySelector('.plbar').getBoundingClientRect().bottom]")
            check('host setup step 1: mode picker shown under the playlist, song list folded', host.is_visible('#modePick') and m == [True, True], str(m))
            host.click('#modePick [data-mode="auto"]'); settle(host, VISIBLE % 'extWarn')
            check('auto mode without extension shows how to get it', host.is_visible('#extWarn'))
            w, h = DEVICES['phone-portrait']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
            shot(host, 'host-modes-phone', full=True); page_checks(host, 'host modes (phone-portrait)')
            host.set_viewport_size({'width': 1366, 'height': 850})
            host.click('#modePick [data-mode="manual"]')
            if on('host'): step_shot(host, 1)
            # step 2, photos and messages: an open card, not a fold
            next_step(host); step_is(host, 2, 'host setup after Next')
            p = host.evaluate("""(() => { const w = document.getElementById('tPhotosWhy');
              return [!!w.textContent.trim() && !!w.getClientRects().length, !!document.getElementById('photoIn').closest('label').getClientRects().length, !document.getElementById('msgWait').closest('details'), document.querySelectorAll('#thumbs img').length]; })()""")
            check('host setup step 2: photos and messages open with the "why" line, the added photo and the messages', p[:3] == [True, True, True] and p[3] >= 1 and host.is_visible('#msgWait') and host.is_visible('#msgLose'), str(p))
            if on('host'):
                step_shot(host, 2)
                # the smallest phone: Back and Next side by side, inside the screen
                w, h = DEVICES['phone-small']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                b = host.evaluate("(() => { const a = document.getElementById('stepBack').getBoundingClientRect(), n = document.getElementById('stepNext').getBoundingClientRect(); return [Math.abs(a.top - n.top) < 1, a.left >= 0, n.right <= innerWidth, Math.round(Math.min(a.height, n.height))]; })()")
                check('host step 2 (phone-small): Back and Next side by side inside the screen', b[0] and b[1] and b[2] and b[3] >= MIN_TAP, str(b))
                shot(host, 'host-step-2-phone-small'); page_checks(host, 'host step 2 (phone-small)')
                f = host.evaluate("""(() => { const sl = document.querySelector('#stepper [aria-current=step] .sl'), keep = sl.textContent, lh = parseFloat(getComputedStyle(sl).lineHeight), bad = [];
                  for (const l of Object.keys(I18N.T)) for (const n of I18N.get(l).stepNames) { sl.textContent = n; if (sl.scrollWidth > sl.clientWidth || sl.getBoundingClientRect().height > 2 * lh + 1) bad.push(l + ': ' + n); }
                  sl.textContent = keep; return bad; })()""")
                check('host stepper (phone-small): every step name fits, at most two lines, in every language', not f, ', '.join(f))
                host.set_viewport_size({'width': 1366, 'height': 850})
                host.click('#stepBack'); time.sleep(0.2); step_is(host, 1, 'host setup after Back')
                next_step(host)
                # a language change translates the indicator and Back/Next and keeps the step
                host.click('#lang>summary'); host.click('#lang [data-v="es"]'); time.sleep(0.2)
                es = host.evaluate("""(() => { const T = I18N.get('es'), c = document.querySelector('#stepper [aria-current=step]');
                  return [c && +c.dataset.go, c && c.querySelector('.sl').textContent === T.stepNames[1], document.getElementById('stepNext').textContent.includes(T.next),
                    document.getElementById('stepBack').textContent.includes(T.back), document.getElementById('stepNav').getAttribute('aria-label') === T.stepOf(2, 4)]; })()""")
                check('host setup: switching to Spanish translates the indicator and Back/Next, keeps step 2', es == [2, True, True, True, True], str(es))
                host.click('#lang>summary'); host.click('#lang [data-v="en"]'); time.sleep(0.2)
            # step 3, prizes
            next_step(host); step_is(host, 3, 'host setup after Next')
            check('host setup: no card-type picker', host.evaluate("!document.getElementById('fmt')"))
            # add a drawn prize: three squares of the top row
            host.click('#addPrize'); time.sleep(0.3); host.click('#tabDraw')
            for dev in ('phone-portrait', 'desktop'):
                w, h = DEVICES[dev]; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                shot(host, f'host-draw-{dev}'); page_checks(host, f'prize editor draw ({dev})')
            host.click('#drawGrid [data-cell="0"]'); host.click('#drawGrid [data-cell="2"]'); host.click('#drawGrid [data-cell="4"]')
            host.click('#tabGal'); time.sleep(0.2)
            w, h = DEVICES['phone-portrait']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
            shot(host, 'host-gallery-phone'); page_checks(host, 'prize editor gallery (phone-portrait)')
            host.click('#tabDraw'); host.click('#shDone'); time.sleep(1.2)
            check('drawn prize added', host.evaluate("document.querySelectorAll('.pz[data-k]').length") == 3)
            check('prize estimates shown', 'canci' in host.inner_text('#prizeList').lower() or 'song' in host.inner_text('#prizeList').lower())
            shot(host, 'host-prizes-us-phone', full=True); page_checks(host, 'host setup us (phone-portrait)')
            host.set_viewport_size({'width': 1366, 'height': 850})
            if on('host'): step_shot(host, 3)
            # reload mid-setup: back on step 3 with the prizes and the playlist
            kept = "[document.querySelectorAll('.pz[data-k]').length, document.getElementById('plCount').textContent]"
            before = host.evaluate(kept); host.reload(); ready(host)
            step_is(host, 3, 'host setup after reload')
            check('host setup after reload: prizes and playlist kept', host.evaluate(kept) == before and before[0] == 3, f'{host.evaluate(kept)} vs {before}')
            # step 4, extras and start
            next_step(host); r = step_is(host, 4, 'host setup after Next')
            check('host setup step 4: Start instead of Next, Back shown, no photos fold', r['next'] == 'hidden' and host.is_visible('#create') and host.is_visible('#stepBack') and not host.is_visible('#tPhotos'), str(r))
            if on('host'):
                step_shot(host, 4)
                # a done step in the indicator goes back to it; later steps can't be tapped
                host.click('#stepper [data-go="2"]'); time.sleep(0.2); step_is(host, 2, 'host setup after tapping step 2')
                check('host setup: steps after the current one are not tappable', host.evaluate("[...document.querySelectorAll('#stepper [data-go]')].map(b => b.disabled).join()") == 'false,false,true,true')
                next_step(host); next_step(host); step_is(host, 4, 'host setup back to step 4')
                for dev in ('desktop', 'phone-portrait'):
                    w, h = DEVICES[dev]; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                    shot(host, f'host-setup-{dev}', full=True); page_checks(host, f'host setup ({dev})')
                # special event dropdown: same icon slot in every option ("None" empty), event icons loaded, list on screen
                for dev in ('phone-small', 'desktop'):
                    w, h = DEVICES[dev]; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                    host.evaluate("document.getElementById('eventMenu').scrollIntoView({block: 'start'})"); host.click('#eventCur')
                    settle(host, EVENT_OPEN)
                    ev = host.evaluate("""(() => { const o = [...document.querySelectorAll('#eventPick [data-v]')], s = o.map(b => b.querySelector('.evico')), p = document.getElementById('eventPick').getBoundingClientRect();
                      return {n: o.length, slots: s.map(e => e ? Math.round(e.getBoundingClientRect().width) : 0), imgs: o.filter(b => b.dataset.v).map(b => { const i = b.querySelector('.evico img'); return !!i && i.complete && i.naturalWidth > 0; }),
                        none: !s[0] || !s[0].children.length, inside: p.left >= 0 && p.right <= innerWidth, arrow: getComputedStyle(document.querySelector('#eventCur'), '::after').rotate }; })()""")
                    check(f'host ({dev}): event options all start with an icon slot of the same width', ev['n'] >= 2 and len(set(ev['slots'])) == 1 and ev['slots'][0] > 0 and ev['none'], str(ev['slots']))
                    check(f'host ({dev}): every event option shows its icon (loaded)', ev['imgs'] and all(ev['imgs']), str(ev['imgs']))
                    check(f'host ({dev}): open event list inside the screen, arrow turned', ev['inside'] and ev['arrow'] not in ('none', '0deg', ''), str(ev))
                    shot(host, f'host-event-menu-{dev}'); page_checks(host, f'host event menu open ({dev})')
                    host.keyboard.press('Escape'); settle(host, "!document.getElementById('eventMenu').open")
                    check(f'host ({dev}): Escape closes the event list', host.evaluate("!document.getElementById('eventMenu').open && document.activeElement.id === 'eventCur'"))
                host.set_viewport_size({'width': 1366, 'height': 850})
                # "More options": with the full song the gap dropdown stays shut; picking a song length updates the summary and closes the list
                host.click('#tMore'); time.sleep(0.2)
                host.click('#gap>summary'); time.sleep(0.2)
                check('host: with the full song the gap dropdown does not open', not host.evaluate("document.getElementById('gap').open"))
                host.click('#clip>summary'); settle(host, "document.getElementById('clip').open"); want = host.inner_text('#clip [data-v="30"]'); host.click('#clip [data-v="30"]'); settle(host, "!document.getElementById('clip').open")
                got = host.evaluate("[document.getElementById('clip').open, document.querySelector('#clip>summary').innerText, document.querySelector('#clip [data-v=\"30\"]').getAttribute('aria-pressed'), JSON.parse(localStorage.getItem('meca-host')).cfg.clip, document.querySelector('#gap>summary').getAttribute('aria-disabled')]")
                check('host: picking a song length closes the list, shows it, saves it and enables the gap', got == [False, want, 'true', 30, 'false'], str(got))
                host.click('#gap>summary'); settle(host, "document.getElementById('gap').open"); check('host: with a song length the gap dropdown opens', host.evaluate("document.getElementById('gap').open"))
                host.click('#gap [data-v="next"]'); host.click('#clip>summary'); host.click('#clip [data-v="0"]'); host.click('#tMore'); time.sleep(0.2)
                # the clip timer holds while the music is paused (extension faked on its own page) and goes on from there on play
                pg = watch(off_season(browser.new_page())); pg.goto(base + '/host.html?net=local'); ready(pg)
                pg.click('#tOrPaste'); pg.fill('#paste', SONG_LIST); pg.click('#useList')
                pg.evaluate("(() => { const s = JSON.parse(localStorage.getItem('meca-host')); s.cfg.clip = 30; s.setupStep = 4; localStorage.setItem('meca-host', JSON.stringify(s)); })()"); pg.reload(); ready(pg)
                pg.click('#create'); settle(pg, "document.body.classList.contains('ingame')")
                pg.evaluate("""(() => { window.__play = false; const say = m => postMessage({ __mbExt: true, ...m }, '*');
                  addEventListener('message', e => { const m = e.data; if (!m || !m.__mbPage) return;
                    if (m.type === 'getState') say({ id: m.id, type: 'state', playing: __play }); else if (m.type === 'control') say({ id: m.id, ok: true }); });
                  say({ type: 'ready', version: 'test', open: true }); })()""")
                tm = "+(document.getElementById('timer').textContent.match(/\\d+/) || [-1])[0]"
                pause = "(p => { window.__play = p; postMessage({ __mbExt: true, type: 'state', playing: p }, '*'); })"
                pg.click('#unlock'); pg.click('#todo .song >> nth=0'); time.sleep(2.3); n = pg.evaluate(tm)
                check('host: with the extension on but no music seen for the song, the clip timer still counts down', 0 < n < 29, str(n))
                pg.evaluate(pause + '(true)'); pg.click('#todo .song >> nth=0'); time.sleep(1.3)
                n0 = pg.evaluate(tm); pg.evaluate(pause + '(false)'); time.sleep(0.3); n1 = pg.evaluate(tm); time.sleep(2.7); n2 = pg.evaluate(tm)
                pg.evaluate(pause + '(true)'); time.sleep(1.6); n3 = pg.evaluate(tm)
                check('host: the clip timer holds while the music is paused and goes on from the same second on play', 0 < n0 < 30 and n1 == n2 and 0 < n3 < n2, f'{n0} → paused {n1}…{n2} → play {n3}')
                # the host can turn the clip timer off for this song only; the next song counts again
                pg.click('#timer .toff'); time.sleep(1.3); off = pg.evaluate("[document.getElementById('timer').innerHTML, document.getElementById('timer').className]")
                check('host: turning the clip timer off clears it for the song', off == ['', 'timer'], str(off))
                if pg.is_visible('#unlock'): pg.click('#unlock')   # the song list hides itself 4 s after a song is marked
                pg.click('#todo .song >> nth=0'); time.sleep(0.3); back = pg.evaluate("[" + tm + ", !!document.querySelector('#timer .toff')]")
                check('host: the next song starts the clip timer again, with its off button', back == [30, True], str(back))
                pg.set_viewport_size({'width': 375, 'height': 740}); time.sleep(0.3); shot(pg, 'host-game-clip-phone'); page_checks(pg, 'host game with clip timer (phone-portrait)')
                pg.close()
                lyrics_checks(browser, base)
                paper_checks(browser, base)
                phone_setup_checks(browser, base)
                karaoke_checks(browser, base)
            if on('host') or on('player'): remote_checks(browser, base); part('host')
            host.click('#create'); time.sleep(0.6)
            if on('host'):
                check('host game screen opens at the top', host.evaluate('scrollY') == 0, f"scrollY={host.evaluate('scrollY')}")
                check('game screen says the mode', 'manual' in host.inner_text('#modeBanner').lower())
                check('host game: the language picker is hidden (a game keeps its language)', host.evaluate(LANG_HIDDEN))
                ctx.set_offline(True); time.sleep(0.3)
                b = host.evaluate("[document.getElementById('modeBanner').className, document.getElementById('modeBanner').innerText, I18N.get(document.documentElement.lang).roomOffline]")
                check('offline: the game banner warns players cannot join', 'warn' in b[0].split() and b[1].strip() == b[2], str(b[:2]))
                shot(host, 'host-offline')
                ctx.set_offline(False); time.sleep(0.3)
                check('back online: the banner says manual again', 'manual' in host.inner_text('#modeBanner').lower())
                j = host.evaluate("(() => { const a = document.querySelector('#joinUrl'); return [a.tagName, a.target, a.rel, a.href]; })()")
                check('host: join URL is a link that opens in a new tab', j[0] == 'A' and j[1] == '_blank' and 'noopener' in j[2].split(), str(j[:3]))
                check('host: join link goes to the player page of this game', j[3].endswith(f"play.html?r={host.inner_text('#codeBig')}&net=local"), j[3])
                host.click('#helpBtn'); settle(host, VISIBLE % 'help'); shot(host, 'host-help-desktop'); check('host rules help opens', host.is_visible('#help')); host.click('#helpOk')
                w, h = DEVICES['phone-portrait']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3)
                confirm_checks(host, 'host game (phone-portrait)', '#game', 'host-confirm-phone', small=True)
                host.set_viewport_size({'width': 1366, 'height': 850}); time.sleep(0.2)
            code = host.inner_text('#codeBig'); part('player')
            player = watch(ctx.new_page())
            player.on('console', lambda m: '[mb-net]' in m.text and logs['player'].append(m.text))
            player.goto(f'{base}/play.html?r={code}&net=local')
            player.evaluate("localStorage.removeItem('meca-dev'); localStorage.setItem('meca-name', JSON.stringify('Ana'))"); player.reload()
            ready(player, READY + " && !document.getElementById('play').classList.contains('hidden') && !!document.querySelector('.cell[data-i]')")
            check('player: rules shown the first time', player.is_visible('#help'))
            player.set_viewport_size({'width': 375, 'height': 740}); time.sleep(0.5); shot(player, 'player-help-phone'); page_checks(player, 'player help (phone)', card=True)
            player.click('#helpOk'); time.sleep(0.2)
            check('player: a tap in portrait does not go full screen', player.evaluate('document.fullscreenElement === null'))
            w, h = DEVICES['phone-landscape']; player.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3)
            player.click('.cell[data-i] >> nth=0'); player.click('.cell[data-i] >> nth=2')
            time.sleep(0.3); check('player (phone-landscape): first tap goes full screen', player.evaluate('!!document.fullscreenElement'))
            player.evaluate('document.exitFullscreen()'); time.sleep(0.3)  # Playwright can't resize a full-screen window
            lg = player.evaluate("[!document.querySelector('#play').classList.contains('hidden'), !!document.querySelector('.head h1 a'), !!document.getElementById('homeLink'), getComputedStyle(document.querySelector('.head h1')).cursor]")
            check('player card: logo is not a link', lg[0] and not lg[1] and not lg[2] and lg[3] != 'pointer', str(lg))
            pev = player.evaluate("[document.documentElement.dataset.event || null, document.querySelectorAll('.evfx').length, !!document.querySelector('.evfx[data-fx=mark]')]")
            if EVENT:
                check(f'player card: follows the host\'s event "{EVENT}" (state)', pev[0] == EVENT, str(pev[0]))
                check('player: marking a cell shows the event\'s mark effect', pev[2])
                bg = player.evaluate("(() => { const e = document.querySelector('.evbg'), s = e && getComputedStyle(e); return s ? [s.display, s.pointerEvents] : null; })()")
                check('player: event background shown and lets taps through', bg and bg[0] != 'none' and bg[1] == 'none', str(bg))
            else:
                check('player: no special event', pev[0] is None, str(pev[0]))
                check('player: marking a cell adds no effect', pev[1] == 0, f'{pev[1]} .evfx')
            for dev, (w, h) in (DEVICES.items() if on('player') else ()):
                player.set_viewport_size({'width': w, 'height': h}); time.sleep(0.4)
                shot(player, f'player-us-{dev}'); page_checks(player, f'player card us ({dev})', card=True)
                if dev == 'phone-landscape':
                    # landscape: prize and card number move up into the header row, CALL is a narrow column
                    r = player.evaluate("""(() => { const q = s => document.querySelector(s).getBoundingClientRect(), h = q('.head h1'), s = q('.head > .row'), b = q('#board');
                      const top = Math.min(h.top, s.top), bot = Math.max(h.bottom, s.bottom), off = ['#prize', '#cardNo'].filter(k => { const r = q(k), m = (r.top + r.bottom) / 2; return m < top || m > bot || m > b.top; });
                      return { off, w: Math.round(q('#callBtn').width) }; })()""")
                    check(f'player card us ({dev}): prize and card number in the header row', not r['off'], ', '.join(r['off']) + ' outside it')
                    check(f'player card us ({dev}): call button 56–64px wide', 56 <= r['w'] <= 64, f"{r['w']}px")
            # the browser or network blocks the connection (faked): the player is asked to join the Wi-Fi, over the card, and the host is told
            player.set_viewport_size({'width': 375, 'height': 740}); time.sleep(0.4)
            player.evaluate("NET.fake('blocked')"); time.sleep(0.4)
            r = player.evaluate("(() => { const b = document.getElementById('blocked'), r = b.getBoundingClientRect(); return { over: b.classList.contains('over'), step: b.dataset.step, buttons: [...b.querySelectorAll('button')].filter(x => x.offsetParent).length, inside: r.left >= 0 && r.right <= innerWidth + 0.5 }; })()")
            check('player blocked: Wi-Fi box over the card with its two buttons, inside the screen', r == {'over': True, 'step': 'wifi', 'buttons': 2, 'inside': True} and player.is_visible('.cell'), str(r))
            shot(player, 'player-blocked-phone'); page_checks(player, 'player blocked (phone)', card=True)
            part('host'); T = "I18N.get(document.documentElement.lang)"
            check('host: notice says a player cannot get in and what to do', host.is_visible('#netHelp') and host.evaluate(f"document.getElementById('netHelpText').textContent === {T}.playerBlocked && document.getElementById('netHelpHint').textContent.includes({T}.useInternet)"), host.inner_text('#netHelp'))
            shot(host, 'host-player-blocked'); page_checks(host, 'host player blocked')
            host.click('#netHelpOk'); check('host: the notice can be closed', not host.is_visible('#netHelp')); part('player')
            # the player chooses the internet: in through our server (faked), same card, and the host sees which way
            player.click('#blockedHelp'); time.sleep(0.15)
            check('player help: says it is connecting over the internet', player.get_attribute('#blocked', 'data-step') == 'relay' and player.is_visible('#blocked'))
            settle(player, "document.getElementById('blocked').classList.contains('hidden')"); time.sleep(0.2)
            check('player help: back on the card, with the internet icon in the status', player.is_visible('.cell') and player.locator('#status svg').count() == 1)
            part('host'); check('host: the player playing over the internet has an icon', host.locator('#chips .pill svg').count() == 1); part('player')
            if on('player'):
                # no card yet (still connecting): the Wi-Fi step takes the whole screen. A game nobody hosts keeps the player there
                joinp = watch(ctx.new_page()); joinp.set_viewport_size({'width': 375, 'height': 740})
                joinp.goto(f'{base}/play.html?r=ZZZZZ&net=local'); ready(joinp, READY + " && !!document.querySelector('#status.ok')")
                joinp.evaluate("NET.fake('blocked')"); time.sleep(0.3)
                check('player blocked (connecting): the Wi-Fi step alone on the screen, 3 steps', joinp.is_visible('#blocked') and not joinp.is_visible('#msg') and joinp.locator('#blocked li').count() == 3)
                for dev in ('phone-portrait', 'phone-landscape'):
                    w, h = DEVICES[dev]; joinp.set_viewport_size({'width': w, 'height': h}); time.sleep(0.2)
                    shot(joinp, f'player-blocked-join-{dev}'); page_checks(joinp, f'player blocked connecting ({dev})')
                joinp.evaluate("NET.fake('failed')"); time.sleep(0.2)
                check('player: not over the internet either: 3 things to try and one button', joinp.locator('#blocked li').count() == 3 and joinp.locator('#blocked button:visible').count() == 1)
                shot(joinp, 'player-blocked-failed'); page_checks(joinp, 'player blocked failed'); joinp.close()
            # host game screen with a played song and a valid call shown
            part('host')
            host.click('#unlock'); host.click('#todo .song >> nth=0'); settle(host, MOMENT_UP)
            shot(host, 'host-photo-moment-desktop'); check('host: photo moment shows after a new song', host.is_visible('#moment'))
            # click while it is still up: on a slow machine its own timer may already be fading it
            try: host.click('#moment', timeout=3000)
            except PWTimeout: pass
            settle(host, "!document.getElementById('moment').classList.contains('on')")
            for dev in ('desktop', 'tablet', 'phone-portrait'):
                w, h = DEVICES[dev]; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3)
                shot(host, f'host-game-{dev}', full=True); page_checks(host, f'host game ({dev})')
                r = host.evaluate("(() => { const r = document.querySelector('#joinUrl').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()")
                check(f'host game ({dev}): join link tap target ≥ 40px', min(r) >= 40, f'{r[0]}x{r[1]}px')
            w, h = DEVICES['phone-landscape']; player.set_viewport_size({'width': w, 'height': h}); part('player')
            player.click('#callBtn'); time.sleep(0.8)
            shot(player, 'player-result-phone')
            if EVENT: check('player: the call shows the event\'s win/nope effect', player.evaluate("!!document.querySelector('.evfx[data-fx=win], .evfx[data-fx=nope]')"))
            part('host'); host.set_viewport_size({'width': 1366, 'height': 850}); time.sleep(0.2); shot(host, 'host-call-desktop')
            stage_checks(host, 'host call stage (desktop)', 16)
            w, h = DEVICES['phone-portrait']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3)
            shot(host, 'host-call-phone'); stage_checks(host, 'host call stage (phone-portrait)', 9)
            check('host call stage: still on within the 6 s Nope hold', host.evaluate("document.getElementById('stage').classList.contains('on')"))
            part('player')
            if on('player'):
                # a new phone (no name yet, its own other skin): the name screen follows the host's skin
                hs = host.evaluate('document.documentElement.dataset.skin')
                own = next(k for k in ('street-party', 'dance-floor') if k != hs)
                fresh = watch(ctx.new_page()); fresh.set_viewport_size({'width': 375, 'height': 740})
                fresh.add_init_script(f"localStorage.setItem('meca-skin', {json.dumps(own)}); localStorage.removeItem('meca-name')")
                fresh.goto(f'{base}/play.html?r={code}&net=local'); ready(fresh, READY + f' && document.documentElement.dataset.skin === {json.dumps(hs)}')
                check('player name screen uses the host\'s skin', fresh.is_visible('#name') and fresh.evaluate('document.documentElement.dataset.skin') == hs, f"{fresh.evaluate('document.documentElement.dataset.skin')} vs host {hs}")
                if EVENT: check(f'player name screen follows the host\'s event "{EVENT}" (peek)', fresh.evaluate('document.documentElement.dataset.event') == EVENT, str(fresh.evaluate('document.documentElement.dataset.event')))
                check('player name screen keeps the phone\'s own saved skin', fresh.evaluate("localStorage.getItem('meca-skin')") == own)
                shot(fresh, 'player-name-phone'); page_checks(fresh, 'player name (phone)'); fresh.close()
            check('player console: [mb-net] lines', bool(logs['player']), str(logs['player'][:3])); part('host')
            check('host console: [mb-net] line for the BroadcastChannel', any('BroadcastChannel' in l for l in logs['host']), str(logs['host'][:3]))
            private = ['Ana'] + [x.strip() for l in SONGS.splitlines() if ' - ' in l for x in l.split(' - ', 1)]
            leak = [l for l in logs['host'] + logs['player'] if any(x and x in l for x in private)]
            check('console: no [mb-net] line has the player name or a song', not leak, str(leak[:3]))
            if on('host'):
                # reloading mid-game keeps the language picker hidden; End game brings it back and it works
                host.set_viewport_size({'width': 1366, 'height': 850}); host.reload(); ready(host, READY + " && document.body.classList.contains('ingame')")
                check('host game after reload: the language picker stays hidden', host.evaluate(LANG_HIDDEN))
                host.click('#endBtn'); settle(host, "document.getElementById('modal').open"); host.click('#mYes'); settle(host, "!document.body.classList.contains('ingame')")
                host.click('#lang>summary'); host.click('#lang [data-v="es"]'); time.sleep(0.2)
                r = host.evaluate("[getComputedStyle(document.getElementById('lang')).display, document.documentElement.lang, document.getElementById('create').textContent.trim() === I18N.get('es').create]")
                check('host after End game: the language picker is back and switches the language', r[0] != 'none' and r[1] == 'es' and r[2], str(r))
                host.click('#lang>summary'); host.click('#lang [data-v="en"]'); time.sleep(0.2)
                # the thanks card after End game: Share always, Rate only with the extension on (HeadlessChrome has a store)
                vis = "(id => !!document.getElementById(id).getClientRects().length)"
                r = host.evaluate(f"['thanks', 'shareApp', 'rateExt'].map({vis})")
                check('host after End game: thanks card with Share, no Rate without the extension', r == [True, True, False], str(r))
                host.evaluate("postMessage({ __mbExt: true, type: 'ready', version: 'test', open: false }, '*')"); time.sleep(0.3)
                r = host.evaluate(f"[{vis}('rateExt'), document.getElementById('rateExt').href]")
                check('host after End game: Rate links to the Chrome store once the extension is on', r[0] and 'chromewebstore.google.com' in r[1], str(r))
                shot(host, 'host-thanks-desktop')
                w, h = DEVICES['phone-portrait']; host.set_viewport_size({'width': w, 'height': h}); time.sleep(0.3)
                shot(host, 'host-thanks-phone'); page_checks(host, 'host thanks card (phone-portrait)')
                host.evaluate(NO_SHARE); host.click('#shareApp'); time.sleep(0.3)
                r = host.evaluate("[window.__copied, document.getElementById('toast').textContent.trim()]")
                check('host Share without navigator.share: copies the landing link and toasts', r == ['https://mecabingo.es/en/', 'Link copied'], str(r))
                host.reload(); ready(host)
                check('host after reload: the thanks card is gone', not host.evaluate(f"{vis}('thanks')"))
            ctx.close()
        part('landing')
        for lang in (('es', 'en') if on('landing') else ()):
            for dev in (('phone-portrait', 'phone-small', 'tablet', 'desktop') if lang == 'es' else ('phone-small', 'desktop')):
                w, h = DEVICES[dev]; land = off_season(browser.new_page(viewport={'width': w, 'height': h})); land.goto(f'{base}/{lang}/'); time.sleep(0.5)
                shot(land, f'landing-{lang}-{dev}', full=True); page_checks(land, f'landing /{lang}/ ({dev})')
                # language menu: the arrow flips while open and the list keeps 24px off both edges
                rot = MENU_ROT.replace('%SEL%', '.prefs')
                closed = land.evaluate(rot); land.click('.prefs>summary'); settle(land, f"{rot} !== {json.dumps(closed)} && {MENU_IDLE}")
                r = land.evaluate(DROPDOWN_JS.replace('%SEL%', '.prefs'))
                if dev in ('phone-portrait', 'desktop'): shot(land, f'landing-{lang}-{dev}-menu')
                check(f'landing /{lang}/ ({dev}): language menu arrow flips when open', land.evaluate(rot) != closed, f'{closed} both ways')
                check(f'landing /{lang}/ ({dev}): language menu ≥ 24px from both edges, no sideways scroll', min(r['left'], r['right']) >= 24 and r['hscroll'] <= 1, f"left {r['left']}px, right {r['right']}px, scroll {r['hscroll']}px")
                land.click('.prefs>summary'); settle(land, f"{rot} === {json.dumps(closed)} && !document.querySelector('.prefs').open && {MENU_IDLE}")
                check(f'landing /{lang}/ ({dev}): language menu closes, arrow back', land.evaluate(rot) == closed and not land.evaluate("document.querySelector('.prefs').open"))
                low = land.evaluate(CHIP_CONTRAST_JS.replace("'.svc, .pill'", "'h1, h2, h3, p, .song, .btn, .rows b, .rows span, .moods button, summary, label, footer a'"))
                check(f'landing /{lang}/ ({dev}): text contrast ≥ 4.5:1', not low, str(low))
                if lang == 'es':
                    r = land.evaluate("[...document.querySelectorAll('footer a, footer button')].filter(e => e.getClientRects().length).map(e => [e.textContent, Math.round(e.getBoundingClientRect().height)]).filter(x => x[1] < 40)")
                    check(f'landing /es/ ({dev}): footer links and Share ≥ 40px tall', not r, str(r))
                land.close()
            if lang == 'es':
                # the main button goes on with the game this browser has, prepared or started
                pg = off_season(browser.new_page(viewport={'width': DEVICES['phone-small'][0], 'height': DEVICES['phone-small'][1]})); pg.goto(base + '/es/'); got = [pg.inner_text('#hostBtn')]; seen = [pg.is_visible('#hostBtn')]
                for g in ('{"phase":"setup","playlist":{}}', '{"phase":"game","playlist":{}}', '{"phase":"setup","playlist":null}'):
                    pg.evaluate(f"localStorage.setItem('meca-host', '{g}')"); pg.reload(); got.append(pg.inner_text('#hostBtn')); seen.append(pg.is_visible('#hostBtn'))
                    if '"game"' in g: shot(pg, 'landing-es-phone-small-game'); page_checks(pg, 'landing /es/ with a game started (phone-small)')
                check('landing /es/: the main button says create, edit or back to the game, as this browser has', got == ['Crear partida', 'Editar partida', 'Volver a la partida', 'Crear partida'], str(got))
                check('landing /es/: on a phone the main button only shows to go back to a started game', seen == [False, False, True, False], str(seen)); pg.close()
                # footer Rate: shown where the browser has a store page, hidden on phones and Safari; Share copies without the Web Share API
                for name, ua, want in (('iPhone Safari', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', False),
                                      ('Mac Safari', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', False), ('desktop Chrome', None, True)):
                    land = off_season(browser.new_page(viewport={'width': 375, 'height': 740}, **({'user_agent': ua} if ua else {}))); land.goto(f'{base}/es/'); time.sleep(0.3)
                    r = land.evaluate("!document.getElementById('rateWrap').hidden && !!document.getElementById('rateLink').getClientRects().length")
                    check(f'landing /es/ footer: Rate the extension {"shown" if want else "hidden"} on {name}', r == want, str(r))
                    if ua: land.close()   # the last one, desktop Chrome, stays for Share
                land.evaluate(NO_SHARE); land.click('#shareBtn'); time.sleep(0.3)
                r = land.evaluate("[window.__copied, document.querySelector('#shareMsg>span').hidden, document.getElementById('shareMsg').textContent]")
                check('landing /es/ Share without navigator.share: copies the link and says so in Spanish', r == ['https://mecabingo.es/es/', False, 'Enlace copiado'], str(r))
                land.locator('footer').scroll_into_view_if_needed(); shot(land, 'landing-es-footer-shared'); land.close()
        # every language: long words fit, also on the narrowest phone (and on a playlist and an occasion page)
        for lang in (json.load(open(os.path.join(ROOT, 'site', 'landing.i18n.json'), encoding='utf-8')) if on('landing') else ()):
            land = off_season(browser.new_page(viewport={'width': 320, 'height': 600})); land.goto(f'{base}/{lang}/')
            more = land.evaluate("['#playlists .rows a', '#occasions a'].map(q => document.querySelector(q).getAttribute('href'))")
            for name, path in (('landing', f'/{lang}/'), ('playlist page', more[0]), ('occasion page', more[1])):
                for w in (320, 1100):
                    land.set_viewport_size({'width': w, 'height': 800}); land.goto(base + path); land.evaluate('document.fonts.ready.then(() => 1)')
                    r = land.evaluate("""({ side: document.documentElement.scrollWidth - innerWidth, cut: [...document.querySelectorAll('h1, h2, h3, p, .btn, .song, .rows b, .logo, label')]
                      .filter(e => e.getClientRects().length && getComputedStyle(e).display !== 'inline' && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1)).map(e => e.textContent.trim().slice(0, 30)) })""")
                    check(f'{name} /{lang}/ ({w}px): no text cut or past the edge', r['side'] <= 1 and not r['cut'], str(r))
            land.close()
        if on('landing'):
            # the card: marking the last song of the row completes the line; a mood only changes the screenshots
            land = off_season(browser.new_page(viewport={'width': 1366, 'height': 850})); land.goto(f'{base}/es/'); time.sleep(0.4)
            msg = "[document.getElementById('lineMsg').textContent, document.getElementById('lineMsg').classList.contains('done')]"
            r = [land.evaluate(msg)]
            for song in ('Believe', 'Believe', 'Blue'): land.get_by_role('button', name=song).click(); r.append(land.evaluate(msg))
            check('landing /es/ card: one to go, line, one to go, two to go', r == [['Te falta una para línea. ¿La tienes?', False], ['¡Línea! Así de fácil se juega.', True], ['Te falta una para línea. ¿La tienes?', False], ['Te faltan 2 para línea.', False]], str(r))
            pics = "[...document.querySelectorAll('%s')].map(i => { const r = i.getBoundingClientRect(), g = i.closest('.shots, .offer').getBoundingClientRect(); return [r.left - g.left, r.top - g.top, r.width, g.right - r.right].map(Math.round) })"
            r = land.evaluate(pics % '.shots img')
            check('landing /es/ screenshots: side by side, host first and wider', len(r) == 2 and r[0][:2] == [0, 0] and r[1][1] == 0 and r[1][3] == 0 and r[0][2] > r[1][2] > 200, str(r))
            look = "[getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('h1')).fontFamily, document.querySelector('meta[name=theme-color]').content]"
            before = land.evaluate(look); land.click('.moods [data-skin=flamenco-fair]')
            r = land.evaluate("[...document.querySelectorAll('.shots img')].map(i => i.getAttribute('src')).concat(document.querySelector('.moods [aria-pressed=true]').dataset.skin, localStorage.getItem('meca-skin'))")
            check('landing /es/ mood: swaps both screenshots and is saved', r == ['/img/skins/flamenco-fair/es/host.jpg', '/img/skins/flamenco-fair/es/player.jpg', 'flamenco-fair', 'flamenco-fair'], str(r))
            check('landing /es/ mood: the page keeps its own look', land.evaluate(look) == before, f'{before} → {land.evaluate(look)}')
            land.goto(base + land.evaluate("document.querySelector('#playlists .rows a').getAttribute('href')"))
            r = land.evaluate(pics % '.offer img')
            check('playlist page /es/ screenshot: to the right of the offer', len(r) == 1 and r[0][0] > 400 and r[0][1] <= 2 and r[0][3] <= 2, str(r))
            land.close()
        # chips readable on every skin: host paste screen
        skins = json.load(open(os.path.join(ROOT, 'site', 'skins', 'skins.json'), encoding='utf-8'))['order']
        for skin in (skins if on('host') else ()):
            ctx = off_season(browser.new_context(viewport={'width': 1366, 'height': 850}))
            ctx.add_init_script(f"localStorage.setItem('meca-skin', {json.dumps(skin)})")
            pg = ctx.new_page()
            part('host'); pg.goto(base + '/host.html?net=local'); time.sleep(0.4)
            shot(pg, f'chips-{skin}-host-paste', full=True); chip_contrast(pg, f'skin {skin} · host paste (desktop)')
            ctx.close()
        browser.close()
    srv.shutdown()
    failed = [r for r in results if not r[1]]
    sections = f'Sections: {ONLY} (UX_ONLY={ONLY})' if ONLY else f"Sections: {', '.join(SECTIONS)} (all)"
    lines = ['# Meca Bingo · UX report', '', sections, '', f'{len(results) - len(failed)}/{len(results)} checks passed', '']
    lines += [f"- {'✅' if ok else '❌'} {n}" + (f' — {d}' if (d and not ok) else '') for n, ok, d in results]
    lines += ['', 'Screenshots:', ''] + [f'- {f}' for f in sorted(os.listdir(OUT)) if f.endswith('.png')]
    open(os.path.join(OUT, 'report.md'), 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print('\n'.join(lines[:5] + [l for l in lines if l.startswith('- ❌')]))
    if not results: print('No checks ran'); return 1
    return 1 if failed else 0

if __name__ == '__main__':
    sys.exit(run())
