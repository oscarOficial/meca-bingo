// Host game, karaoke: plays the songs' YouTube videos on the host screen, in random order, and marks each one when it starts.
// YouTube's own embedded player (IFrame API), loaded only when the host presses START; nothing may cover it (YouTube's rules).
(function () {
  const { $, icon, toast, esc } = FX;
  const T = () => I18N.get(document.documentElement.lang);
  const API = 'https://www.youtube.com/iframe_api', MAX_FAILS = 3;
  let H = null, api = null, yt = null, ready = false, cur = null, playing = false, held = false, waiting = false, loading = false;
  let failed = [], tick = null, noClip = false;   // cur: { i, marked }; held: paused for a call; waiting: time is up, the host continues; failed: songs whose video didn't play since the last one that did

  const loadApi = () => api || (api = new Promise((ok, no) => {
    if (window.YT && YT.Player) return ok();
    window.onYouTubeIframeAPIReady = ok;
    const s = document.createElement('script'); s.src = API; s.onerror = no; document.head.appendChild(s); setTimeout(no, 15000);
  }).catch(e => { api = null; throw e; }));

  const track = i => H.tracks()[i];
  function pickNext() {
    const used = new Set([...H.played(), ...failed]), left = H.tracks().map((_, i) => i).filter(i => !used.has(i));
    return left.length ? left[Math.floor(Math.random() * left.length)] : -1;
  }
  async function play(i) {
    if (loading) return;
    waiting = false; noClip = false; held = false;
    if (i === undefined) i = pickNext();
    if (i < 0) return finish();
    cur = { i, marked: H.played().includes(i) }; playing = false; draw();
    if (yt && ready) { yt.loadVideoById(track(i).video); return; }
    if (yt) return;   // its onReady plays the current song
    loading = true; draw();
    try { await loadApi(); } catch (e) { loading = false; cur = null; draw(); toast(() => T().karNoYoutube, 8000, 'triangle-exclamation-point'); return; }
    loading = false; if (!cur) return draw();   // the game ended meanwhile
    yt = new YT.Player('karPlayer', { width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com', videoId: track(cur.i).video,
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, fs: 0, iv_load_policy: 3, hl: document.documentElement.lang },
      events: { onReady() { ready = true; if (cur) yt.loadVideoById(track(cur.i).video); }, onStateChange: e => onState(e.data), onError } });
    clearInterval(tick); tick = setInterval(clip, 500); draw();
  }
  function onState(s) {
    if (!cur) return;
    if (s === 1) {
      playing = true; waiting = false;
      if (held) yt.pauseVideo();
      if (!cur.marked) { cur.marked = true; const skipped = failed; failed = []; skipped.concat(cur.i).forEach(H.mark); if (skipped.length) tellSkipped(skipped); }
    } else if (s === 2) playing = false;
    else if (s === 0) { playing = false; if (cur.marked) play(); }
    draw();
  }
  // the cards already carry the song, so it counts as played: once another video proves YouTube itself works
  const tellSkipped = l => toast(() => T().karSkipped(l.map(i => track(i).title).join(', ')), 9000, 'triangle-exclamation-point');
  function onError() {
    if (!cur) return;
    if (!cur.marked) failed.push(cur.i);
    if (failed.length >= MAX_FAILS) { failed = []; cur = null; playing = false; draw(); toast(() => T().karNoYoutube, 8000, 'triangle-exclamation-point'); return; }
    play();
  }
  function finish() {
    if (failed.length) { const l = failed; failed = []; l.forEach(H.mark); tellSkipped(l); }
    if (yt && ready) yt.stopVideo();
    cur = null; playing = false; draw();
  }
  // the song's time, by the video's own clock: adverts, loading and pauses don't count
  function clip() {
    const max = H.clip(); if (!cur || !cur.marked || !playing || noClip || !max || !yt.getCurrentTime) return drawTimer();
    const left = Math.max(0, Math.ceil(max - yt.getCurrentTime())); drawTimer(left);
    if (left > 0) return;
    if (H.pauseAtEnd()) { waiting = true; playing = false; yt.pauseVideo(); draw(); } else play();
  }
  function toggle() {
    if (!cur || waiting) return play();
    if (!ready) return;
    if (playing) yt.pauseVideo(); else { held = false; yt.playVideo(); }
  }
  // a call covers the screen with its verdict: the video stops and goes on after it
  function hold() { if (cur && ready && (playing || !cur.marked)) { held = true; yt.pauseVideo(); } }
  function release() { if (held) { held = false; if (cur && ready && !waiting) yt.playVideo(); } }
  function stop() {
    clearInterval(tick); tick = null; if (yt) { try { yt.destroy(); } catch (e) {} }
    yt = null; ready = false; cur = null; playing = held = waiting = false; failed = [];
    $('karFrame').innerHTML = '<div id="karPlayer"></div>'; draw();
  }

  let shown = '';
  function drawTimer(left) {
    const el = $('karTimer'), on = left !== undefined, key = on ? 'on' + document.documentElement.lang : '';
    if (key !== shown) { shown = key; el.innerHTML = on ? `${icon('timer')} <span class="tl"></span><button type="button" class="toff" title="${esc(T().timerOff)}" aria-label="${esc(T().timerOff)}">${icon('timer-off')}</button>` : ''; if (on) el.querySelector('.toff').onclick = () => { noClip = true; drawTimer(); }; }
    if (on) el.querySelector('.tl').textContent = left;
  }
  function draw() {
    if (!H) return;
    const t = T(), on = H.on(); $('karCard').classList.toggle('hidden', !on); document.body.classList.toggle('kar', on); if (!on) return;
    const over = !cur && pickNext() < 0, tr = cur && track(cur.i), again = H.played().length > 0;
    $('karFrame').classList.toggle('hidden', !yt || !cur); $('karPoster').classList.toggle('hidden', !!(yt && cur));
    $('karStart').classList.toggle('hidden', over); $('karStart').disabled = loading; $('karStart').innerHTML = loading ? esc(t.karLoading) : icon('play') + ' ' + esc(again ? t.karGoOn : t.startMusic);
    $('karMsg').textContent = over ? t.karDone : t.karPoster;
    $('karBar').classList.toggle('hidden', !cur);
    if (tr) { $('karNow').textContent = tr.title; $('karBy').textContent = tr.artist; }
    const tg = $('karToggle'), nx = $('karNext'), off = waiting || !playing;
    tg.classList.toggle('hidden', waiting); tg.innerHTML = icon(off ? 'play' : 'pause'); tg.title = off ? t.ctlPlay : t.ctlPause; tg.setAttribute('aria-label', tg.title);
    nx.innerHTML = icon('skip-forward') + (waiting ? ' ' + esc(t.ctlNext) : ''); nx.title = t.ctlNext; nx.setAttribute('aria-label', t.ctlNext);
    drawTimer();
  }
  $('karStart').onclick = () => play(); $('karToggle').onclick = toggle; $('karNext').onclick = () => play();

  window.KARAOKE = { init(h) { H = h; }, draw, play, hold, release, stop };
})();
