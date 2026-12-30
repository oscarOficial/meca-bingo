#!/usr/bin/env python3
"""End-to-end test of the extension with fake music players.

    python3 tools/build_extension.py && python3 tools/ext/players_e2e.py
    (set CHROME=/path/to/chrome to use an installed Chrome; ONLY=<player id> for one player, ONLY=import for the Amazon import alone)

For each supported player (except starting an Amazon playlist, which needs the real site) it opens a
page that behaves like the player (Media Session title/artist + media-key handlers) on the
player's real address, opens the host page, and checks that the host page sees the player,
receives the song that is playing (with where in it the music is, for the lyrics: `pos` on play and pause), follows play/pause (a muted video playing does not count),
can skip to the next song, and that a second host page opened later gets the song in getState.
During the game (the host's getState) the player tab must be covered with its title "Meca Bingo", its texts in the
language the host sends (not the browser's),
also after the song changes; "Show the player" reveals the page and its title, the next song covers it again,
and so does the music starting if it was revealed while paused.
For the players START can only open (all but Amazon): the bridge's "ready" says open: true, and with no player
tab open, "open" opens the player's address in a tab and brings the host page back to the front;
opening it again (the next game) reuses that tab.
Amazon import: a fake 48-song list that, like Amazon's, only draws the songs on screen. The host page (also with a
link from the landing page, which must wait for a click) and the paper cards page must read all 48 through a window
they open on top and close it afterwards. Offline, so nothing reaches the real site.
getState never reports signedOut for the fake player. For Spotify and Deezer, a second page with the real
signed-out marker (their log-in button, no media) must report signedOut = the player id and show the sign-in cover text.
"""
import base64, json, os, struct, sys, tempfile, time
from urllib.parse import quote
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXT = os.path.join(ROOT, 'dist', 'chrome')
PUB = os.path.join(ROOT, 'public')
SITE = json.load(open(os.path.join(ROOT, 'site.config.json'), encoding='utf-8'))['domains'][-1]   # the workers.dev address
PLAYERS = json.load(open(os.path.join(ROOT, 'extension', 'players.json'), encoding='utf-8'))['players']
ES = json.load(open(os.path.join(ROOT, 'extension', '_locales', 'es', 'messages.json'), encoding='utf-8'))   # a language other than the test browser's
# half a second of real (silent) samples, so the <audio> really plays, loops and pauses
WAV = 'data:audio/wav;base64,' + base64.b64encode(b'RIFF' + struct.pack('<I', 36 + 4000) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, 8000, 8000, 1, 8) + b'data' + struct.pack('<I', 4000) + b'\x80' * 4000).decode()
# the music is the <audio>; the muted looping <video> stands for Spotify Canvas / motion artwork, which keeps playing when the music pauses
FAKE = '''<!doctype html><title>fake player</title><body><audio id=a loop src="WAV"></audio><video id=v muted loop src="WAV"></video>
<script>
let i=0; const songs=[['Song One','Artist A'],['Song Two','Artist B'],['Song Three','Artist C']]; window.log=[];
function show(){ navigator.mediaSession.metadata=new MediaMetadata({title:songs[i][0],artist:songs[i][1]}); document.title=songs[i][0]+' - '+songs[i][1]; }
navigator.mediaSession.setActionHandler('play',()=>{log.push('play');a.play();navigator.mediaSession.playbackState='playing'});
navigator.mediaSession.setActionHandler('pause',()=>{log.push('pause');a.pause();navigator.mediaSession.playbackState='paused'});
navigator.mediaSession.setActionHandler('nexttrack',()=>{log.push('next');i=(i+1)%3;show()});
navigator.mediaSession.setActionHandler('previoustrack',()=>{log.push('prev');i=(i+2)%3;show()});
show(); v.muted=true; v.play(); a.play(); navigator.mediaSession.playbackState='playing';
</script>'''.replace('WAV', WAV)
# the top bar log-in button of a signed-out page, as the real players show it (see SIGNED_OUT in extension/provider.js)
SIGNED_OUT = {'spotify': '<button data-testid="login-button">Log in</button>',
              'deezer': '<a id="topbar-login-button" href="https://account.deezer.com/en/login?redirect_uri=https%3A%2F%2Fwww.deezer.com%2Fen%2F">Log in</a>'}
