// Host setup, karaoke (optional): the imported playlist's songs copied for a converter (TuneMyMusic makes a YouTube playlist
// of karaoke videos) → that playlist's link → each song with its video, to review. Or no playlist at all: links pasted by hand. In the game, songs with a video get the Karaoke button.
// Everything is kept in S.kar (host.js): { open, list: { url, videos }, rows: [{ id, name, state, out, hand }] }, one row per song of the playlist, in its order
// state: 'ok', 'check' (the host should look at it), 'none' (no video) or 'gone' (removed or private)
// out: its owner only lets it play on YouTube, so the button opens it there (nothing wrong with it); hand: the host pasted it
(function () {
  const { $, icon, toast, esc } = FX;
  const T = () => I18N.get(document.documentElement.lang);
  const warn = (msg, ms = 8000) => toast(msg, ms, 'triangle-exclamation-point');
  const CONVERTER = 'https://www.tunemymusic.com/transfer/freetext-to-youtube';
  const watchUrl = id => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
  const searchUrl = s => 'https://www.youtube.com/results?search_query=' + encodeURIComponent([MB.shortName(s.title), s.artist, 'karaoke'].filter(Boolean).join(' '));
  const NONE = () => ({ id: '', name: '', state: 'none' });
  let H = null, edit = -1, checking = 0, shown = null;   // H: what host.js gives (init); edit: the row whose link is being changed; checking: the check in progress; shown: the playlist on screen
  const K = () => H.state(), songs = () => H.tracks();
  const usable = r => !!r && !!r.id && (r.state === 'ok' || r.state === 'check');
  const video = i => { const r = K().rows[i]; return usable(r) ? r.id : null; }, outside = i => !!(K().rows[i] || {}).out;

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
  // removed videos, and the ones that only play on YouTube, are found now, not in the middle of the party
  async function check() {
    const k = K(), rows = k.rows, me = ++checking; draw();
    try {
      const st = Object.fromEntries((await info([...new Set(rows.filter(r => r.id).map(r => r.id))])).map(v => [v.id, v.state]));
      if (me !== checking) return;
      rows.forEach(r => { if (st[r.id] === 'gone') r.state = 'gone'; if (r.id) r.out = st[r.id] === 'blocked'; });
    } catch (e) {}   // not checked: the game says so if a video fails
    if (me === checking) { checking = 0; H.save(); draw(); }
  }
  async function busy(btn, fn) {
    const b = $(btn), was = b.textContent; b.disabled = true; b.textContent = T().importing;
    try { await fn(); } catch (e) { warn(e.text || e.message); } finally { b.disabled = false; b.textContent = was; }
  }
  const readList = () => busy('karListBtn', async () => {
    const url = $('karListUrl').value.trim(), k = K(); if (!url) return;
    const d = await ask('/api/playlist?videos=1&url=' + encodeURIComponent(url)), seen = new Set();
    if (k !== K()) return;   // another playlist meanwhile
    k.list = { url: d.url, videos: d.videos.filter(v => KMATCH.videoId(v.id) && !seen.has(v.id) && seen.add(v.id)) }; edit = -1;
    const hand = k.rows.map(r => r.hand ? r : null);   // chosen by the host: they stay
    k.rows = KMATCH.match(songs(), k.list.videos).rows.map((r, i) => hand[i] || (r.video ? { id: r.video.id, name: r.video.name, state: r.sure && KMATCH.looksKaraoke(r.video) ? 'ok' : 'check' } : NONE()));
    H.save(); check(); $('karReview').scrollIntoView({ behavior: 'smooth' });
  });
  // a link the host pasted → its video, or null (and it says why). Any that exists is right, also if YouTube doesn't answer now
  async function find(link) {
    const id = KMATCH.videoId(link); if (!id) { warn(T().karBadLink); return null; }
    let v = {}; try { [v] = await info([id]); } catch (e) {}
    if (v.state === 'gone') { warn(T().karGone); return null; }
    const inList = K().list && K().list.videos.find(x => x.id === id);   // no name comes for a video that only plays on YouTube
    return { id, name: v.name || (inList ? inList.name : ''), state: 'ok', out: v.state === 'blocked', hand: true };
  }
  async function setVideo(i, link) {
    const r = K().rows[i], v = await find(link); if (!v) return draw();
    Object.assign(r, v); if (edit === i) edit = -1;
    H.save(); draw();
  }
  // a song added to the end of the playlist by hand, with its video or null; or the song i taken out: the rows keep going with the songs
  function added(v) { const k = K(); if (!v && !k.rows.length) return; while (k.rows.length < songs().length) k.rows.push(NONE()); if (v) k.rows[k.rows.length - 1] = v; }
  function removed(i) { K().rows.splice(i, 1); edit = -1; }
  // several links at once: each goes to the song without a video that its name says; the rest stay in the box
  async function addLinks() {
    const k = K(), box = $('karAdd');
    const have = new Set(k.rows.filter(usable).map(r => r.id)), ids = [...new Set(box.value.split(/\s+/).map(KMATCH.videoId).filter(Boolean))].filter(id => !have.has(id));
    if (!ids.length) return warn(T().karBadLink);
    await busy('karAddBtn', async () => {
      const got = await info(ids), good = got.filter(v => v.state !== 'gone'), holes = k.rows.map((r, i) => i).filter(i => !usable(k.rows[i]));
      const m = KMATCH.match(holes.map(i => songs()[i]), good); let n = 0;
      m.rows.forEach((x, j) => { if (x.video) { n++; Object.assign(k.rows[holes[j]], { id: x.video.id, name: x.video.name, state: x.sure ? 'ok' : 'check', out: x.video.state === 'blocked', hand: true }); } });
      const bad = got.length - good.length, lost = m.extra.length; box.value = got.filter(v => !good.includes(v) || m.extra.includes(v)).map(v => watchUrl(v.id)).join('\n');
      H.save(); draw(); const t = T();
      const msg = [t.karAdded(n), bad && t.karBadN(bad), lost && t.karNoSong(lost)].filter(Boolean).join(' '); bad || lost ? warn(msg) : toast(msg, 3500, 'mic');
    });
  }
  async function copy() {
    const txt = KMATCH.lines(songs()), box = $('karLines');
    try { await navigator.clipboard.writeText(txt); toast(T().karCopied, 5000, 'mic'); }
    catch (e) { box.value = txt; box.classList.remove('hidden'); box.focus(); box.select(); warn(T().karCopyFail); }
  }

  // ---------------- screen ----------------
  function texts() {
    const t = T(), set = (id, s) => { $(id).textContent = s; };
    $('karCardTitle').innerHTML = icon('mic') + ' ' + esc(t.karCardTitle); set('karCardText', t.karSub);
    $('karTitle').innerHTML = icon('mic') + ' Karaoke'; set('karSub', t.karSub); set('karManual', t.karManual);
    set('karS1', t.karS1); set('karCopy', t.karCopy); set('karTmm', t.karOpenTmm); $('karTmm').href = CONVERTER; $('karHow').innerHTML = t.karHow.map(x => `<li>${esc(x)}</li>`).join(''); $('karLines').setAttribute('aria-label', t.karCopy);
    set('karS2', t.karS2); set('karS2Hint', t.karS2Hint); set('karListBtn', t.import); $('karListUrl').placeholder = 'youtube.com/playlist?list=…'; $('karListUrl').setAttribute('aria-label', t.karS2);
    set('karS3', t.karS3); set('karOut', t.karOut); set('karAddLbl', t.karAdd); $('karAdd').placeholder = t.karAddHint; set('karAddBtn', t.karAddBtn);
    $('karTerms').innerHTML = `${esc(t.karTerms)} <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">${esc(t.karTermsYt)}</a> · <a href="privacy.html" target="_blank">${esc(t.karTermsPriv)}</a>`;
    set('karDone', t.done); set('karBack', '← ' + t.back);
  }
  function row(r, i, spare) {
    const t = T(), s = songs()[i], ok = r.state === 'ok', none = r.state === 'none', ask = r.state === 'check', open = edit === i || r.state === 'gone';
    const btn = (a, label, name) => `<button type="button" class="btn" data-a="${a}" title="${esc(label)}" aria-label="${esc(label + ': ' + s.title)}">${icon(name)}</button>`;
    const link = r.id ? `<a href="${esc(watchUrl(r.id))}" target="_blank" rel="noopener">${esc(r.name || 'YouTube')} ↗</a>` : '';
    return `<div class="kr${r.state === 'gone' ? ' fix' : ''}" data-i="${i}"><span class="kst" aria-hidden="true">${ok ? '✓' : none ? '' : icon(ask ? 'circle-question-mark' : 'triangle-exclamation-point')}</span>
      <div class="krt"><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></div>
      <div class="krb">${btn('edit', t.karChange, 'pencil')}${none ? '' : btn('del', t.karRemove, 'trash')}</div>
      ${none || ok && !r.out && !open ? '' : `<p class="krm">${esc(ask ? t.karCheck : !ok ? t.karGone : r.out ? t.karOnYt : '')} ${link}${ask ? ` <button type="button" class="btn" data-a="yes">${esc(t.karYes)}</button>` : ''}</p>`}
      ${open ? `<form class="kre"><input type="url" name="link" aria-label="${esc(t.karPasteLink + ': ' + s.title)}" placeholder="${esc(t.karPasteLink)}"><button class="btn">${esc(t.karUse)}</button><a class="btn" href="${esc(searchUrl(s))}" target="_blank" rel="noopener">${esc(t.karSearch)}</a>${spare ? `<select aria-label="${esc(t.karSpare + ': ' + s.title)}">${spare}</select>` : ''}</form>` : ''}</div>`;
  }
  function draw() {
    const t = T(), k = K(), n = songs().length; if (k.open && !k.rows.length) k.rows = songs().map(NONE);   // the videos can be pasted by hand, song by song
    if (shown !== H.tracks()) { shown = H.tracks(); edit = -1; $('karListUrl').value = k.list ? k.list.url : ''; $('karAdd').value = ''; $('karLines').classList.add('hidden'); }
    const num = f => k.rows.filter(f).length, use = num(usable), sum = use ? `<span class="pill ok">✓ ${esc(t.karCount(use, n))}</span>` : '';
    $('karCardSum').innerHTML = sum; $('karLink').textContent = use ? t.karChangeAll : t.karLink;
    if (!k.open) return;
    const fix = r => r.state === 'check' || r.state === 'gone', none = num(r => r.state === 'none'), good = num(r => r.state === 'ok');
    $('karSum').innerHTML = checking ? esc(t.karChecking) : sum + (num(fix) ? ` <span class="pill warn">${esc(t.karFix(num(fix)))}</span>` : '');
    const used = new Set(k.rows.map(r => r.id)), left = k.list ? k.list.videos.filter(v => !used.has(v.id)) : [];
    const spare = left.length ? `<option value="">${esc(t.karSpare)}</option>` + left.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('') : '';
    const isOpen = (id, def) => { const e = $(id); return (e ? e.open : def) ? ' open' : ''; }, html = f => k.rows.map((r, i) => f(r) ? row(r, i, spare) : '').join('');
    // what needs the host first, the rest folded
    $('karRows').innerHTML = html(fix) + (none ? `<details id="karNoneList"${isOpen('karNoneList', none <= 8)}><summary>${esc(t.karNone(none))}</summary>${html(r => r.state === 'none')}</details>` : '')
      + (good ? `<details id="karOkList"${isOpen('karOkList', false)}><summary>${esc(t.karReady(good))}</summary>${html(r => r.state === 'ok')}</details>` : '');
    $('karOut').classList.toggle('hidden', !none);
  }
  const at = (i, sel) => { const e = document.querySelector(`#karRows [data-i="${i}"] ${sel}`); if (e) e.focus({ preventScroll: true }); };
  $('karRows').onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const rows = K().rows, i = +b.closest('[data-i]').dataset.i, a = b.dataset.a;
    if (a === 'yes') rows[i].state = 'ok'; else if (a === 'edit') edit = edit === i ? -1 : i; else if (a === 'del') { rows[i] = NONE(); edit = -1; }
    H.save(); draw(); at(i, edit === i ? 'input' : '[data-a=edit]');
  };
  $('karRows').onchange = e => { if (e.target.tagName === 'SELECT' && e.target.value) setVideo(+e.target.closest('[data-i]').dataset.i, e.target.value); };
  $('karRows').onsubmit = e => { e.preventDefault(); setVideo(+e.target.closest('[data-i]').dataset.i, e.target.elements.link.value); };
  $('karListForm').onsubmit = e => { e.preventDefault(); readList(); };
  $('karAddForm').onsubmit = e => { e.preventDefault(); addLinks(); };
  $('karCopy').onclick = copy;
  const show = on => { K().open = on; H.save(); H.redraw(); scrollTo(0, 0); (on ? $('karCopy') : $('karLink')).focus({ preventScroll: true }); };
  $('karLink').onclick = () => show(true); $('karDone').onclick = $('karBack').onclick = () => show(false);

  window.KARAOKE_SETUP = { init(h) { H = h; K().rows.forEach(r => { if (r.state === 'blocked') { r.state = 'ok'; r.out = true; } }); }, texts, draw, video, outside, find, added, removed };   // 'blocked': saved before out existed
})();
