// Host: the lyrics of the song that is playing, on a panel the host opens on purpose (they give the song away).
// Words from /api/lyrics (our Worker asks LRCLIB), only while the panel is open. Timing from the extension's position
// messages, counted on in between; without them (no extension, an older one, music on a TV) the whole lyrics show, unhighlighted.
(function () {
  const { $, esc } = FX;
  const T = () => I18N.get(document.documentElement.lang);
  const got = new Map();   // answers per song and length
  let song = null, data = null, media = null, cur = -2, tick = null, opener = null, lastHeard = null;   // media: the extension's last position
  let heardAt = 0, reset = null, resetT = null, warned = false;
  const isOpen = () => $('lyrics').classList.contains('on');
  const keyOf = s => s.key + '|' + s.dur;
  const posOf = c => c.pos + (c.playing ? (Date.now() - c.ts) / 1000 : 0);   // a position counted on to now

  // the song the lyrics are for (no title: none); its length (seconds) helps LRCLIB pick the right version.
  // heard: the extension hears it, so its position messages time it; a song the host marked has no timing
  function setSong(title, artist, dur, heard) {
    // the song the extension hears wins over one the host marks by hand while it plays (polled every 2 s)
    if (title && !heard && song && song.heard && Date.now() - heardAt < 6000) return;
    if (heard) heardAt = Date.now();
    const key = title ? title + '|' + (artist || '') : null;
    // the music moved on by itself (song over, clip timer): close, or the next song's lyrics would give it away.
    // Only a new song the extension hears: the host can't mark one with the panel open, and the player may name it differently
    if (heard && key !== lastHeard) { if (lastHeard) close(); lastHeard = key; }
    if (key && song && key === song.key) { if (heard) song.heard = true; if (dur > 0 && !song.dur) { song.dur = Math.round(dur); if (isOpen()) load(); } sync(); return; }
    song = key ? { key, title, artist: artist || '', dur: dur > 0 ? Math.round(dur) : 0, heard: !!heard } : null; data = null; dropReset();
    $('lyricsBtn').classList.toggle('hidden', !song);
    if (!song) close(); else if (isOpen()) load();
  }
  // where the music is: { pos (s), playing, ts (when pos was read) }; the track message counts as playing
  // On a song change the player sends its position (~0 s) before the new song (held 1.5 s): a jump back to the start
  // waits for the song, and only applies by itself 2.5 s later (the same song started again)
  function setPos(m) {
    if (m.type === 'track') dropReset();
    if (typeof m.pos !== 'number' || !isFinite(m.pos)) return;
    const at = { pos: m.pos, playing: m.playing !== false, ts: typeof m.ts === 'number' ? m.ts : Date.now() };
    if (m.type === 'pos' && song && song.heard && m.pos < 2 && media && posOf(media) > 5) {
      reset = at; if (!resetT) resetT = setTimeout(() => { const r = reset; dropReset(); media = r; sync(); }, 2500);
      return;
    }
    dropReset(); media = at; sync();
  }
  function dropReset() { clearTimeout(resetT); resetT = null; reset = null; }
  async function load() {
    const k = keyOf(song); data = got.get(k) || null; draw();
    if (data) return;
    const q = new URLSearchParams({ title: song.title, artist: song.artist }); if (song.dur) q.set('duration', song.dur);
    let d;
    try { const r = await fetch('/api/lyrics?' + q); d = await r.json(); if (!r.ok) d = { error: true }; } catch (e) { d = { error: true }; }
    if (!d.error) got.set(k, d);
    if (song && keyOf(song) === k) { data = d; draw(); }   // else the song changed meanwhile
  }
  function draw() {
    const t = T(), box = $('lyrBody'), d = data, msg = s => `<p class="lyrmsg">${esc(s)}</p>`;
    cur = -2; box.className = 'lyrbody'; box.scrollTop = 0;
    if (!d) box.innerHTML = msg(t.lyricsLoading);
    else if (d.error) { box.innerHTML = msg(t.lyricsError) + `<button class="btn" id="lyrRetry" type="button">${esc(t.lyricsRetry)}</button>`; $('lyrRetry').onclick = retry; }
    else if (d.instrumental) box.innerHTML = msg(t.lyricsInstrumental);
    else if (!(d.synced && d.synced.length) && !d.plain) box.innerHTML = msg(t.lyricsNone);
    else if (d.synced.length) box.innerHTML = d.synced.map(l => `<p>${esc(l.text) || '♪'}</p>`).join('');
    else { box.innerHTML = '<p class="plain"></p>'; box.firstChild.textContent = d.plain; }
    sync();
  }
  // highlight the line being sung; with no timing, say the lyrics are not in time with the music
  function sync() {
    if (!isOpen()) return;
    const d = data, box = $('lyrBody'), lines = d && d.synced && d.synced.length ? d.synced : null, clock = song && song.heard && media;
    const words = d && !d.instrumental && (lines || d.plain), timed = !!(lines && clock);
    $('lyrNote').textContent = words && !timed ? T().lyricsUnsynced : '';
    box.classList.toggle('timed', timed);
    if (!timed) return;
    const p = posOf(clock);
    let i = -1; while (i + 1 < lines.length && lines[i + 1].t <= p) i++;
    if (i === cur) return; cur = i;
    [...box.children].forEach((e, k) => e.className = k < i ? 'past' : k === i ? 'cur' : '');
    const e = box.children[Math.max(i, 0)];
    box.scrollTo({ top: e.offsetTop - box.clientHeight / 3, behavior: 'smooth' });
  }
  // a failed request is not kept: try it again (focus to the close button, the retry button goes away)
  function retry() { $('lyrClose').focus({ preventScroll: true }); load(); }
  function open() {
    if (!song) return;
    opener = document.activeElement; const t = T();
    $('lyrTitle').textContent = t.lyrics; $('lyrClose').title = t.lyricsClose; $('lyrClose').setAttribute('aria-label', t.lyricsClose);
    // the button's tooltip warns of spoilers, but touch screens never show it: say it once, the first time it opens
    $('lyrWarn').textContent = warned ? '' : t.lyricsSpoiler; $('lyrWarn').classList.toggle('hidden', warned); warned = true;
    $('lyrics').classList.add('on'); $('lyrics').setAttribute('aria-hidden', 'false'); document.querySelector('.wrap').inert = true;
    load(); $('lyrClose').focus({ preventScroll: true });
    clearInterval(tick); tick = setInterval(sync, 250);
  }
  // stay: focus stays where the host acted (a music control), not back on the lyrics button
  function close(stay) {
    if (!isOpen()) return;
    $('lyrics').classList.remove('on'); $('lyrics').setAttribute('aria-hidden', 'true'); document.querySelector('.wrap').inert = false;
    clearInterval(tick); if (!stay && opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  $('lyricsBtn').onclick = open; $('lyrClose').onclick = () => close();
  // only the topmost layer: not under a dialog, the photo moment or the call verdict
  const covered = () => document.querySelector('dialog[open]') || $('moment').classList.contains('on') || $('stage').classList.contains('on');
  addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen() && !covered()) close(); });
  window.LYRICS = { song: setSong, pos: setPos, open, close, isOpen, has: () => !!song };
})();
