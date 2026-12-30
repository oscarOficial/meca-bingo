// Host setup, karaoke: the host's own playlist → its songs copied for a converter (TuneMyMusic makes a YouTube playlist of
// karaoke videos) → that playlist's link → each song with its video, to review, before the usual setup steps.
// Everything is kept in S.kar (host.js): { open, songs: { title, tracks }, list: { title, url, videos }, rows: [{ title, artist, id, name, state }] }
// state: 'ok', 'check' (the host has to look at it), 'none' (no video), 'blocked' (YouTube doesn't play it here)
// or 'extra' (in the karaoke playlist but not in the host's: out unless the host adds it)
(function () {
  const { $, icon, toast, esc } = FX;
  const T = () => I18N.get(document.documentElement.lang);
  const warn = (msg, ms = 8000) => toast(msg, ms, 'triangle-exclamation-point');
  const CONVERTER = 'https://www.tunemymusic.com/transfer/freetext-to-youtube';
  const watchUrl = id => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
  const searchUrl = r => 'https://www.youtube.com/results?search_query=' + encodeURIComponent([MB.shortName(r.title), r.artist, 'karaoke'].filter(Boolean).join(' '));
  let H = null, edit = -1, checking = 0;   // H: what host.js gives (init); edit: the row open for editing; checking: the check in progress
  const K = () => H.state();
  const usable = r => r.id && (r.state === 'ok' || r.state === 'check');

  // ---------------- data ----------------
  async function ask(path) {
    let r, d;
    try { r = await fetch(path); d = await r.json(); } catch (e) { throw PLAYLISTS.fail(() => T().errNetwork); }
    if (!r.ok) throw PLAYLISTS.fail(() => d.error === 'unsupported' ? T().karOnlyYoutube : d.error === 'empty' ? T().errEmpty('YouTube') : T().karUnreadable);
    return d;
  }
  // what YouTube says about these videos, 25 at a time (the Worker's limit)
  async function info(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 25) out.push(...(await ask('/api/videos?ids=' + ids.slice(i, i + 25).join(','))).videos);
    return out;
  }
  const rowOf = v => ({ ...KMATCH.cleanName(v.name, v.channel), id: v.id, name: v.name, state: KMATCH.looksKaraoke(v) ? 'ok' : 'check' });
  function build() {
    const k = K(), vids = k.list.videos; edit = -1;
    if (k.songs) {
      const m = KMATCH.match(k.songs.tracks, vids);
      k.rows = m.rows.map(r => ({ title: r.title, artist: r.artist, id: r.video ? r.video.id : '', name: r.video ? r.video.name : '', state: !r.video ? 'none' : r.sure && KMATCH.looksKaraoke(r.video) ? 'ok' : 'check' }))
        .concat(m.extra.map(v => ({ ...rowOf(v), state: 'extra' })));
    } else k.rows = vids.map(rowOf);
  }
  // videos YouTube doesn't let play outside its site are found now, not in the middle of the game
  async function check() {
    const k = K(), rows = k.rows, me = ++checking; draw();
    try {
      const st = Object.fromEntries((await info([...new Set(rows.filter(r => r.id).map(r => r.id))])).map(v => [v.id, v.state]));
      if (me !== checking) return;
      const no = r => ['blocked', 'gone'].includes(st[r.id]);
      k.rows = rows.filter(r => !(r.state === 'extra' && no(r))); k.rows.forEach(r => { if (no(r)) r.state = 'blocked'; });
    } catch (e) {}   // not checked: the game skips a video that fails
    if (me === checking) { checking = 0; H.save(); draw(); }
  }
  async function busy(btn, fn) {
    const b = $(btn), was = b.textContent; b.disabled = true; b.textContent = T().importing;
    try { await fn(); } catch (e) { warn(e.text || e.message); } finally { b.disabled = false; b.textContent = was; }
  }
  const readSongs = () => busy('karSongsBtn', async () => {
    const url = $('karSongsUrl').value.trim(); if (!url) return;
    const pl = await PLAYLISTS.load(url, T, H.readAmazon);
    K().songs = { title: pl.title, tracks: pl.tracks.map(({ title, artist }) => ({ title, artist })), note: pl.note };
    if (K().list) { build(); H.save(); check(); } else { H.save(); draw(); }
    $('karCopy').focus();
  });
  const readList = () => busy('karListBtn', async () => {
    const url = $('karListUrl').value.trim(); if (!url) return;
    const d = await ask('/api/playlist?videos=1&url=' + encodeURIComponent(url)), seen = new Set();
    K().list = { title: d.title, url: d.url, videos: d.videos.filter(v => KMATCH.videoId(v.id) && !seen.has(v.id) && seen.add(v.id)) };
    build(); H.save(); check(); $('karReview').scrollIntoView({ behavior: 'smooth' });
  });
  // a link for one row, typed by the host: it is the right video, only whether it plays matters
  async function setVideo(i, link) {
    const id = KMATCH.videoId(link), r = K().rows[i]; if (!id) return warn(T().karBadLink);
    let v; try { [v] = await info([id]); } catch (e) { return warn(e.text || e.message); }
    if (v.state === 'blocked' || v.state === 'gone') return warn(T().karBlocked);
    Object.assign(r, { id, name: v.name, state: 'ok' }); if (edit === i) edit = -1;
    H.save(); draw();
  }
  async function addLinks() {
    const k = K(), box = $('karAdd'), have = new Set(k.rows.filter(usable).map(r => r.id));
    const all = [...new Set(box.value.split(/\s+/).map(KMATCH.videoId).filter(Boolean))].filter(id => !have.has(id));
    if (!all.length) return warn(T().karBadLink);
    const near = k.rows.filter(r => r.state === 'extra' && all.includes(r.id)), ids = all.filter(id => !near.some(r => r.id === id));
    near.forEach(r => { r.state = 'ok'; });
    await busy('karAddBtn', async () => {
      const got = await info(ids), good = got.filter(v => v.state === 'ok'), holes = k.rows.filter(r => r.state === 'none' || r.state === 'blocked');
      // a song that was waiting for its video takes it; the rest are new songs
      const m = KMATCH.match(holes, good);
      m.rows.forEach((x, i) => { if (x.video) Object.assign(holes[i], { id: x.video.id, name: x.video.name, state: 'ok' }); });
      k.rows.push(...m.extra.map(v => ({ ...rowOf(v), state: 'ok' })));
      const bad = got.length - good.length; box.value = got.filter(v => v.state !== 'ok').map(v => watchUrl(v.id)).join('\n');
      H.save(); draw(); bad ? warn(T().karSomeBad(good.length + near.length, bad)) : toast(T().karAdded(good.length + near.length), 3500, 'mic');
    });
  }
  async function copy() {
    const txt = KMATCH.lines(K().songs.tracks), box = $('karLines');
    try { await navigator.clipboard.writeText(txt); toast(T().karCopied, 5000, 'mic'); }
    catch (e) { box.value = txt; box.classList.remove('hidden'); box.focus(); box.select(); warn(T().karCopyFail); }
  }
  function done() {
    const k = K(), rows = k.rows.filter(usable); if (!rows.length) return;
    k.open = false;
    H.done({ title: (k.songs || k.list || {}).title || 'Karaoke', provider: 'youtube', karaoke: true, url: k.list ? k.list.url : '', tracks: rows.map(r => ({ title: r.title, artist: r.artist, video: r.id })) });
  }

  // ---------------- screen ----------------
  function texts() {
    const t = T(), set = (id, s) => { $(id).textContent = s; };
    $('karLink').innerHTML = icon('mic') + ' ' + esc(t.karLink); $('karTitle').innerHTML = icon('mic') + ' Karaoke'; set('karSub', t.karSub);
    set('karS1', t.karS1); set('karS1Hint', t.karS1Hint); set('karSongsBtn', t.import); $('karSongsUrl').placeholder = t.pastePh; $('karSongsUrl').setAttribute('aria-label', t.karS1);
    set('karCopy', t.karCopy); set('karTmm', t.karOpenTmm); $('karTmm').href = CONVERTER; $('karHow').innerHTML = t.karHow.map(x => `<li>${esc(x)}</li>`).join(''); $('karLines').setAttribute('aria-label', t.karCopy);
    set('karS2', t.karS2); set('karS2Hint', t.karS2Hint); set('karListBtn', t.import); $('karListUrl').placeholder = 'youtube.com/playlist?list=…'; $('karListUrl').setAttribute('aria-label', t.karS2);
    set('karS3', t.karS3); set('karOut', t.karOut); set('karAddLbl', t.karAdd); $('karAdd').placeholder = t.karAddHint; set('karAddBtn', t.karAddBtn);
    $('karTerms').innerHTML = `${esc(t.karTerms)} <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">${esc(t.karTermsYt)}</a> · <a href="privacy.html" target="_blank">${esc(t.karTermsPriv)}</a>`;
    set('karBack', '← ' + t.back); set('karGo', t.next + ' →');
  }
  function row(r, i) {
    const t = T(), ok = r.state === 'ok', open = edit === i, extra = r.state === 'extra', bad = !usable(r) && !extra;
    const btn = (a, label, html, cls = '') => `<button type="button" class="btn ${cls}" data-a="${a}" title="${esc(label)}" aria-label="${esc(label + ': ' + r.title)}">${html}</button>`;
    const link = r.id ? `<a href="${esc(watchUrl(r.id))}" target="_blank" rel="noopener">${esc(r.name || 'YouTube')} ↗</a>` : '';
    return `<div class="kr${ok || extra ? '' : ' fix'}" data-i="${i}"><span class="kst" aria-hidden="true">${ok ? '✓' : extra ? '' : icon('triangle-exclamation-point')}</span>
      <div class="krt"><b>${esc(r.title)}</b><small>${esc(r.artist)}</small></div>
      <div class="krb">${r.artist ? btn('swap', t.karSwap, '⇄') : ''}${btn('edit', t.karEdit, icon('pencil'))}${btn('del', t.remove, icon('trash'))}</div>
      ${extra ? `<p class="krm ex">${link} <button type="button" class="btn" data-a="yes">${esc(t.karAddBtn)}</button></p>` : ok ? '' : `<p class="krm">${esc(r.state === 'check' ? t.karCheck : r.state === 'blocked' ? t.karBlocked : t.karMissing)} ${link}${r.state === 'check' ? ` <button type="button" class="btn" data-a="yes">${esc(t.karYes)}</button>` : ''}</p>`}
      ${open ? `<form class="kre" data-f="names"><input type="text" name="title" value="${esc(r.title)}" aria-label="${esc(t.karSong)}" placeholder="${esc(t.karSong)}"><input type="text" name="artist" value="${esc(r.artist)}" aria-label="${esc(t.karArtist)}" placeholder="${esc(t.karArtist)}"><button class="btn">${esc(t.done)}</button></form>` : ''}
      ${open || bad ? `<form class="kre" data-f="link"><input type="url" name="link" aria-label="${esc(t.karPasteLink + ': ' + r.title)}" placeholder="${esc(t.karPasteLink)}"><button class="btn">${esc(t.karUse)}</button><a class="btn" href="${esc(searchUrl(r))}" target="_blank" rel="noopener">${esc(t.karSearch)}</a></form>` : ''}</div>`;
  }
  function draw() {
    const t = T(), k = K();
    $('karGot').classList.toggle('hidden', !k.songs);
    if (k.songs) $('karCount').innerHTML = `<b>${esc(k.songs.title)}</b> · ${k.songs.tracks.length} ${esc(t.songs)}${k.songs.note === 'spotify100' ? `<br><span class="mut">${esc(t.spotifyNote)}</span>` : ''}`;
    const num = f => k.rows.filter(f).length, good = num(r => r.state === 'ok'), more = num(r => r.state === 'extra'), fix = k.rows.length - good - more, short = MB.minSongs('us', 1) - num(usable);
    $('karSum').innerHTML = checking ? esc(t.karChecking) : k.rows.length ? `<span class="pill ok">✓ ${esc(t.karReady(good))}</span>${fix ? ` <span class="pill warn">${esc(t.karFix(fix))}</span>` : ''}${short > 0 ? `<br><span class="bad">✗ ${esc(t.needMore(short))}</span>` : ''}` : '';
    const wasOpen = id => !!$(id) && $(id).open, okOpen = wasOpen('karOkList'), moreOpen = wasOpen('karMore'), html = f => k.rows.map((r, i) => f(r) ? row(r, i) : '').join('');
    // what needs the host first, the rest folded
    $('karRows').innerHTML = html(r => r.state !== 'ok' && r.state !== 'extra') + (good ? `<details id="karOkList"${okOpen || !(fix || more) ? ' open' : ''}><summary>${esc(t.karReady(good))}</summary>${html(r => r.state === 'ok')}</details>` : '')
      + (more ? `<details id="karMore"${moreOpen ? ' open' : ''}><summary>${esc(t.karExtra(more))}</summary><button type="button" class="btn" id="karAll">${esc(t.karExtraAll)}</button>${html(r => r.state === 'extra')}</details>` : '');
    $('karOut').classList.toggle('hidden', !k.rows.some(r => r.state === 'none' || r.state === 'blocked'));
    $('karGo').disabled = !num(usable) || !!checking;
  }
  $('karRows').onclick = e => {
    if (e.target.closest('#karAll')) { K().rows.forEach(r => { if (r.state === 'extra') r.state = 'ok'; }); H.save(); draw(); return; }
    const b = e.target.closest('[data-a]'); if (!b) return;
    const rows = K().rows, i = +b.closest('[data-i]').dataset.i, r = rows[i], a = b.dataset.a;
    if (a === 'swap') [r.title, r.artist] = [r.artist, r.title];
    else if (a === 'yes') r.state = 'ok';
    else if (a === 'edit') edit = edit === i ? -1 : i;
    else if (a === 'del') { rows.splice(i, 1); edit = -1; }
    H.save(); draw();
    const next = a === 'edit' && edit === i ? document.querySelector(`#karRows [data-i="${i}"] input`) : document.querySelector(`#karRows [data-i="${i}"] [data-a=${a === 'yes' || a === 'del' ? 'edit' : a}]`);
    if (next) next.focus({ preventScroll: true });
  };
  $('karRows').onsubmit = e => {
    e.preventDefault(); const f = e.target, i = +f.closest('[data-i]').dataset.i, r = K().rows[i];
    if (f.dataset.f === 'link') { setVideo(i, f.elements.link.value); return; }
    const title = f.elements.title.value.trim(); if (!title) return;
    r.title = title.slice(0, 120); r.artist = f.elements.artist.value.trim().slice(0, 120); edit = -1; H.save(); draw();
  };
  $('karSongsForm').onsubmit = e => { e.preventDefault(); readSongs(); };
  $('karListForm').onsubmit = e => { e.preventDefault(); readList(); };
  $('karAddForm').onsubmit = e => { e.preventDefault(); addLinks(); };
  $('karCopy').onclick = copy;
  $('karLink').onclick = () => { K().open = true; H.save(); H.redraw(); scrollTo(0, 0); };
  $('karBack').onclick = () => { K().open = false; H.save(); H.redraw(); scrollTo(0, 0); };
  $('karGo').onclick = done;

  window.KARAOKE_SETUP = { init(h) { H = h; }, texts() { texts(); draw(); }, draw };
})();
