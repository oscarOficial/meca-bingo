// Host game: the karaoke video of the song that is playing, on a panel the host opens on purpose, like the lyrics. The music stops
// and stays stopped: the host goes on to the next song by hand. The card marks don't change.
// YouTube's own embedded player (IFrame API), loaded only when the panel opens; nothing of ours may cover it (YouTube's rules).
(function () {
  const { $, icon, esc } = FX;
  const T = () => I18N.get(document.documentElement.lang);
  const API = 'https://www.youtube.com/iframe_api';
  let H = null, api = null, yt = null, ready = false, playing = false, held = false, now = -1, opener = null, turn = 0;   // now: the song the button is for; held: paused for a call; turn: which opening this is
  const isOpen = () => $('karaoke').classList.contains('on');

  const loadApi = () => api || (api = new Promise((ok, no) => {
    if (window.YT && YT.Player) return ok();
    window.onYouTubeIframeAPIReady = ok;
    const s = document.createElement('script'); s.src = API; s.onerror = no; document.head.appendChild(s); setTimeout(no, 15000);
  }).catch(e => { api = null; throw e; }));

  // an open video stays: the host may be singing while something else marks a song
  function song(i) { now = i === undefined ? -1 : i; draw(); }
  function draw() { $('karaokeBtn').classList.toggle('hidden', !H || now < 0 || !H.video(now)); }
  function texts() { const t = T(), b = $('karaokeBtn'); b.innerHTML = icon('mic') + ' Karaoke'; b.title = t.karBtnHint; $('karClose').textContent = '✕ ' + t.karClose; draw(); }
  const say = html => { $('karFrame').innerHTML = `<div class="karmsg">${html}</div>`; };
  const failed = (msg, id) => say(`<p>${esc(msg)}</p><a class="btn" href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc(T().karWatch)}</a>`);

  async function open() {
    const id = now >= 0 && H.video(now); if (!id || isOpen()) return;
    const me = ++turn, tr = H.track(now), here = () => me === turn && isOpen(); opener = document.activeElement;
    $('karNow').textContent = tr.title; $('karBy').textContent = tr.artist; $('karNote').textContent = ''; say(`<p>${esc(T().karLoading)}</p>`);
    $('karaoke').classList.add('on'); $('karaoke').setAttribute('aria-hidden', 'false'); document.querySelector('.wrap').inert = true; $('karClose').focus({ preventScroll: true });
    H.pause().then(ok => { if (!ok && here()) $('karNote').textContent = T().karPauseYou; });
    // its owner only lets it play on YouTube: a tab there (opened within the click, or the browser blocks it); this panel waits for the host
    if (H.outside(now)) { failed(T().karOpened, id); window.open('https://www.youtube.com/watch?v=' + encodeURIComponent(id), '_blank', 'noopener'); return; }
    try { await loadApi(); } catch (e) { if (here()) failed(T().karNoYoutube, id); return; }
    if (!here()) return;
    $('karFrame').innerHTML = '<div id="karPlayer"></div>';
    const mine = f => e => { if (here()) f(e); };
    yt = new YT.Player('karPlayer', { width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com', videoId: id,
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, iv_load_policy: 3, hl: document.documentElement.lang },
      events: { onReady: mine(() => { ready = true; if (!held) yt.playVideo(); }), onError: mine(() => { drop(); failed(T().karBlocked, id); }),
        onStateChange: mine(e => { playing = e.data === 1; if (playing && held) yt.pauseVideo(); if (e.data === 0) close(); }) } });
  }
  function drop() { if (yt) { try { yt.destroy(); } catch (e) {} } yt = null; ready = playing = held = false; }
  function close() {
    if (!isOpen()) return;
    turn++; drop(); $('karFrame').innerHTML = '';
    $('karaoke').classList.remove('on'); $('karaoke').setAttribute('aria-hidden', 'true'); document.querySelector('.wrap').inert = false;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  // a call covers the screen with its verdict: the video stops and goes on after it
  function hold() { if (isOpen() && yt && (playing || !ready)) { held = true; if (ready) yt.pauseVideo(); } }
  function release() { if (held) { held = false; if (ready) yt.playVideo(); } }

  $('karaokeBtn').onclick = open; $('karClose').onclick = close;
  const covered = () => document.querySelector('dialog[open]') || $('stage').classList.contains('on');
  addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen() && !covered()) close(); });
  // can: from the remote; a video that only plays on YouTube needs a click on this screen to open its tab
  const can = () => !!H && now >= 0 && !!H.video(now) && !H.outside(now);
  window.KARAOKE = { init(h) { H = h; }, texts, song, open, can, isOpen, hold, release, close };
})();
