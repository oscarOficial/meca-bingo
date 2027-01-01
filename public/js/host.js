// Host screen: set up the game, then run it. All game state lives in this browser.
(function () {
  const { $, icon, toast, pick, esc, store } = FX; const short = MB.shortName;
  const toggleFullscreen = () => FX.toggleFullscreen(() => t.noFullscreen);
  const KEY = 'meca-host';
  const DEFAULT_CFG = { fmt: 'us', prizes: MB.defaultPrizes('us'), clip: 0, gap: 'next', maxPlayers: 30, moment: 6, gameName: '' };

  let lang = store.get('meca-lang') || (navigator.language || 'en').slice(0, 2); if (!I18N.T[lang]) lang = 'en';
  let t = I18N.get(lang);
  // S: the saved game (or the setup in progress)
  let S = store.get(KEY) || { phase: 'setup', cfg: { ...DEFAULT_CFG }, playlist: null, msgs: null };
  if (!S.msgs) S.msgs = { ...t.defaults };
  // settings saved by older versions (line/two/bingo switches, the removed 3×9 card) → a 5×5 config;
  // a game in progress on 3×9 cards or with a free centre (-2) can't go on, it goes back to setup
  if (S.phase !== 'setup' && (S.cfg && S.cfg.fmt !== 'us' || (S.cards || []).some(c => c.includes(-2)))) S = { phase: 'setup', cfg: S.cfg, playlist: S.playlist, msgs: S.msgs };
  S.cfg = { ...DEFAULT_CFG, ...MB.normalizeCfg(S.cfg || {}) };
  const save = () => store.set(KEY, S);
  const kar = () => S.kar || (S.kar = { open: false, list: null, rows: [] });   // karaoke videos of this playlist (js/karaoke-setup.js)

  // Change playlist only shows the import screen: the old playlist and its karaoke stay saved until a new one is really in
  let changing = false;
  const chosen = () => changing ? null : S.playlist;
  const setPlaylist = pl => { S.playlist = pl; S.kar = null; changing = false; };

  // ---------------- Meca Bingo Sync (browser extension, optional) ----------------
  const EXT = { on: false, version: null, open: false, playing: false, player: null, signedOut: null, lost: false, needPlay: false };   // player: null until the first getState; signedOut: id of a signed-out player; lost: it stopped answering; needPlay: we opened a player tab that has not played yet
  // "Install" goes straight to this browser's store (store installs update themselves); others get the install page
  const extStore = extStoreFor(navigator.userAgent), extStoreUrl = extStore || 'extension.html';   // js/stores.js
  const firefoxDesktop = extStore === EXT_STORES.firefox;   // site access is opt-in there: installed but not allowed looks like not installed
  let extSeq = 0; const extWait = {};
  function extCall(type, data = {}, ms = 120000) {
    return new Promise(res => {
      const id = 'x' + (++extSeq); extWait[id] = res;
      window.postMessage({ __mbPage: true, type, id, lang, ...data }, '*');   // lang: the extension shows its texts in the player tab in the game's language
      setTimeout(() => { if (extWait[id]) { delete extWait[id]; res({ ok: false, error: 'timeout' }); } }, ms);
    });
  }
  // play/pause: the button flips at once, then follows the real player (asked every 2 s and after each control).
  // While a control is in flight, state messages are ignored so they don't flip the button back.
  let ctlSeq = 0, ctlBusy = 0;
  const signInToast = (id = EXT.signedOut) => toast(t.signInPlayer(t.providers[id] || id), 8000, 'triangle-exclamation-point');
  function applyState(m) {
    if (ctlBusy || m.ok === false) return; EXT.playing = !!m.playing; if (EXT.playing) EXT.needPlay = false; if (m.player !== undefined) EXT.player = m.player;
    if (m.signedOut !== undefined) { const was = EXT.signedOut; EXT.signedOut = m.signedOut || null; if (!was && EXT.signedOut && S.phase === 'game') signInToast(); }   // pushed states carry no signedOut
    drawExt();
  }
  // getState always answers (no ok), so ok === false means the extension itself stopped answering
  function syncExt() { if (!(S.phase === 'game' && EXT.on)) return; const at = ctlSeq; extCall('getState', {}, 5000).then(r => { const lost = r.ok === false; if (lost !== EXT.lost) { EXT.lost = lost; drawBanner(); } if (r.track) heard(r.track.title, r.track.artist); if (at === ctlSeq) applyState(r); }); }
  setInterval(syncExt, 2000);
  function extControl(action, ms) {
    ctlSeq++; ctlBusy++;
    return extCall('control', { action }, ms).then(r => { setTimeout(() => { ctlBusy--; syncExt(); }, 400); return r; });   // a moment for the player to act
  }
  // what to tell the host about a failed extension reply; ctx: 'import', 'start', 'open' or 'control'.
  // 'failed' is the bridge losing the extension (also what older extensions send for a mute player tab)
  function extError(r, ctx) {
    const e = r.error;
    if (e === 'timeout' || e === 'failed') return () => t.extNoAnswer;
    if (e === 'noscript') return () => t.playerNoAnswer;
    if (e === 'notab') return ctx === 'control' ? () => t.noPlayer : () => t.tabClosed;
    if (ctx === 'import') return () => t.errAmazonEmpty;
    if (ctx === 'start') return e === 'nobutton' ? () => t.startNoPlaylist : () => t.startFailed;
    return () => t.controlFailed;
  }
  const extToast = (r, ctx) => toast(extError(r, ctx), 8000, 'triangle-exclamation-point');
  const playerName = () => t.providers[S.playlist && S.playlist.provider] || '';
  // the extension only runs on music.youtube.com, so YouTube links open there; it only opens https player addresses
  function openUrl(pl) {
    if (pl.provider !== 'youtube') return pl.url.replace(/^http:/i, 'https:');
    try { const l = new URL(pl.url).searchParams.get('list'); if (l) return 'https://music.youtube.com/playlist?list=' + encodeURIComponent(l); } catch (e) {}
    return pl.url;
  }
  const normT = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s(feat|ft)\..*$/i, ' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // find the playlist song the player is playing (titles are written slightly differently by each provider)
  function findTrack(title, artist) {
    if (!S.playlist) return -1;
    const nt = normT(title), na = normT(artist), T = S.playlist.tracks;
    let best = -1, score = 0;
    T.forEach((tr, i) => {
      const a = normT(tr.title); let sc = 0;
      if (a === nt) sc = 3; else if (a && nt && (a.startsWith(nt + ' ') || nt.startsWith(a + ' '))) sc = 2;
      if (sc && na && normT(tr.artist) && (na.includes(normT(tr.artist).split(' ')[0]) || normT(tr.artist).includes(na.split(' ')[0]))) sc += 1;
      if (sc > score) { score = sc; best = i; }
    });
    return best;
  }
  // the song the player is playing: pushed once, and also in every getState reply (in case the push was missed).
  // Each song is handled once, so polling doesn't repeat the toast or re-mark a song undone while it keeps playing.
  // The lyrics follow it as the player names it (dur: its length, from newer extensions), even off the cards.
  let lastHeard = null;
  function heard(title, artist, dur) {
    if (S.phase !== 'game') return; LYRICS.song(title, artist, dur, true);
    const i = findTrack(title, artist); KARAOKE.song(i);
    const key = title + '|' + artist; if (key === lastHeard) return; lastHeard = key;
    if (i >= 0 && !S.played.includes(i)) { markSong(i, true); const n = S.played.length; toast(t.autoMarked(n), undefined, 'headphones'); }
    else if (i < 0) toast(t.notOnCards, 4000, 'headphones');
  }
  window.addEventListener('message', e => {
    const m = e.data; if (e.source !== window || !m || !m.__mbExt) return;
    if (m.id && extWait[m.id]) { const f = extWait[m.id]; delete extWait[m.id]; f(m); }
    if (m.type === 'ready') { EXT.on = true; EXT.version = m.version; EXT.open = !!m.open; drawExt(); drawAmazonHint(); if (S.phase !== 'game') drawMode(); else drawGame(); syncExt(); }
    else if (m.type === 'state' && !m.id) applyState(m);   // pushed by the player; replies to getState go through syncExt
    else if (m.type === 'track') { heard(m.title, m.artist, m.dur); LYRICS.pos(m); }
    else if (m.type === 'pos') LYRICS.pos(m);
  });
  window.postMessage({ __mbPage: true, type: 'hello' }, '*');

  // ---------------- photos (kept in this browser only) ----------------
  let photos = [];
  const db = new Promise(res => { const r = indexedDB.open('meca-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p', { autoIncrement: true }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); });
  async function loadPhotos() {
    const d = await db; if (!d) return;
    photos = await new Promise(res => { const out = []; const c = d.transaction('p').objectStore('p').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push(cur.value); cur.continue(); } else res(out); }; c.onerror = () => res(out); });
    drawThumbs(); drawReel();
  }
  async function addPhoto(dataUrl) { const d = await db; if (!d) return; await new Promise(r => { const tx = d.transaction('p', 'readwrite'); tx.objectStore('p').add(dataUrl); tx.oncomplete = r; }); photos.push(dataUrl); }
  async function clearPhotos() { const d = await db; if (d) await new Promise(r => { const tx = d.transaction('p', 'readwrite'); tx.objectStore('p').clear(); tx.oncomplete = r; }); photos = []; drawThumbs(); drawReel(); }
  function shrink(file) {
    return new Promise(res => {
      const img = new Image(); img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', .8)); URL.revokeObjectURL(img.src);
      }; img.onerror = () => res(null); img.src = URL.createObjectURL(file);
    });
  }
  const DEFAULT_PHOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff3d9a"/><stop offset="1" stop-color="#2de2e6"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><text x="100" y="125" font-size="90" text-anchor="middle">🎵</text></svg>');
  let lastPh = -1;
  function rndPhoto() { if (!photos.length) return DEFAULT_PHOTO; let i; do { i = Math.floor(Math.random() * photos.length); } while (i === lastPh && photos.length > 1); lastPh = i; return photos[i]; }
  function drawThumbs() { $('thumbs').innerHTML = photos.map(p => `<img src="${p}" alt="">`).join(''); }
  function drawReel() { const all = photos.length ? [...photos].sort(() => Math.random() - .5) : [DEFAULT_PHOTO]; const list = []; while (list.length < 12) list.push(...all); $('reel').innerHTML = [...list, ...list].map(p => `<div class="pol"><img src="${p}" alt=""></div>`).join(''); }

  // ---------------- texts ----------------
  function texts() {
    t = I18N.get(lang); document.documentElement.lang = lang; $('homeLink').href = '/' + lang + '/';
    const set = (id, s) => { const e = $(id); if (e) e.textContent = s; };
    const seti = (id, ic, s) => { const e = $(id); if (e) e.innerHTML = icon(ic) + ' ' + esc(s); };
    dropdown('lang', t.language, I18N.langs.map(l => [l, I18N.T[l].langName]), lang, setLang);
    set('tPasteTitle', t.pasteTitle); set('tPasteSub', t.pasteSub); $('plUrl').placeholder = t.pastePh; set('importBtn', t.import); set('plKeep', '← ' + t.back); set('bkTitle', t.bkTitle); set('bkText', t.bkText); set('bkSave', t.bkSave); set('bkLoad', t.bkLoad); set('bkLoadFirst', t.bkLoad); set('tWorksWith', t.worksWith);
    drawAmazonHint(); set('tHowImport', t.howImport); $('importInfo').innerHTML = t.importInfo.map(x => `<li>${esc(x)}</li>`).join(''); seti('extLink', 'puzzle', t.getExt);
    set('tOrPaste', t.orPaste); set('useList', t.useList); seti('plChange', 'refresh', t.change); set('tSongList', t.songList || t.songs); set('tAddSong', '+ ' + t.addSong); set('tAddHint', t.addHint); set('addBtn', t.karAddBtn);
    [['addTitle', t.addTitle], ['addArtist', t.addArtist], ['addLink', t.addLink]].forEach(([id, s]) => { $(id).placeholder = s; $(id).setAttribute('aria-label', s); });
    set('tGameName', t.gameNameLbl); set('tGameNameHint', t.gameNameHint); $('gameName').placeholder = t.gameNamePh;
    set('tModeTitle', t.modeTitle); seti('tModeAuto', 'headphones', t.modeAuto); seti('tModeManual', 'hand', t.modeManual); set('tModeAutoDesc', t.modeAutoDesc); set('tModeManualDesc', t.modeManualDesc);
    const facts = (id, l, ics) => $(id).innerHTML = l.map((x, i) => `<li>${icon(ics[i])} ${esc(x)}</li>`).join('');
    facts('modeAutoFacts', t.modeAutoFacts, ['headphones', 'sparkles', 'user-check', 'laptop']); facts('modeManualFacts', t.modeManualFacts, ['headphones', 'hand', 'user-check', 'smartphone']);
    set('tExtMissing', t.extMissing); set('getExtBtn', t.getExtBtn + ' →'); $('getExtBtn').href = extStoreUrl; set('tExtFirefox', t.extFirefoxAllow); $('tExtFirefox').classList.toggle('hidden', !firefoxDesktop); set('tSteps', t.stepsTitle); set('helpTitle', t.howToPlay); set('helpOk', t.gotIt); $('helpBtn').title = t.howToPlay; $('helpBtn').setAttribute('aria-label', t.howToPlay);
    set('tPrizesTitle', t.prizesTitle); set('tPrizesHint', t.prizesHint); seti('tMore', 'settings', t.moreOptions);
    set('tabGal', t.patGallery); seti('tabDraw', 'pencil', t.patDraw); set('dClear', t.clear); set('dInvert', t.invert); set('dAll', t.all); seti('shRemove', 'trash', t.remove); set('shDone', t.done); set('shTitle', t.prizeNameLbl);
    set('tClip', t.clip); set('tGap', t.gapLbl); set('tMax', t.maxPlayers); set('tMoment', t.momentLbl); seti('tPhotos', 'camera', t.photosMsgs); set('tPhotosWhy', t.photosWhy); set('tPhotosHint', t.photosHint); set('tAddPhotos', t.addPhotos); set('clearPhotos', t.removeAll);
    set('tMsgWait', t.msgWait); set('tMsgWin', t.msgWin); set('tMsgLose', t.msgLose); set('tOnePerLine', t.onePerLine); set('create', t.create); set('phoneSave', t.bkSave);
    set('paperLink', t.paperLink); KARAOKE_SETUP.texts(); KARAOKE.texts();
    set('stepBack', '← ' + t.back); set('stepNext', t.next + ' →');
    document.querySelectorAll('#stepper [data-go]').forEach(b => { const s = t.stepNames[b.dataset.go - 1]; b.querySelector('.sl').textContent = s; b.setAttribute('aria-label', s); });
    set('tScan', t.scanToJoin); set('tTvTip', t.tvTip); set('tGoTo', t.orGoTo); set('tPlayers', t.players); seti('undo', 'undo', t.undo); seti('lyricsBtn', 'quotes', t.lyrics); $('lyricsBtn').title = t.lyricsHint;
    $('roomLoadingLines').innerHTML = t.roomLoading.map(s => `<span>${esc(s)}</span>`).join(''); set('roomLoadingLabel', t.roomLoading[0]);
    set('tLogHidden', t.logHidden); set('tLogHint', t.logHint); set('unlock', t.showLog); seti('relock', 'lock', t.hide); $('q').placeholder = t.find;
    set('tWinners', t.winners); set('tClaims', t.claims); set('endBtn', t.endGame); set('netHelpOk', t.gotIt); $('fs').title = t.fullscreen; $('fs').setAttribute('aria-label', t.fullscreen);
    document.querySelectorAll('#timer .toff').forEach(b => { b.title = t.timerOff; b.setAttribute('aria-label', b.title); });
    document.querySelectorAll('[data-ctl=prev],[data-ctl=next]').forEach(b => { b.title = b.dataset.ctl === 'prev' ? t.ctlPrev : t.ctlNext; b.setAttribute('aria-label', b.title); });
    seti('tThanks', 'party-popper', t.thanksTitle); set('rateExt', t.rateExt); set('shareApp', t.shareApp);
    set('tSpecialEvent', t.specialEvent); set('tSpecialEventLead', t.specialEventLead); drawEvents();
  }
  // a dropdown (details.dd; js/skin.js closes it and keeps it on screen): the summary shows the current option, the list a button per option.
  // opts: [value, text, html before the text]; pick(value as a string) runs when one is chosen
  function dropdown(id, name, opts, cur, pick) {
    const d = $(id), [sum, pop] = d.children, show = ([, s, pre = '']) => `${pre}<span>${esc(s)}</span>`;
    const now = opts.find(o => String(o[0]) === String(cur)) || opts[0];
    sum.innerHTML = show(now); sum.title = name; sum.setAttribute('aria-label', name + ': ' + now[1]);
    pop.setAttribute('role', 'group'); pop.setAttribute('aria-label', name);
    pop.innerHTML = opts.map(o => `<button type="button" data-v="${esc(o[0])}" aria-pressed="${o === now}">${show(o)}</button>`).join('');
    pop.onclick = e => { const b = e.target.closest('button[data-v]'); if (b) { d.open = false; pick(b.dataset.v); } };
  }
  // special event picker under the mood cards: "None", the shown events and the current one if it is hidden (test)
  function drawEvents() {
    if (!window.Events) return;
    const cur = Events.get() || '', ids = [...Events.list]; if (cur && !ids.includes(cur)) ids.push(cur);
    $('eventWrap').classList.toggle('hidden', !ids.length);
    // every option starts with the same icon slot ("None" leaves it empty) so the names line up
    dropdown('eventMenu', t.specialEvent, ['', ...ids].map(id => [id, id ? Events.name(id, lang) : t.eventNone, `<span class="evico">${id ? `<img src="${esc(Events.icon(id))}" alt="">` : ''}</span>`]), cur, v => Events.set(v));
  }
  // "More options": song length, what to do when it ends (only with a length) and the photo moment
  function drawMore() {
    const c = S.cfg, pick = (k, num) => v => { c[k] = num ? +v : v; save(); drawMore(); };
    dropdown('clip', t.clip, [0, 30, 45, 60, 90].map(s => [s, s ? t.secs(s) : t.full]), c.clip, pick('clip', true));
    dropdown('gap', t.gapLbl, ['next', 'pause'].map(v => [v, v === 'pause' ? t.gapPause : t.gapNext]), c.gap, pick('gap'));
    dropdown('momentSecs', t.momentLbl, [0, 4, 6, 8, 10].map(v => [v, v ? t.momentSecs(v) : t.momentOff]), c.moment ?? 6, pick('moment', true));
    $('gap').firstElementChild.setAttribute('aria-disabled', String(!+c.clip)); if (!+c.clip) $('gap').open = false;
  }

  // ---------------- setup ----------------
  const prizeTitle = (k, cfg = S.cfg) => I18N.prizeTitle(t, cfg.fmt, cfg.prizes[k]);
  function drawSetup() {
    const c = S.cfg, pl = chosen(), k = !!pl && kar().open; $('plKeep').classList.toggle('hidden', !(changing && S.playlist));
    $('step1').classList.toggle('hidden', !!pl); $('step2').classList.toggle('hidden', !pl || k);
    $('karSetup').classList.toggle('hidden', !k); $('stepNav').classList.toggle('hidden', k); if (pl) KARAOKE_SETUP.draw();
    drawMore(); $('maxPlayers').value = c.maxPlayers; $('gameName').value = c.gameName || '';
    $('msgWait').value = S.msgs.wait.join('\n'); $('msgWin').value = S.msgs.win.join('\n'); $('msgLose').value = S.msgs.lose.join('\n');
    let ok = false;
    if (pl) {
      $('plTitle').textContent = pl.provider === 'pasted' ? t.myList : pl.title; $('plCount').textContent = pl.tracks.length + ' ' + t.songs;
      $('plOpen').classList.toggle('hidden', !pl.url); if (pl.url) { $('plOpen').href = openUrl(pl); $('plOpen').textContent = t.openPlaylist(t.providers[pl.provider] || ''); }
      // songs and players go together: more players need more songs
      const n = pl.tracks.length, players = +c.maxPlayers || 30, cap = MB.maxPlayersFor(c.fmt, n);
      const need = MB.minSongs(c.fmt, players) - n; ok = need <= 0;
      let msg;
      if (ok) msg = `<span class="ok">✓ ${esc(t.enoughFor(n, players))}</span>` + (cap > players ? ` <span class="mut">${esc(t.upTo(cap))}</span>` : '');
      else if (cap > 0) msg = `<span class="bad">✗ ${esc(t.needFor(players, MB.minSongs(c.fmt, players), need))}</span><br><span class="warn">${esc(t.orLower(cap))}</span> <button class="btn" id="useCap" style="padding:6px 12px;margin-top:6px">${esc(t.setPlayers(cap))}</button>`;
      else msg = `<span class="bad">✗ ${esc(t.needMore(MB.minSongs(c.fmt, 1) - n))}</span>`;
      $('plCheck').innerHTML = msg + (pl.note === 'spotify100' ? `<br>${esc(t.spotifyNote)}` : pl.provider === 'amazon' ? `<br>${esc(t.amazonNote)}` : '');
      const u = $('useCap'); if (u) u.onclick = () => { S.cfg.maxPlayers = cap; save(); drawSetup(); };
      $('plTracks').innerHTML = pl.tracks.map((s, i) => `<div${s.added ? ' class="added"' : ''}><span>${i + 1}. ${esc(s.title)}${s.artist ? ' — ' + esc(s.artist) : ''}</span>${s.added ? `<button type="button" class="btn" data-del="${i}" title="${esc(t.addRemove)}" aria-label="${esc(t.addRemove + ': ' + s.title)}">${icon('trash')}</button>` : ''}</div>`).join('');
    }
    drawPrizes();
    $('create').disabled = !(ok && c.prizes.length);
    songsOk = ok; drawSteps(); drawMode();
  }
  // the setup in steps: 1 music, players and how to play, 2 photos and messages, 3 prizes, 4 extras and start. Next needs the step's check,
  // and moving never lands past a step whose check fails (e.g. a saved step after the playlist changed)
  const STEPS = 4;
  let songsOk = false;
  // automatic mode needs the extension, so a computer: there a phone only prepares the game and saves it to a file. Manual mode runs on a phone too
  const onPhone = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 600;
  const stepOk = k => k === 1 ? !!chosen() && songsOk : k === 3 ? S.cfg.prizes.length > 0 : true;
  const lastStep = () => { let k = 1; while (k < STEPS && stepOk(k)) k++; return k; };
  function goStep(k) { S.setupStep = Math.max(1, Math.min(+k || 1, lastStep())); save(); drawSteps(); scrollTo(0, 0); }
  function drawSteps() {
    if (!chosen()) S.setupStep = 1;
    const cur = S.setupStep || 1;
    document.querySelectorAll('#step2 [data-step]').forEach(e => e.classList.toggle('hidden', +e.dataset.step !== cur));
    $('stepNav').setAttribute('aria-label', t.stepOf(cur, STEPS));
    document.querySelectorAll('#stepper [data-go]').forEach(b => {
      const k = +b.dataset.go; b.disabled = k > cur; b.classList.toggle('done', k < cur);
      if (k === cur) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    $('stepBack').classList.toggle('hidden', cur === 1); $('stepNext').classList.toggle('hidden', cur === STEPS);
    const saveOnly = onPhone && mode() === 'auto';
    $('create').classList.toggle('hidden', saveOnly || cur !== STEPS); $('phoneSave').classList.toggle('hidden', !saveOnly || cur !== STEPS);
    $('phoneCard').classList.toggle('hidden', !onPhone); $('tPhoneTitle').innerHTML = icon(saveOnly ? 'laptop' : 'smartphone') + ' ' + esc(saveOnly ? t.phoneAutoTitle : t.phoneTitle); $('tPhoneText').textContent = saveOnly ? t.phoneAutoText(t.bkLoad, t.modeManual) : t.phoneText;
    $('stepNext').disabled = !stepOk(cur);
  }
  // automatic (extension marks the songs, host can play) or manual (host marks; can play if they know every song)
  const mode = () => S.cfg.mode || (EXT.on ? 'auto' : 'manual');
  function drawMode() {
    if (!$('modePick')) return;
    const m = mode();
    [...$('modePick').children].forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
    const st = $('extState'); if (EXT.on) st.textContent = '✓ ' + t.extReady; else st.innerHTML = icon('puzzle') + ' ' + esc(t.getExtBtn); st.className = 'pill ' + (EXT.on ? 'ok' : 'warn');
    $('extWarn').classList.toggle('hidden', !(m === 'auto' && !EXT.on));
    $('stepsList').innerHTML = (m === 'auto' ? t.stepsAuto : t.stepsManual).map(x => `<li>${esc(x)}</li>`).join('');
  }
  function showHelp() {
    $('helpRules').innerHTML = t.rules.map(x => `<li>${esc(x)}</li>`).join('');
    const names = (S.cfg.prizes || []).map((_, k) => prizeTitle(k));
    $('helpPrizes').textContent = names.length ? t.rulesPrizes + ' ' + names.join(' → ') : '';
    $('help').classList.add('on');
  }
  // ---- prizes: cards with the shape, how soon it is usually won and warnings ----
  let est = null, estKey = '', estT = null;
  function drawPrizes() {
    const c = S.cfg, list = $('prizeList');
    const key = JSON.stringify([c.fmt, c.maxPlayers, S.playlist && S.playlist.tracks.length, c.prizes.map(p => p.pat)]);
    if (key !== estKey) { estKey = key; est = null; clearTimeout(estT); estT = setTimeout(runEstimate, 250); }
    const n = c.prizes.length;
    list.innerHTML = c.prizes.map((p, k) => {
      const e = est && est[k], warns = [];
      if (e) {
        if (k > 0 && est[k - 1] && e.median != null && est[k - 1].median != null && e.median < est[k - 1].median) warns.push(t.warnOrder);
        if (e.never > 0.25) warns.push(t.warnNever); else if (e.ties > 0.35) warns.push(t.warnTies);
      }
      return `<div class="pz" role="button" tabindex="0" data-k="${k}" aria-label="${esc(t.prizeN(k + 1) + ': ' + prizeTitle(k))}">
        <span class="num">${k + 1}</span>
        <span class="mv">${k > 0 ? `<button type="button" data-up="${k}" title="${esc(t.moveUp)}" aria-label="${esc(t.moveUp)}">↑</button>` : ''}${k < n - 1 ? `<button type="button" data-down="${k}" title="${esc(t.moveDown)}" aria-label="${esc(t.moveDown)}">↓</button>` : ''}</span>
        ${PATUI.html(c.fmt, p.pat, { label: prizeTitle(k) })}
        <b>${esc(prizeTitle(k))}</b>
        <span class="est">${e && e.median ? esc(t.aroundSong(e.median)) : est ? '' : esc(t.checking)}</span>
        ${warns.map(w => `<span class="w">${icon('triangle-exclamation-point')} ${esc(w)}</span>`).join('')}
      </div>`;
    }).join('') + (n < MB.MAX_PRIZES ? `<button type="button" class="pz add" id="addPrize">${esc(t.addPrize)}</button>` : '');
  }
  function runEstimate() {
    const c = S.cfg; if (!S.playlist || !c.prizes.length) return;
    const n = S.playlist.tracks.length, F = MB.FORMATS[c.fmt];
    if (n < F.songs + 2) return;
    const k = estKey;
    const r = MB.simulate(c.fmt, n, Math.max(2, Math.min(+c.maxPlayers || 30, 30)), c.prizes, { runs: 150 });
    if (k === estKey) { est = r; drawPrizes(); }
  }

  // ---- the prize editor (bottom sheet) ----
  let edK = -1, ed = null, tab = 'gal';
  function openSheet(k) {
    const c = S.cfg;
    const unused = MB.PRESETS[c.fmt].find(p => p.id !== 'full' && !c.prizes.some(x => x.preset === p.id)) || MB.PRESETS[c.fmt][0];
    edK = k; ed = k < c.prizes.length ? JSON.parse(JSON.stringify(c.prizes[k])) : { preset: unused.id, pat: unused.pat };
    tab = ed.preset === 'custom' ? 'draw' : 'gal';
    $('shRemove').classList.toggle('hidden', !(k < c.prizes.length && c.prizes.length > 1));
    $('sheet').classList.add('on'); $('sheet').setAttribute('aria-hidden', 'false');
    drawSheet(); setTimeout(() => $('shName').focus({ preventScroll: true }), 50);
  }
  function closeSheet() { $('sheet').classList.remove('on'); $('sheet').setAttribute('aria-hidden', 'true'); edK = -1; ed = null; }
  const edName = () => ed.name || I18N.prizeTitle(t, S.cfg.fmt, ed);
  function drawSheet() {
    const fmt = S.cfg.fmt;
    $('shPic').innerHTML = PATUI.html(fmt, ed.pat);
    $('shClose').setAttribute('aria-label', t.cancel); $('shClose').title = t.cancel;
    $('shName').value = edName();
    $('tabGal').setAttribute('aria-selected', tab === 'gal'); $('tabDraw').setAttribute('aria-selected', tab === 'draw');
    $('gal').classList.toggle('hidden', tab !== 'gal'); $('draw').classList.toggle('hidden', tab !== 'draw');
    $('gal').innerHTML = MB.PRESETS[fmt].map(p => `<button type="button" data-preset="${p.id}" aria-pressed="${ed.preset === p.id}">${ed.preset === p.id ? '<span class="tick">✓</span>' : ''}${PATUI.html(fmt, p.pat)}<b>${esc(t.presets[fmt][p.id])}</b><small>${esc((fmt === 'us' && p.id === 'line' ? t.presetHints.lineAny : t.presetHints[p.id]) || '')}</small></button>`).join('');
    const sel = $('gal').querySelector('[aria-pressed=true]'); if (sel && tab === 'gal') setTimeout(() => sel.scrollIntoView({ block: 'nearest' }), 30);
    // drawing grid: the current shape (first position of a preset, so it can be edited)
    const on = new Set(ed.preset === 'custom' ? ed.pat.masks[0] : PATUI.frames(fmt, ed.pat)[0]);
    const G = MB.GRID[fmt];
    $('drawHint').textContent = t.drawHint;
    $('drawGrid').innerHTML = Array.from({ length: G.rows * G.cols }, (_, i) => `<button type="button" data-cell="${i}" aria-pressed="${on.has(i)}" aria-label="${Math.floor(i / G.cols) + 1}·${i % G.cols + 1}"></button>`).join('');
  }
  // drawing: cells pressed in the grid become the shape
  function setDrawn(cells) {
    const list = [...cells].sort((a, b) => a - b);
    ed.preset = 'custom'; ed.pat = { kind: 'masks', masks: [list] };
    if (!ed.nameEdited) delete ed.name;
    $('shPic').innerHTML = PATUI.html(S.cfg.fmt, ed.pat);
    if (!ed.nameEdited) $('shName').value = edName();
    [...$('gal').children].forEach(b => b.setAttribute('aria-pressed', 'false'));
  }
  const drawnCells = () => new Set([...$('drawGrid').querySelectorAll('[aria-pressed=true]')].map(b => +b.dataset.cell));
  let painting = null;
  $('drawGrid').addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-cell]'); if (!b) return; e.preventDefault();
    painting = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', painting); setDrawn(drawnCells());
  });
  $('drawGrid').addEventListener('pointermove', e => {
    if (painting === null) return;
    const el = document.elementFromPoint(e.clientX, e.clientY), b = el && el.closest && el.closest('#drawGrid [data-cell]');
    if (b && b.getAttribute('aria-pressed') !== String(painting)) { b.setAttribute('aria-pressed', painting); setDrawn(drawnCells()); }
  });
  addEventListener('pointerup', () => { painting = null; });
  $('dClear').onclick = () => { $('drawGrid').querySelectorAll('[data-cell]').forEach(b => b.setAttribute('aria-pressed', 'false')); setDrawn(new Set()); };
  $('dAll').onclick = () => { $('drawGrid').querySelectorAll('[data-cell]').forEach(b => b.setAttribute('aria-pressed', 'true')); setDrawn(drawnCells()); };
  $('dInvert').onclick = () => { $('drawGrid').querySelectorAll('[data-cell]').forEach(b => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true')); setDrawn(drawnCells()); };
  $('gal').onclick = e => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    ed.preset = b.dataset.preset; ed.pat = MB.presetById(S.cfg.fmt, ed.preset).pat; if (!ed.nameEdited) delete ed.name;
    drawSheet();
  };
  $('tabGal').onclick = () => { tab = 'gal'; drawSheet(); };
  $('tabDraw').onclick = () => {
    tab = 'draw';
    // drawing always gives one exact shape: start from what the picture shows now
    if (ed.preset !== 'custom') { ed.preset = 'custom'; ed.pat = { kind: 'masks', masks: [PATUI.frames(S.cfg.fmt, ed.pat)[0]] }; if (!ed.nameEdited) delete ed.name; }
    drawSheet();
  };
  $('shName').oninput = e => { const v = e.target.value.trim(); if (v && v !== I18N.prizeTitle(t, S.cfg.fmt, { preset: ed.preset })) { ed.name = v; ed.nameEdited = true; } else { delete ed.name; ed.nameEdited = false; } };
  $('shDone').onclick = () => {
    if (ed.pat.kind === 'masks' && !ed.pat.masks.some(m => m.length)) { toast(t.drawHint, 3000, 'pencil'); return; }
    const p = { preset: ed.preset, pat: ed.pat }; if (ed.name) p.name = ed.name;
    if (edK < S.cfg.prizes.length) S.cfg.prizes[edK] = p; else S.cfg.prizes.push(p);
    save(); closeSheet(); drawSetup();
  };
  $('shRemove').onclick = () => { S.cfg.prizes.splice(edK, 1); save(); closeSheet(); drawSetup(); };
  $('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };
  $('shClose').onclick = closeSheet;
  addEventListener('keydown', e => { if (e.key === 'Escape' && $('sheet').classList.contains('on')) closeSheet(); });
  $('prizeList').onclick = e => {
    const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]'), P = S.cfg.prizes;
    if (up) { const k = +up.dataset.up; [P[k - 1], P[k]] = [P[k], P[k - 1]]; save(); drawSetup(); return; }
    if (down) { const k = +down.dataset.down; [P[k + 1], P[k]] = [P[k], P[k + 1]]; save(); drawSetup(); return; }
    if (e.target.closest('#addPrize')) { openSheet(P.length); return; }
    const card = e.target.closest('.pz[data-k]'); if (card) openSheet(+card.dataset.k);
  };
  $('prizeList').onkeydown = e => { const card = e.target.closest('.pz[data-k]'); if (card && (e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); openSheet(+card.dataset.k); } };
  function readMsgs() {
    const rd = id => $(id).value.split('\n').map(s => s.trim()).filter(Boolean);
    S.msgs = { wait: rd('msgWait'), win: rd('msgWin'), lose: rd('msgLose') };
    ['wait', 'win', 'lose'].forEach(k => { if (!S.msgs[k].length) S.msgs[k] = [...t.defaults[k]]; });
  }
  async function readAmazon(url) {
    if (!EXT.on) throw PLAYLISTS.fail(() => t.needExtension);
    const r = await PLAYLISTS.askAmazon(url, () => t, extCall);
    if (!r.ok || !r.tracks || !r.tracks.length) throw PLAYLISTS.fail(extError(r, 'import'), 'amazon', r.error || 'empty');
    return { title: r.title || 'Amazon Music', provider: 'amazon', tracks: r.tracks, url };
  }
  const drawAmazonHint = () => { $('amazonHint').textContent = t.amazonHint; $('amazonHint').classList.toggle('hidden', !(EXT.on && PLAYLISTS.isAmazon($('plUrl').value.trim()))); };
  async function importPlaylist() {
    const url = $('plUrl').value.trim(); if (!url) return;
    $('importBtn').disabled = true; $('importBtn').textContent = t.importing;
    try {
      const pl = await PLAYLISTS.load(url, () => t, readAmazon);
      setPlaylist(pl); scrollTo(0, 0);
      STATS.track('import', { provider: pl.provider, ok: true, songs: pl.tracks.length });
      save(); drawSetup();
    } catch (e) {
      if (e.provider) STATS.track('import', { provider: e.provider, ok: false, error: e.code });
      toast(e.text || e.message, 8000, 'triangle-exclamation-point');
    } finally { $('importBtn').disabled = false; $('importBtn').textContent = t.import; }
  }

  // ---------------- game ----------------
  let net = null, peers = {}; // connection id -> device id
  function createGame() {
    readMsgs(); $('thanks').classList.add('hidden');
    const c = S.cfg, code = MB.roomCode();
    const max = Math.max(1, Math.min(MB.MAX_PLAYERS, +c.maxPlayers || 30));
    S = { ...S, phase: 'game', mode: mode(), code, seed: code + Date.now(), started: Date.now(),
      cards: MB.makeCards(S.playlist.tracks.length, max, c.fmt, code + Date.now()),
      players: {}, played: [], awarded: {}, claims: [], remote: null };
    save(); startGame();
    STATS.track('game_created', { provider: (S.playlist && S.playlist.provider) || 'unknown', songs: S.playlist.tracks.length, fmt: c.fmt,
      prizes: c.prizes.map(p => p.preset || 'custom').join('+'), nPrizes: c.prizes.length, clip: +c.clip || 0, maxPlayers: max,
      photos: photos.length, mode: S.mode, ext: EXT.on, extVersion: EXT.version || '' });
  }
  const enabledPrizes = () => S.cfg.prizes.map((_, k) => k);
  // a prize stays open for ties until the next song plays after the first winner
  function currentPrize() {
    for (const p of enabledPrizes()) { const a = S.awarded[p]; if (!a || a.atSong === S.played.length) return p; }
    return null;
  }
  const prizeLabel = k => prizeTitle(k);
  function cardForPlayer(dev) {
    const p = S.players[dev]; const cells = S.cards[p.card];
    return { no: p.card + 1, fmt: S.cfg.fmt, cells: cells.map(s => [S.playlist.tracks[s].title, S.playlist.tracks[s].artist]) };
  }
  // the game's name (optional, set in setup): over the join card, on every phone and in the tab title
  const gameName = () => String(S.cfg.gameName || '').trim().slice(0, 40);
  function drawTitle(on) { const n = on ? gameName() : ''; $('gameTitle').textContent = n; $('gameTitle').classList.toggle('hidden', !n); document.title = (n ? n + ' · ' : '') + 'Meca Bingo · Host'; }
  function publicState() {
    const cur = currentPrize();
    const prizes = S.cfg.prizes.map((p, k) => ({ name: prizeTitle(k), pat: p.pat }));
    return { t: 'state', lang, skin: window.Skin ? Skin.get() : undefined, event: window.Events ? Events.get() : null, prize: cur, prizes, fmt: S.cfg.fmt, name: gameName(), winners: Object.fromEntries(Object.entries(S.awarded).map(([k, v]) => [k, v.names])), over: cur === null, ...(REMOTE.available() && { remote: REMOTE.holder() }) };
  }
  function onMessage(cid, m, reply, relayed) {
    if (!m || !m.t) return;
    if (m.t === 'peek') reply(publicState());   // a phone on the name screen asks for the skin and language
    else if (m.t === 'join') {
      let p = S.players[m.dev];
      if (!p) {
        const used = new Set(Object.values(S.players).map(x => x.card));
        const free = S.cards.findIndex((_, i) => !used.has(i));
        if (free < 0) { reply({ t: 'full' }); return; }
        p = S.players[m.dev] = { name: String(m.name || '?').slice(0, 24), card: free, joined: Date.now() };
        STATS.track('player_joined', { players: Object.keys(S.players).length });
      } else if (m.name) p.name = String(m.name).slice(0, 24);
      if (relayed && !p.relayed) { blockedNotice(false); toast(() => t.playerRelayed(p.name), 5000, 'globe'); }
      p.relayed = relayed;   // through our server, not directly
      peers[cid] = m.dev; save();
      reply({ ...publicState(), t: 'welcome', code: S.code, card: cardForPlayer(m.dev) });
      REMOTE.joined(m.dev, cid, reply); drawGame();
    } else if (m.t === 'remote') {
      if (S.players[peers[cid]]) REMOTE.order(peers[cid], m, reply);   // only the device that joined on this connection
    } else if (m.t === 'claim') {
      const dev = peers[cid] || m.dev; const p = S.players[dev]; if (!p) return;
      const cur = currentPrize();
      if (m.prize !== cur || !S.cfg.prizes[m.prize]) { reply({ t: 'result', ok: false, prize: m.prize, reason: 'closed' }); return; }
      const marks = (m.marks || []).map(Number);
      const r = MB.checkClaim(S.cards[p.card], S.cfg.fmt, S.cfg.prizes[m.prize].pat, marks, S.played);
      S.claims.unshift({ name: p.name, card: p.card + 1, prize: m.prize, ok: r.ok, reason: r.reason, at: S.played.length });
      if (r.ok) {
        const a = S.awarded[m.prize] || (S.awarded[m.prize] = { names: [], atSong: S.played.length });
        if (!a.names.includes(p.name)) a.names.push(p.name);
      }
      save();
      reply({ t: 'result', ok: r.ok, prize: m.prize, reason: r.reason, wrong: r.wrong || [] });
      STATS.track('claim', { prize: (S.cfg.prizes[m.prize] && S.cfg.prizes[m.prize].preset) || 'custom', n: +m.prize + 1, ok: r.ok, reason: r.ok ? '' : (r.reason || ''), songs: S.played.length, players: Object.keys(S.players).length, fmt: S.cfg.fmt });
      showStage(r.ok, p, m.prize, r, marks);
      net.broadcast(publicState());
      drawGame();
    }
  }
  function startGame() {
    lastHeard = null; EXT.signedOut = null;   // so a new game still signed out gets its toast at the first poll
    $('setup').classList.add('hidden'); $('game').classList.remove('hidden'); scrollTo(0, 0); document.body.classList.add('ingame'); drawTitle(true);
    const url = new URL('play.html', location.href).href.replace(/\?.*$/, '') + '?r=' + S.code + (new URLSearchParams(location.search).get('net') === 'local' ? '&net=local' : '') + (NET.debug ? '&debug=1' : '');
    lyricsSong();
    $('codeBig').textContent = S.code; $('joinUrl').textContent = url.replace(/^https?:\/\//, '').replace(/\?.*/, '') + ' · ' + S.code; $('joinUrl').href = url;
    try { const qr = qrcode(0, 'M'); qr.addData(url); qr.make(); $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) { $('qr').textContent = url; }
    if (net) net.close();
    netDown = relayUp = false; roomLoading(true); blockedNotice(false);
    if (!S.netKey) { S.netKey = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); save(); }
    REMOTE.start();
    net = NET.hostRoom(S.code, { key: S.netKey, onMessage, onPeerLeft: cid => { delete peers[cid]; REMOTE.left(cid); }, onStatus: (s, e) => {
      if (s === 'open' || s === 'error') roomLoading(false);
      if (s === 'open' && netDown) { netDown = false; drawBanner(); }
      if (s === 'relay-open' || s === 'relay-lost') { relayUp = s === 'relay-open'; drawBanner(); }
      if (s === 'blocked') blockedNotice(true);
      if (s === 'error' && e !== 'peer-unavailable') { console.warn('net', e); if (NET_DOWN.includes(e)) { netDown = true; drawBanner(); } }
    } });
    shuffleSnap(); drawGame(); drawExt(); syncExt();
  }
  // the room's connection: the peer reports an error (net.js retries by itself) or the browser goes offline
  const NET_DOWN = ['network', 'server-error', 'socket-error', 'browser-incompatible'];
  // the karaoke loader while the room waits for the signalling server (CSS fades it in late, so a quick open never shows it)
  const roomLoading = on => $('roomLoading').classList.toggle('hidden', !on);
  let netDown = false, relayUp = false, offline = !navigator.onLine;
  // a player's browser or network blocks the connection: say so until it is solved, or the host closes the notice.
  // A stuck player reports again every ~17 s, so a while without reports means they got in or gave up
  let blockedT = 0, blockedSeen = false;
  function blockedNotice(on) {
    clearTimeout(blockedT); if (on) blockedT = setTimeout(() => blockedNotice(false), 45000); else blockedSeen = false;
    $('netHelp').classList.toggle('hidden', !on || blockedSeen);
    $('netHelpText').textContent = t.playerBlocked; $('netHelpHint').textContent = t.playerBlockedHint(t.useInternet);
  }
  $('netHelpOk').onclick = () => { blockedSeen = true; $('netHelp').classList.add('hidden'); };
  addEventListener('offline', () => { offline = true; drawBanner(); });
  addEventListener('online', () => { offline = false; drawBanner(); });
  // the most important current problem, or the mode
  function drawBanner() {
    if (S.phase !== 'game') return;
    const auto = S.mode === 'auto', mb = $('modeBanner');
    const warn = offline || (netDown && !relayUp) ? t.roomOffline : netDown ? t.roomRelayOnly(t.useInternet) : !auto ? '' : !EXT.on ? t.autoNoExt : EXT.lost ? t.extNoAnswer
      : EXT.signedOut ? t.signInPlayer(t.providers[EXT.signedOut] || EXT.signedOut) : EXT.needPlay && EXT.player ? t.pressPlay(playerName()) : EXT.player === false && S.musicStarted ? t.playerClosed(playerName())
      : EXT.player === false && !startShown() ? t.noPlayer : '';
    mb.className = 'modebanner ' + (warn ? 'warn' : auto ? 'auto' : 'manual');
    mb.innerHTML = warn ? icon('triangle-exclamation-point') + ' ' + esc(warn) : auto ? icon('headphones') + ' ' + esc(t.autoBanner) : icon('hand') + ' ' + esc(t.manualBanner);
  }
  let q = '', lastSongCount = -1;
  function drawGame() {
    const N = S.playlist.tracks.length, P = S.played, Pset = new Set(P);
    const go = $('gameOpen'), pu = S.playlist && S.playlist.url;
    go.classList.toggle('hidden', !pu); if (pu) { go.href = openUrl(S.playlist); go.textContent = t.openPlaylist(t.providers[S.playlist.provider] || ''); }
    const names = Object.values(S.players);
    $('pCount').textContent = `${names.length}/${S.cards.length}`;
    $('chips').innerHTML = names.length ? names.map(p => !REMOTE.available() ? `<span class="pill"${p.relayed ? ` title="${esc(t.viaInternet)}"` : ''}>${p.relayed ? icon('globe') : ''}${esc(p.name)} · #${p.card + 1}</span>` : `<button type="button" class="pill ${p === S.players[S.remote] ? 'holds' : ''}" data-card="${p.card + 1}" title="${esc(p === S.players[S.remote] ? t.remoteHost(p.name) : t.remoteHostGive)}${p.relayed ? ' · ' + esc(t.viaInternet) : ''}">${p === S.players[S.remote] ? icon('remote') : ''}${p.relayed ? icon('globe') : ''}${esc(p.name)} · #${p.card + 1}</button>`).join('') : `<span class="mut">${esc(t.noPlayers)}</span>`;
    const cur = currentPrize();
    $('prizeNow').innerHTML = cur !== null ? `${esc(t.playingFor)} <b>${esc(prizeLabel(cur))}</b>${PATUI.html(S.cfg.fmt, S.cfg.prizes[cur].pat)}` : `${icon('party-popper')} ${esc(t.allPrizesDone)}`;
    drawBanner(); REMOTE.draw();
    $('nowLbl').textContent = t.played(`${P.length} / ${N}`);
    $('nowTitle').innerHTML = P.length ? `${icon('eighth-notes')} ${esc(t.songN(P.length))}` : esc(t.waitingFirst);
    $('nowSub').textContent = P.length ? t.songHidden : '';
    $('prog').style.width = (P.length / N * 100) + '%'; $('undo').disabled = !P.length;
    // song log
    const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const nq = norm(q), match = i => !nq || norm(S.playlist.tracks[i].title + ' ' + S.playlist.tracks[i].artist).includes(nq);
    const row = (i, cls) => `<div class="song ${cls}" data-s="${i}"><div class="t"><div>${esc(S.playlist.tracks[i].title)}</div><small>${esc(S.playlist.tracks[i].artist)}</small></div><span class="ck">✓</span></div>`;
    const todo = S.playlist.tracks.map((_, i) => i).filter(i => !Pset.has(i) && match(i)).sort((a, b) => norm(S.playlist.tracks[a].title).localeCompare(norm(S.playlist.tracks[b].title)));
    $('hTodo').textContent = t.notPlayed(N - P.length); $('todo').innerHTML = todo.map(i => row(i, '')).join('');
    $('hDone').textContent = t.playedList(P.length); $('done').innerHTML = [...P].reverse().filter(match).map(i => row(i, 'played')).join('');
    // winners and calls
    const W = enabledPrizes().filter(p => S.awarded[p]).map(p => `<div>${icon('trophy')} <b>${esc(prizeLabel(p))}</b>: ${S.awarded[p].names.map(esc).join(', ')}</div>`);
    $('winners').innerHTML = W.join('') || '—';
    $('claims').innerHTML = S.claims.length ? S.claims.slice(0, 12).map(c => `<div class="claim"><span>${esc(c.name)} · #${c.card} · ${esc(prizeLabel(c.prize))}</span><span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'}</span></div>`).join('') : esc(t.noClaims);
    if (P.length !== lastSongCount) { lastSongCount = P.length; net && net.broadcast(publicState()); }
  }
  // byExt: the extension marked it (the lyrics already follow its own name for the song)
  function markSong(i, byExt) {
    const k = S.played.indexOf(i);
    if (k >= 0) { S.played.splice(k, 1); if (k === S.played.length) lyricsSong(); }
    else { S.played.push(i); shuffleSnap(); showMoment(); startClip(); q = ''; $('q').value = ''; if (!byExt) lyricsSong(); }
    save(); drawGame();
  }
  // the lyrics and the karaoke are for the last song marked (or the one the extension hears: see heard)
  function lyricsSong() { const i = S.played[S.played.length - 1], tr = S.playlist && S.playlist.tracks[i]; LYRICS.song(tr && tr.title, tr && tr.artist); KARAOKE.song(tr ? i : -1); }
  // clip timer: reminds the host when it is time to change song
  let tId = null, clipLeft = 0, clipHeard = false;   // clipLeft outside the tick so a pause holds it; clipHeard: the extension saw this song play
  function drawTimerEnd(paused) { $('timer').innerHTML = paused ? icon('pause') + ' ' + t.timeUpPaused(icon('skip-forward')) : icon('skip-forward') + ' ' + esc(t.timeUp); }
  function startClip() {
    clearInterval(tId); const secs = +S.cfg.clip; const el = $('timer'); el.className = 'timer'; el.textContent = '';
    if (!secs) return; clipLeft = secs; clipHeard = false;
    el.innerHTML = `${icon('timer')} <span class="tl">${clipLeft}</span><button type="button" class="toff" title="${esc(t.timerOff)}" aria-label="${esc(t.timerOff)}">${icon('timer-off')}</button>`;
    const tl = el.querySelector('.tl'); el.querySelector('.toff').onclick = () => { clearInterval(tId); el.textContent = ''; };   // this song only: the next startClip() counts again
    tId = setInterval(() => { if (KARAOKE.isOpen()) return; if (EXT.playing) clipHeard = true; else if (EXT.on && clipHeard) return;   // a real pause holds the clip; music the extension can't see (TV, no player tab) still counts
      clipLeft--; tl.textContent = clipLeft; if (clipLeft <= 0) { clearInterval(tId); el.className = 'timer end'; if (!(EXT.on && EXT.playing)) { drawTimerEnd(); toast(t.timeUp, undefined, 'timer'); }
      else if (S.cfg.gap !== 'pause') { drawTimerEnd(); LYRICS.close(); extControl('next', 5000); }
      else { drawTimerEnd(true); EXT.playing = false; drawExt(); extControl('pause', 5000).then(r => { if (!r.ok) EXT.signedOut ? signInToast() : extToast(r, 'control'); }); } } }, 1000);
  }
  // START: before the music started in this game, or when the player tab is gone (Amazon always; the others only with extensions that can open them)
  // its label once the music started in this game: the tab was closed, START opens it again and the game goes on
  function startShown() {
    const pl = S.playlist, amazon = pl && pl.provider === 'amazon' && pl.url;
    return !!(amazon ? !S.musicStarted || EXT.player === false
      : pl && pl.url && EXT.open && (!S.musicStarted || EXT.player === false) && ['spotify', 'deezer', 'youtube', 'apple'].includes(pl.provider));
  }
  function drawExt() {
    const pill = $('extPill'); if (pill) { pill.classList.toggle('hidden', !EXT.on); pill.title = 'Meca Bingo Sync ' + (EXT.version || ''); }
    $('rateExt').classList.toggle('hidden', !(EXT.on && extStore));   // rating needs it installed
    const bar = $('ctlbar'); if (!bar) return;
    const inGame = S.phase === 'game';
    bar.classList.toggle('hidden', !(EXT.on && inGame));
    if (!inGame) return;
    const pre = startShown();
    bar.classList.toggle('pre', pre); drawBanner();
    const tg = $('ctlToggle');
    if (pre) { tg.innerHTML = icon('play') + ' ' + esc(S.musicStarted ? t.reopenPlaylist : t.startMusic); tg.removeAttribute('aria-label'); tg.removeAttribute('title'); tg.classList.add('start'); tg.classList.remove('playing'); }
    else { tg.innerHTML = icon(EXT.playing ? 'pause' : 'play'); tg.title = EXT.playing ? t.ctlPause : t.ctlPlay; tg.setAttribute('aria-label', tg.title); tg.classList.remove('start'); tg.classList.toggle('playing', EXT.playing); }
  }
  let starting = false;   // a START request is in flight
  async function ctl(action) {
    if (action === 'toggle' && $('ctlToggle').classList.contains('start')) {
      if (starting) return; starting = true;
      if (S.playlist.provider === 'amazon') {
        S.musicStarted = true; save(); drawExt(); toast(t.startingMusic, undefined, 'play');
        const r = await extCall('start', { url: S.playlist.url });
        if (r.ok) EXT.player = true; else { S.musicStarted = false; save(); extToast(r, 'start'); }
      } else {
        const r = await extCall('open', { url: openUrl(S.playlist) }, 45000);
        // the player tab is open but these players only take our controls once a song has played there
        if (r.ok) { EXT.player = true; EXT.needPlay = true; S.musicStarted = true; save(); toast(t.pressPlay(playerName()), 12000, 'play'); } else extToast(r, 'open');
      }
      starting = false; drawExt(); return;
    }
    const was = EXT.playing;
    if (action === 'toggle') { EXT.playing = !EXT.playing; drawExt(); }
    const r = await extControl(action, 8000);
    if (!r.ok) { EXT.playing = was; drawExt(); if (EXT.signedOut) signInToast(); else if (EXT.needPlay) toast(t.pressPlay(playerName()), 8000, 'play'); else extToast(r, 'control'); }
  }
  // Photo moment: after each new song the photo and its message take the whole screen for a few seconds
  let mT = null, mN = 0;
  const drawMoment = () => { $('mLbl').innerHTML = icon('eighth-notes') + ' ' + esc(t.songN(mN)); };
  function showMoment() {
    const secs = S.cfg.moment ?? 6; const m = $('moment');
    if (!secs || !photos.length || KARAOKE.isOpen() || $('stage').classList.contains('on')) return;
    clearTimeout(mT); m.classList.remove('out');
    $('mImg').src = $('snapImg').src; $('mCap').textContent = $('snapCap').textContent;
    const n = gameName(); $('mGame').textContent = n; $('mGame').classList.toggle('hidden', !n);
    mN = S.played.length; drawMoment();
    m.style.setProperty('--msecs', secs + 's');
    m.classList.remove('on'); void m.offsetWidth; m.classList.add('on');
    mT = setTimeout(hideMoment, secs * 1000); FX.moment();
  }
  function hideMoment() { const m = $('moment'); if (!m.classList.contains('on')) return; m.classList.add('out'); clearTimeout(mT); mT = setTimeout(() => m.classList.remove('on', 'out'), 650); }
  function shuffleSnap() { const s = $('snap'); $('snapImg').src = rndPhoto(); $('snapCap').textContent = pick(S.msgs.wait); s.classList.remove('flip'); void s.offsetWidth; s.classList.add('flip'); }
  let stT = null, stD = null;
  const closeStage = () => { clearTimeout(stT); $('stage').classList.remove('on'); KARAOKE.release(); };
  function drawStage() {
    const { ok, p, prize, fmt, cells, marks, wrong, lines } = stD;
    $('stWho').textContent = `${p.name} · #${p.card + 1} · ${prizeLabel(prize)}`; $('stage').querySelector('.stamp').textContent = ok ? t.valid : t.nope;
    const M = new Set(marks), W = new Set(wrong), L = new Set(lines.flat()), c = $('stCard');
    c.className = `scard ${fmt}${L.size ? ' pat' : ''}`;
    c.innerHTML = cells.map((s, i) => `<div class="sc${M.has(i) ? ' on' : ''}${L.has(i) ? ' in' : ''}${W.has(i) ? ' wrong' : ''}"><span class="tt">${esc(short(s))}</span></div>`).join('');
    fitStage();
  }
  // whole words only: a title that doesn't fit gets smaller (down to .8em, never under 9px), then "…"
  function fitStage() {
    for (const e of $('stCard').querySelectorAll('.tt')) {
      e.style.fontSize = ''; const f = parseFloat(getComputedStyle(e).fontSize); let k = 1;
      while (k > .81 && f * (k - .05) >= 9 && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + f * k / 2)) { k -= .05; e.style.fontSize = k + 'em'; }
    }
  }
  addEventListener('resize', () => { if ($('stage').classList.contains('on')) fitStage(); });
  function showStage(ok, p, prize, r, marks) {
    hideMoment(); KARAOKE.hold(); const st = $('stage'); clearTimeout(stT);
    st.className = 'stage on ' + (ok ? 'win' : 'lose');
    const n = gameName(); $('stGame').textContent = n; $('stGame').classList.toggle('hidden', !n);
    const cells = S.cards[p.card].map(s => S.playlist.tracks[s].title);
    stD = { ok, p, prize, fmt: S.cfg.fmt, cells, marks, wrong: r.wrong || [], lines: r.lines || [] }; drawStage();
    st.querySelector('img').src = rndPhoto();
    st.querySelector('.big p').textContent = ok ? pick(S.msgs.win) : pick(S.msgs.lose);
    ok ? FX.win() : FX.nope();
    stT = setTimeout(closeStage, ok ? 8000 : 6000);
  }
  const ask = (title, text, fn) => FX.ask(title, text, t.cancel, t.confirm, fn);

  // ---------------- events ----------------
  addEventListener('skinchange', () => { if (S.phase === 'game' && net) net.broadcast(publicState()); });
  addEventListener('eventchange', () => { drawEvents(); if (S.phase === 'game' && net) net.broadcast(publicState()); });
  // setup only: the picker is hidden during a game (app.css), so a game keeps the language it was created in
  function setLang(l) {
    const old = I18N.get(lang); lang = l; store.set('meca-lang', lang);
    // switch the default messages too, unless the host already edited them
    readMsgs(); ['wait', 'win', 'lose'].forEach(k => { if (S.msgs[k].join('\n') === old.defaults[k].join('\n')) S.msgs[k] = [...I18N.get(lang).defaults[k]]; });
    texts(); drawSetup(); drawExt(); save();
  }
  $('fs').onclick = toggleFullscreen;
  $('useList').onclick = () => { const tr = MB.parsePasted($('paste').value); if (!tr.length) return; setPlaylist({ title: t.myList, provider: 'pasted', tracks: tr }); save(); drawSetup(); };
  // a song the playlist lacks, with its karaoke video if there is one; only these can be taken out again
  $('addForm').onsubmit = async e => {
    e.preventDefault(); const pl = S.playlist, title = $('addTitle').value.trim(), artist = $('addArtist').value.trim(), link = $('addLink').value.trim(); if (!title || $('addBtn').disabled) return;
    const key = s => (s.title + '|' + s.artist).toLowerCase(); if (pl.tracks.some(s => key(s) === key({ title, artist }))) return toast(t.addDup, 5000, 'triangle-exclamation-point');
    $('addBtn').disabled = true; const v = link ? await KARAOKE_SETUP.find(link) : null; $('addBtn').disabled = false;
    if (link && !v || pl !== S.playlist) return;
    pl.tracks.push({ title, artist, added: true }); KARAOKE_SETUP.added(v); save(); drawSetup(); e.target.reset(); $('addTitle').focus(); toast(t.addDone(title), 3500);
  };
  $('plTracks').onclick = e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const i = +b.dataset.del; S.playlist.tracks.splice(i, 1); KARAOKE_SETUP.removed(i); save(); drawSetup(); $('tSongList').focus();
  };
  $('modePick').onclick = e => { const b = e.target.closest('[data-mode]'); if (!b) return; S.cfg.mode = b.dataset.mode; save(); drawMode(); };
  $('helpBtn').onclick = showHelp; $('helpOk').onclick = () => $('help').classList.remove('on');
  $('help').onclick = e => { if (e.target === $('help')) $('help').classList.remove('on'); };
  $('plChange').onclick = () => { changing = true; drawSetup(); $('plUrl').focus(); };
  $('plKeep').onclick = () => { changing = false; drawSetup(); $('plChange').focus(); };
  $('plForm').onsubmit = e => { e.preventDefault(); importPlaylist(); };
  $('plUrl').oninput = drawAmazonHint;
  $('maxPlayers').oninput = e => { const v = +e.target.value; if (v >= 1 && v <= 30) { S.cfg.maxPlayers = v; save(); drawSetup(); } };
  $('maxPlayers').onchange = e => { S.cfg.maxPlayers = Math.max(1, Math.min(30, +e.target.value || 30)); e.target.value = S.cfg.maxPlayers; save(); drawSetup(); };
  $('gameName').oninput = e => { S.cfg.gameName = e.target.value.slice(0, 40); save(); };
  $('gameName').onchange = e => { e.target.value = S.cfg.gameName = e.target.value.trim().slice(0, 40); save(); };
  ['msgWait', 'msgWin', 'msgLose'].forEach(id => $(id).onchange = () => { readMsgs(); save(); });
  $('photoIn').onchange = async e => { for (const f of e.target.files) { const d = await shrink(f); if (d) await addPhoto(d); } e.target.value = ''; drawThumbs(); drawReel(); };
  $('clearPhotos').onclick = clearPhotos;
  $('create').onclick = createGame;
  // the prepared game as a file (js/backup.js)
  $('bkSave').onclick = () => {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([BACKUP.make(S, photos, window.Skin && Skin.get())], { type: 'application/json' }));
    a.href = url; a.download = BACKUP.fileName(S.cfg.gameName, new Date().toLocaleDateString('sv')); a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); toast(t.bkSaved, 5000);
  };
  $('bkLoad').onclick = $('bkLoadFirst').onclick = () => $('bkFile').click();
  $('bkFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; const text = await f.text().catch(() => ''); e.target.value = ''; loadSaved(text); };
  function loadSaved(text) {
    const b = BACKUP.read(text); if (!b) return toast(t.bkBad, 8000, 'triangle-exclamation-point');
    const load = async () => {
      S = { phase: 'setup', setupStep: 1, cfg: { ...DEFAULT_CFG, ...b.cfg }, playlist: b.playlist, kar: b.kar, msgs: { ...t.defaults, ...b.msgs } }; changing = false; save();
      if (window.Skin && Skin.valid(b.skin)) Skin.set(b.skin);
      await clearPhotos(); for (const p of b.photos) await addPhoto(p); drawThumbs(); drawReel();
      drawSetup(); goStep(1); toast(t.bkLoaded(b.playlist.tracks.length), 5000);
    };
    if (S.phase === 'game') ask(t.endGame, t.endConfirm, () => { endGame(); $('thanks').classList.add('hidden'); load(); });   // chosen on the landing page with a game still going
    else if (S.playlist || photos.length) ask(t.bkAskTitle, t.bkAsk, load); else load();
  }
  $('phoneSave').onclick = () => $('bkSave').click();
  $('stepBack').onclick = () => goStep(S.setupStep - 1); $('stepNext').onclick = () => goStep(S.setupStep + 1);
  $('stepper').onclick = e => { const b = e.target.closest('[data-go]'); if (b && !b.disabled) goStep(+b.dataset.go); };
  const openLog = () => { $('lock').classList.add('hidden'); $('logBody').classList.remove('hidden'); };
  $('unlock').onclick = () => S.mode === 'auto' && EXT.on ? ask(t.showLog, t.autoUnlock, openLog) : openLog();
  $('relock').onclick = () => { $('lock').classList.remove('hidden'); $('logBody').classList.add('hidden'); q = ''; $('q').value = ''; drawGame(); };
  $('q').oninput = e => { q = e.target.value; drawGame(); };
  let relockT = null;
  $('todo').onclick = $('done').onclick = e => { const r = e.target.closest('[data-s]'); if (!r) return; markSong(+r.dataset.s); clearTimeout(relockT); relockT = setTimeout(() => $('relock').click(), 4000); };
  const undoSong = () => { S.played.pop(); lyricsSong(); save(); drawGame(); };
  $('undo').onclick = undoSong;
  $('snap').onclick = shuffleSnap;
  document.querySelectorAll('[data-ctl]').forEach(b => {
    b.onclick = () => { b.classList.remove('tap'); void b.offsetWidth; b.classList.add('tap');   // restart the ring on fast taps
      if (b.dataset.ctl !== 'toggle') LYRICS.close(true);   // another song: its lyrics would give it away
      ctl(b.dataset.ctl); };
    b.onanimationend = () => b.classList.remove('tap');
  });
  $('stage').onclick = closeStage;
  $('moment').onclick = hideMoment;
  // leaving keeps the saved game (reopening host.html resumes it), but players drop until then
  $('homeLink').onclick = e => { if (S.phase !== 'game') return; e.preventDefault(); ask(t.leaveTitle, t.leaveHost, () => location.href = $('homeLink').href); };
  // the game's data (playlist, cards, players, karaoke, settings, messages) goes away with it; the photos (IndexedDB), the language and the skin stay
  function endGame() {
    STATS.track('game_ended', { songs: S.played.length, players: Object.keys(S.players || {}).length, minutes: Math.round((Date.now() - (S.started || Date.now())) / 60000),
      prizesWon: Object.keys(S.awarded || {}).length, mode: S.mode || 'manual', claims: (S.claims || []).length, ext: EXT.on, provider: (S.playlist && S.playlist.provider) || 'unknown', fmt: S.cfg.fmt });
    net && net.broadcast({ t: 'over' }); setTimeout(() => { net && net.close(); net = null; }, 500); roomLoading(false);
    KARAOKE.close(); S = { phase: 'setup', cfg: { ...DEFAULT_CFG, prizes: MB.defaultPrizes('us') }, playlist: null, msgs: { ...t.defaults } }; $('plUrl').value = $('paste').value = ''; LYRICS.song(null); KARAOKE.song(-1);
    $('game').classList.add('hidden'); $('setup').classList.remove('hidden'); document.body.classList.remove('ingame'); drawTitle(false); drawSetup(); goStep(1); drawExt(); drawAmazonHint();
    store.del(KEY);   // last: drawing the setup saves it
    $('thanks').classList.remove('hidden');
  }
  $('endBtn').onclick = () => ask(t.endGame, t.endConfirm, endGame);
  $('rateExt').href = extStoreUrl;
  $('shareApp').onclick = () => {
    const url = `https://mecabingo.es/${lang}/`;
    if (navigator.share) navigator.share({ title: 'Meca Bingo', url }).catch(() => {});   // AbortError: the host closed the sheet
    else navigator.clipboard?.writeText(url).then(() => toast(t.shareCopied), () => {});
  };

  KARAOKE_SETUP.init({ state: kar, tracks: () => S.playlist ? S.playlist.tracks : [], save, redraw: drawSetup });
  // pause: false when the music can't be paused from here (no extension, no player tab): the host does it
  KARAOKE.init({ track: i => S.playlist.tracks[i], video: KARAOKE_SETUP.video, outside: KARAOKE_SETUP.outside, async pause() {
    if (!EXT.on || EXT.player === false) return false;
    if (!EXT.playing) return true;
    EXT.playing = false; drawExt(); return (await extControl('pause', 5000)).ok !== false;
  } });
  // music: the extension takes the controls; mark: nobody else marks the songs
  REMOTE.init({ state: () => S, controls: () => ({ music: EXT.on && !EXT.lost, playing: EXT.playing && !startShown(), mark: S.mode !== 'auto' || !EXT.on || EXT.lost }),
    control: ctl, mark: i => markSong(i), undo: undoSong, changed() { save(); drawGame(); net && net.broadcast(publicState()); } });
  if (window.Events) Events.restore();
  texts(); const photosIn = loadPhotos();
  // a saved game chosen on the landing page: /host.html?load=1, with the file in js/handoff.js
  if (new URLSearchParams(location.search).has('load')) { const u = new URL(location.href); u.searchParams.delete('load'); history.replaceState(null, '', u.pathname + u.search);
    HANDOFF.take().then(async text => { await photosIn; loadSaved(text || ''); }); }
  if (S.phase === 'game' && S.code) startGame(); else {
    S.phase = 'setup'; drawSetup(); goStep(S.setupStep);
    // link pasted on the landing page: /host.html?playlist=…
    const fromLanding = new URLSearchParams(location.search).get('playlist');
    if (fromLanding) { history.replaceState(null, '', location.pathname); $('plUrl').value = fromLanding; changing = true; drawSetup(); drawAmazonHint();
      // Amazon Music needs its window, and browsers only open one on a click
      if (PLAYLISTS.isAmazon(fromLanding.trim())) $('importBtn').focus(); else importPlaylist(); }
  }
})();