# a long Amazon playlist: 48 songs, only the 10 on screen are in the page
AMAZON_LIST = '''<!doctype html><title>Party on Amazon Music</title><body style="margin:0"><div id=box style="height:600px;overflow-y:auto"><div id=rows style="position:relative;height:2880px"></div></div><script>
function draw(){ const f=Math.floor(box.scrollTop/60), o=[]; for(let i=f;i<Math.min(48,f+10);i++) o.push(`<div data-testid="ListItem" style="position:absolute;top:${i*60}px;height:60px"><div>${i+1}</div><div>Song ${i+1}</div><div>Artist ${i+1}</div></div>`); rows.innerHTML=o.join(''); }
box.addEventListener('scroll',()=>requestAnimationFrame(draw)); draw();
</script>'''
def amazon_import(ctx):
    link, base, res = 'https://music.amazon.es/user-playlists/test?ref=share', f'https://{SITE}', {}
    ctx.route('https://music.amazon.es/**', lambda r: r.fulfill(status=200, body=AMAZON_LIST, headers={'content-type': 'text/html'}))
    ctx.route(base + '/**', serve_site)
    windows = lambda: sum('music.amazon' in pg.url for pg in ctx.pages)
    def read(pg):
        pg.click('#importBtn'); pg.wait_for_selector('#plTitle', timeout=40000)   # visible once this list is read
        for _ in range(20):
            if not windows(): break
            time.sleep(0.1)
        return [int(pg.inner_text('#plCount').split()[0]), windows()]
    hint = "!document.getElementById('amazonHint').classList.contains('hidden')"
    pg = ctx.new_page(); pg.goto(base + '/host.html'); pg.fill('#plUrl', link); pg.wait_for_function(hint, timeout=5000); res['host'] = read(pg)
    res['note'] = pg.evaluate("document.getElementById('plCheck').textContent.includes(I18N.get(document.documentElement.lang).amazonNote)"); pg.close()
    pg = ctx.new_page(); pg.goto(base + '/host.html?playlist=' + quote(link, safe='')); pg.wait_for_function(hint, timeout=5000); time.sleep(1)
    res['landing waits'] = windows() == 0 and pg.is_visible('#importBtn') and pg.is_enabled('#importBtn'); res['landing'] = read(pg)
    pg.close(); pg = ctx.new_page(); pg.goto(base + '/cards.html'); pg.fill('#plUrl', link); pg.wait_for_function(hint, timeout=5000); res['cards'] = read(pg); pg.close()
    good = res['note'] and res['landing waits'] and all(res[k] == [48, 0] for k in ('host', 'landing', 'cards'))
    return good, res
def serve_site(route):
    path = '/' + route.request.url.split('/', 3)[3].split('?')[0]
    path = path if path != '/' else '/index.html'
    if path in ('/', ''): path = '/index.html'
    if path == '/host': path = '/host.html'
    try: body = open(PUB + path, 'rb').read()
    except Exception: return route.fulfill(status=404, body='')
    ct = 'text/html' if path.endswith('.html') else 'application/javascript' if path.endswith('.js') else 'text/css' if path.endswith('.css') else 'application/octet-stream'
    route.fulfill(status=200, body=body, headers={'content-type': ct})
