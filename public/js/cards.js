// Paper cards: paste a playlist, choose how many cards and print them (or save them as PDF) from the browser,
// plus a sheet for the host. No game is created: the host plays the music and ticks the songs by hand.
(function () {
  const { $, esc, store, toast } = FX; const short = MB.shortName;
  const FMT = 'us', A4 = 210 * 96 / 25.4, ROW = 5.6;   // px, mm
  let lang = store.get('meca-lang') || (navigator.language || 'en').slice(0, 2); if (!I18N.T[lang]) lang = 'en';
  const t = I18N.get(lang);
  document.documentElement.lang = lang;
  if (window.Events) Events.restore();

  // P: the playlist and the print choices, saved on this device. The seed is saved too, so a lost card can be printed again
  const newSeed = () => MB.roomCode() + Date.now();
  let P = { playlist: null, count: 10, name: '', per: 2, ink: false, seed: newSeed(), ...store.get('meca-paper') };
  const save = () => store.set('meca-paper', P);
  const cap = () => MB.maxPlayersFor(FMT, P.playlist.tracks.length);
  const name = () => P.name.trim().slice(0, 40);

  function use(pl) {
    if (!MB.maxPlayersFor(FMT, pl.tracks.length)) { toast(t.needMore(MB.minSongs(FMT, 1) - pl.tracks.length), 8000, 'triangle-exclamation-point'); return; }
    P.playlist = pl; P.seed = newSeed(); P.count = Math.min(P.count, cap()); save(); draw(); scrollTo(0, 0);
  }

  const head = right => `<div class="phead"><div class="pname"><div class="plogo">Meca <span class="grad">Bingo</span></div>${name() ? `<div class="pgame">${esc(name())}</div>` : ''}</div>${right}</div>`;
  const cardHtml = (cells, i, tracks) => `<section class="pcard${P.ink ? ' plain' : ''}"><div class="lanterns small" aria-hidden="true">${'<i></i>'.repeat(14)}</div>
    ${head(`<span class="evprint" aria-hidden="true"></span><span class="pno">${esc(t.card)} ${i + 1}</span>`)}
    <div class="board">${cells.map(s => `<div class="cell"><span class="tt">${esc(short(tracks[s].title))}</span>${tracks[s].artist ? `<span class="ar">${esc(short(tracks[s].artist))}</span>` : ''}</div>`).join('')}</div></section>`;

  function draw() {
    const pl = P.playlist; $('start').classList.toggle('hidden', !!pl); $('setup').classList.toggle('hidden', !pl);
    document.title = (name() || 'Meca Bingo') + ' · ' + t.paperTitle;   // also the name of the PDF
    if (!pl) { $('sheets').innerHTML = ''; return; }
    // dark skins print their squares as paper (see cards.html); skins.css marks the light ones
    document.documentElement.classList.toggle('darkskin', getComputedStyle(document.documentElement).colorScheme !== 'light');
    $('plTitle').textContent = pl.provider === 'pasted' ? t.myList : pl.title; $('plCount').textContent = pl.tracks.length + ' ' + t.songs;
    $('count').max = cap(); $('tMax').textContent = t.paperMax(cap()); $('ink').checked = P.ink;
    if (document.activeElement !== $('count')) $('count').value = P.count;
    [...$('per').children].forEach(b => press(b, +b.dataset.per === P.per));
    const cards = MB.makeCards(pl.tracks.length, P.count, FMT, P.seed).map((c, i) => cardHtml(c, i, pl.tracks)), out = [];
    // the last sheet of an odd number keeps its half empty, so every card has the same size
    for (let i = 0; i < cards.length; i += P.per) out.push(`<div class="sheet">${cards.slice(i, i + P.per).join('')}${P.per === 2 && i + 1 === cards.length ? '<div class="nocard"></div>' : ''}</div>`);
    $('sheets').innerHTML = out.join('');
    document.documentElement.style.setProperty('--z', 1);   // measured at full size, without the preview's zoom
    fit(); hostSheets(); zoom();
    $('sum').textContent = t.paperSum(P.count, $('sheets').children.length);
  }
  function press(b, on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }

  // the host's songs in alphabetical order, on as many sheets as they need
  function hostSheets() {
    const songs = [...P.playlist.tracks].sort((a, b) => a.title.localeCompare(b.title, lang)).map(s => `<div><i></i><span><b>${esc(short(s.title))}</b>${s.artist ? ' – ' + esc(short(s.artist)) : ''}</span></div>`);
    for (let first = true; songs.length; first = false) {
      const d = document.createElement('div'); d.className = 'sheet hostsheet plain';
      d.innerHTML = head('') + (first ? `<h2>${esc(t.paperHost)}</h2><ol>${t.paperSteps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '') + '<div class="songs"></div>';
      $('sheets').append(d);
      const box = d.querySelector('.songs'), room = d.clientHeight - parseFloat(getComputedStyle(d).paddingBottom) - box.offsetTop;
      const part = songs.splice(0, Math.max(1, Math.floor(room / (ROW * 96 / 25.4))) * 2);
      box.style.gridTemplateRows = `repeat(${Math.ceil(part.length / 2)},${ROW}mm)`; box.innerHTML = part.join('');
    }
  }

  // the biggest text that fits each square with whole words; then without the artist, then cut with "…".
  // One pass per size over all the squares, so 30 cards stay quick
  function fit() {
    const over = c => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1 || [...c.children].some(k => k.scrollWidth > k.clientWidth + 1);
    const shrink = (cells, from, to) => { for (let f = from; f >= to && cells.length; f--) { cells.forEach(c => { c.style.fontSize = f + 'px'; }); cells = cells.filter(over); } return cells; };
    let left = shrink([...document.querySelectorAll('.cell')], P.per === 1 ? 21 : 17, 11);
    left.forEach(c => c.classList.add('noar')); left = shrink(left, 14, 10);
    left.forEach(c => c.classList.add('clip'));
  }
  const zoom = () => document.documentElement.style.setProperty('--z', Math.min(1, (document.documentElement.clientWidth - 24) / A4));

  // ---- reading the playlist (Amazon Music: through the Meca Bingo Sync extension, as in host.js) ----
  let extOn = false; const waiting = {};
  addEventListener('message', e => {
    const m = e.data; if (e.source !== window || !m || !m.__mbExt) return;
    if (m.type === 'ready') { extOn = true; drawAmazonHint(); }
    if (waiting[m.id]) { waiting[m.id](m); delete waiting[m.id]; }
  });
  postMessage({ __mbPage: true, type: 'hello' }, '*');
  function drawAmazonHint() { $('amazonHint').classList.toggle('hidden', !(extOn && PLAYLISTS.isAmazon($('plUrl').value.trim()))); }
  let seq = 0;
  const ask = (type, data, ms = 120000) => new Promise(res => { const id = 'p' + (++seq); waiting[id] = res; setTimeout(res, ms, { error: 'timeout' }); postMessage({ __mbPage: true, type, id, lang, ...data }, '*'); });
  async function readAmazon(url) {
    if (!extOn) throw PLAYLISTS.fail(() => t.needExtension);
    const r = await PLAYLISTS.askAmazon(url, () => t, ask);
    if (!r.ok || !r.tracks || !r.tracks.length) throw PLAYLISTS.fail(() => ({ timeout: t.extNoAnswer, failed: t.extNoAnswer, noscript: t.playerNoAnswer, notab: t.tabClosed })[r.error] || t.errAmazonEmpty);
    return { title: r.title || 'Amazon Music', provider: 'amazon', tracks: r.tracks, url };
  }
  $('plForm').onsubmit = async e => {
    e.preventDefault(); const b = $('importBtn'); b.disabled = true; b.textContent = t.importing;
    try { const pl = await PLAYLISTS.load($('plUrl').value.trim(), () => t, readAmazon); use(pl); if (pl.provider === 'amazon' && P.playlist === pl) toast(pl.tracks.length + ' ' + t.songs + '. ' + t.amazonNote, 12000); } catch (x) { toast(x.text || x.message, 8000, 'triangle-exclamation-point'); }
    b.disabled = false; b.textContent = t.import;
  };
  $('plUrl').oninput = drawAmazonHint;
  $('useList').onclick = () => { const tr = MB.parsePasted($('paste').value); if (tr.length) use({ title: '', provider: 'pasted', tracks: tr }); };
  $('plChange').onclick = () => { P.playlist = null; save(); draw(); $('plUrl').focus(); };

  // ---- texts and choices ----
  for (const [id, s] of Object.entries({ tTitle: t.paperTitle, tDesc: t.paperDesc, amazonHint: t.amazonHint, importBtn: t.import, tOrPaste: t.orPaste, useList: t.useList, plChange: '↺ ' + t.change, tCount: t.paperCount, tName: t.gameNameLbl,
    tEvent: t.specialEvent, tPer: t.paperPer, tInk: t.paperInk, newBtn: t.paperNew, printBtn: t.paperPrint, tTip: t.paperTip })) $(id).textContent = s;
  $('homeLink').href = '/' + lang + '/'; $('plUrl').placeholder = t.pastePh; $('plUrl').setAttribute('aria-label', t.pasteTitle); $('name').placeholder = t.gameNamePh; $('name').value = P.name;
  function drawEvents() {
    const cur = Events.get() || '', ids = [...new Set([...Events.list, cur])].filter(Boolean);
    $('eventWrap').classList.toggle('hidden', !ids.length);
    $('events').innerHTML = ['', ...ids].map(id => `<button type="button" data-event-id="${esc(id)}">${esc(id ? Events.name(id, lang) : t.eventNone)}</button>`).join('');
    [...$('events').children].forEach(b => press(b, b.dataset.eventId === cur));
  }
  $('events').onclick = e => { const b = e.target.closest('button'); if (b) Events.set(b.dataset.eventId); };
  const setCount = v => { P.count = Math.max(1, Math.min(cap(), Math.floor(v) || 1)); save(); draw(); };
  $('count').oninput = e => { const v = +e.target.value; if (v >= 1 && v <= cap()) setCount(v); };
  $('count').onchange = e => { setCount(+e.target.value); e.target.value = P.count; };
  $('name').onchange = e => { P.name = e.target.value.trim(); save(); draw(); };
  $('per').onclick = e => { const b = e.target.closest('[data-per]'); if (b) { P.per = +b.dataset.per; save(); draw(); } };
  $('ink').onchange = e => { P.ink = e.target.checked; save(); draw(); };
  $('newBtn').onclick = () => { P.seed = newSeed(); save(); draw(); };
  $('printBtn').onclick = () => print();
  addEventListener('resize', zoom); addEventListener('skinchange', draw); addEventListener('eventchange', () => { drawEvents(); draw(); });
  drawEvents(); draw();
  // a skin's fonts can arrive after its cards are drawn and have other widths
  document.fonts.addEventListener('loadingdone', draw);
})();