ok = True
with sync_playwright() as p:
    for pl_cfg in [x for x in PLAYERS if os.environ.get('ONLY') in (None, '', x['id'])]:
        name, url = pl_cfg['name'], pl_cfg['matches'][0].replace('*', 'test')
        args = [f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--autoplay-policy=no-user-gesture-required']
        if os.environ.get('CHROME'):
            kw = dict(executable_path=os.environ['CHROME'], headless=False, args=['--headless=new'] + args)
        else:
            kw = dict(channel='chromium', headless=True, args=args)
        ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), **kw)
        host_root = url.split('/')[0] + '//' + url.split('/')[2]
        ctx.route(host_root + '/**', lambda r: r.fulfill(status=200, body=FAKE, headers={'content-type': 'text/html'}))
        ctx.route(f'https://{SITE}/**', serve_site)
        host = ctx.new_page(); host.goto(f'https://{SITE}/host.html')
        host.evaluate("window.got=[];addEventListener('message',e=>{if(e.data&&e.data.__mbExt)got.push(e.data)})")
        pl = ctx.new_page(); pl.goto(url); time.sleep(3.5)
        ask = lambda m: host.evaluate("m=>new Promise(r=>{const id=Math.random();addEventListener('message',function h(e){if(e.data&&e.data.__mbExt&&e.data.id===id){removeEventListener('message',h);r(e.data)}});postMessage(Object.assign({__mbPage:true,id},m),'*')})", m)
        st = ask({'type': 'getState'})
        covered = lambda: pl.evaluate("!!document.getElementById('mb-cover') && document.title === 'Meca Bingo'")
        hidden = covered()
        pushed = lambda: [g['playing'] for g in host.evaluate('got') if g.get('type') == 'state' and 'id' not in g]
        def after_toggle(want):   # toggle, then wait up to ~2 s for getState and the pushed state to show `want`
            ask({'type': 'control', 'action': 'toggle'})
            for _ in range(10):
                time.sleep(0.2)
                g, pu = ask({'type': 'getState'}).get('playing'), pushed()
                if g == want and pu and pu[-1] == want: break
            return g == want and bool(pu) and pu[-1] == want
        start = st.get('playing') is True and pushed()[-1:] == [True]
        paused = after_toggle(False) and pl.evaluate('!v.paused && a.paused')
        resumed = after_toggle(True) and pl.evaluate('!a.paused')
        nx = ask({'type': 'control', 'action': 'next'}); time.sleep(2.5)
        tracks = [g['title'] for g in host.evaluate('got') if g.get('type') == 'track']
        moves = [g for g in host.evaluate('got') if g.get('type') == 'pos']
        timed = all(isinstance(g.get('pos'), (int, float)) for g in host.evaluate('got') if g.get('type') == 'track') and {False, True} <= {g.get('playing') for g in moves}
        log = pl.evaluate('window.log')
        hidden = hidden and covered()   # still covered after the song changed
        host = ctx.new_page(); host.goto(f'https://{SITE}/host.html'); time.sleep(1)   # opened after the song started: it missed the push
        late = (ask({'type': 'getState'}).get('track') or {}).get('title')
        tall = pl.evaluate("document.getElementById('mb-cover-show').offsetHeight") >= 40
        pl.click('#mb-cover-show'); time.sleep(0.5)
        revealed = pl.evaluate("!document.getElementById('mb-cover') && document.title === 'Song Two - Artist B'")
        ask({'type': 'control', 'action': 'next'}); time.sleep(1)
        recovered = covered()
        # revealed while paused (to press play in the tab the first time): covered again once the music starts
        ask({'type': 'control', 'action': 'toggle'}); time.sleep(1); ask({'type': 'getState'}); time.sleep(0.5)
        pl.click('#mb-cover-show'); time.sleep(0.5); open_paused = not covered() and pl.evaluate('a.paused')
        ask({'type': 'control', 'action': 'toggle'}); time.sleep(1); ask({'type': 'getState'}); time.sleep(0.6)
        covered_on_play = open_paused and covered()
        recovered = recovered and covered_on_play
        cover_ok = hidden and tall and revealed and recovered
        hint = pl.evaluate("document.getElementById('mb-cover-t').textContent")
        # the host sends its game language: the cover follows it, not the browser's language
        ask({'type': 'getState', 'lang': 'es'}); time.sleep(0.6)
        in_lang = pl.evaluate("[document.getElementById('mb-cover-t').textContent, document.getElementById('mb-cover-show').textContent]") == [ES['coverHint']['message'], ES['coverShow']['message']]
        cover_ok = cover_ok and in_lang
        signed = 'skipped'
        if pl_cfg['id'] in SIGNED_OUT:   # a signed-out page: no media, only the log-in button
            page = f'<!doctype html><title>signed out</title><body>{SIGNED_OUT[pl_cfg["id"]]}'
            ctx.route(host_root + '/signedout', lambda r: r.fulfill(status=200, body=page, headers={'content-type': 'text/html'}))
            pl.close(); pl = ctx.new_page(); pl.goto(host_root + '/signedout'); time.sleep(1.5)
            so = ask({'type': 'getState'}).get('signedOut'); time.sleep(0.5)
            text = pl.evaluate("(document.getElementById('mb-cover-t') || {}).textContent")
            signed = {'signedOut': so, 'sign-in cover': bool(text) and text != hint}
            cover_ok = cover_ok and so == pl_cfg['id'] and signed['sign-in cover']
        opened = 'skipped'
        if not pl_cfg.get('start'):   # START opens the player tab, then the host comes back
            ready = host.evaluate("new Promise(r=>{addEventListener('message',e=>{if(e.data&&e.data.__mbExt&&e.data.type==='ready')r(e.data)});postMessage({__mbPage:true,type:'hello'},'*')})")
            pl.close(); time.sleep(0.5)
            none = ask({'type': 'getState'}).get('player') is False
            # a tab the extension opens loads before Playwright's routes apply to it: load it again, now as the fake player
            ctx.on('page', lambda pg: pg.goto(url))
            op = ask({'type': 'open', 'url': url})
            tab = any(pg.url == url and pg.title() in ('Song One - Artist A', 'Meca Bingo') for pg in ctx.pages)
            visible = host.evaluate('document.visibilityState') == 'visible'
            # START in the next game: the player's tab is reused, not a second one opened
            op2 = ask({'type': 'open', 'url': url})
            one_tab = op2.get('ok') is True and sum(1 for pg in ctx.pages if pg.url == url) == 1
            opened = {'ready open': ready.get('open') is True, 'no tab before': none, 'open ok': op.get('ok') is True, 'tab': tab, 'host visible': visible, 'next game reuses the tab': one_tab}
            cover_ok = cover_ok and all(opened.values())
        good = st.get('player') and not st.get('signedOut') and start and paused and resumed and nx.get('ok') and 'Song One' in tracks and 'Song Two' in tracks and timed and 'next' in log and late == 'Song Two' and cover_ok
        ok &= bool(good)
        print(('OK ' if good else 'FAIL'), name, '| state', st, '| signedOut', st.get('signedOut'), '| signed-out page', signed, '| playing at start', start, '| paused after toggle (muted video playing)', paused, '| playing after toggle', resumed, '| next', nx.get('ok'), '| tracks', tracks, '| position with the song, on pause and play', timed, '| player log', log, '| late host song', late, '| covered in game', hidden, '| button >= 40px', tall, '| revealed', revealed, '| covered on next song', recovered, '| covered when play starts', covered_on_play, '| cover in game language', in_lang, '| START opens', opened)
        ctx.close()
    args = [f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--host-resolver-rules=MAP * ~NOTFOUND']
    kw = dict(executable_path=os.environ['CHROME'], headless=False, args=['--headless=new'] + args) if os.environ.get('CHROME') else dict(channel='chromium', headless=True, args=args)
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), **kw)
    try: good, res = amazon_import(ctx)
    except Exception as e: good, res = False, str(e).splitlines()[0]
    ok &= bool(good); print('OK ' if good else 'FAIL', 'Amazon import | [songs of 48, windows left open]', res); ctx.close()
print('all players OK' if ok else 'SOME PLAYERS FAILED')
sys.exit(0 if ok else 1)
