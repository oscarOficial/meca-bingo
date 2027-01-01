// Player screen: join with a code, get a card, mark songs, call prizes.
(function () {
  const { $, icon, toast, esc, store } = FX; const short = MB.shortName;
  const params = new URLSearchParams(location.search);
  let code = (params.get('r') || '').toUpperCase();
  let lang = store.get('meca-lang') || (navigator.language || 'en').slice(0, 2); if (!I18N.T[lang]) lang = 'en';
  let t = I18N.get(lang);
  // device id: the same phone always gets the same card back
  let dev = store.get('meca-dev'); if (!dev) { dev = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('meca-dev', dev); }
  let name = store.get('meca-name') || '';
  const K = () => 'meca-play-' + code;
  // my card and my marks for this game (a card saved from the removed 3×9 format is dropped)
  const loadP = () => { const p = store.get(K()); return p && (!p.card || p.card.fmt === 'us') ? p : { card: null, marks: [] }; };
  let P = loadP();
  let state = { prize: null, winners: {}, over: false }, net = null, connected = false, busy = false;

  const show = id => { ['enter', 'name', 'play', 'msg'].forEach(s => $(s).classList.toggle('hidden', s !== id)); drawTitle(); };
  // the game's name from the host (peek or welcome): above the card and in the tab title, not on the code screen
  let gameName = '';
  function drawTitle() {
    const n = $('enter').classList.contains('hidden') ? gameName : '';
    $('gameTitle').textContent = n; $('gameTitle').classList.toggle('hidden', !n); document.title = (n ? n + ' · ' : '') + 'Meca Bingo · Player';
  }
  function setStatus(s) {
    const e = $('status'), relayed = s === 'open' && net && net.relayed;
    e.innerHTML = (relayed ? icon('globe') : '●') + ' ' + esc(s === 'open' ? t.online : stuck && stuck !== 'relay' && !retrying ? t.noConnection : s === 'lost' ? t.reconnecting : t.connecting);
    e.className = 'status pill ' + (s === 'open' ? 'ok' : 'warn'); e.title = relayed ? t.viaInternet : '';
  }
  function texts() {
    t = I18N.get(lang); document.documentElement.lang = lang;
    $('tCode').textContent = t.code; $('tJoin').textContent = t.join; $('tName').textContent = t.yourName; $('nameIn').placeholder = t.namePh; $('tGo').textContent = t.letsGo; $('hint').textContent = t.tapToMark;
    $('helpBtn').title = t.playerHelpTitle; $('helpBtn').setAttribute('aria-label', t.playerHelpTitle); $('resBack').textContent = t.backToCard;
    drawBlocked();
  }
  // this phone can't reach the host. stuck: 'wifi' (first ask them to join the host's Wi-Fi), 'relay' (they asked for help:
  // getting in through our server), 'failed' (not that way either) or null. again: the Wi-Fi didn't solve it
  let stuck = null, retrying = false, again = false, failure = '';   // failure: why, shown with ?debug=1
  function drawBlocked() {
    const b = $('blocked'), over = !!P.card && !$('play').classList.contains('hidden'), was = b.className, step = stuck || 'wifi';
    const set = (id, s) => { $(id).textContent = s || ''; $(id).classList.toggle('hidden', !s); };
    b.dataset.step = step;
    set('blockedTitle', { wifi: t.blockedTitle, relay: t.relayTitle, failed: t.failedTitle }[step]);
    set('blockedText', { wifi: t.blockedText, relay: t.relayWait, failed: t.failedText }[step]);
    $('blockedTips').innerHTML = step === 'wifi' ? t.blockedSteps(t.onWifi).map(x => `<li>${esc(x)}</li>`).join('') : step === 'failed' ? t.failedTips.map(([x, y]) => `<li><b>${esc(x)}</b>${esc(y)}</li>`).join('') : '';
    set('blockedAgain', step === 'wifi' && again && !retrying && t.blockedAgain);
    set('blockedRetry', { wifi: retrying ? t.retrying : t.onWifi, failed: t.tryAgain }[step]); $('blockedRetry').disabled = retrying;
    set('blockedHelp', { wifi: t.useInternet, relay: t.preferWifi }[step]);
    set('blockedNote', step === 'wifi' ? t.relayNote : step === 'failed' && NET.debug && failure);
    b.className = 'blocked' + (over ? ' over' : '') + (stuck ? '' : ' hidden');
    document.querySelector('.wrap').classList.toggle('stuck', !!stuck && !over);
    if (was !== b.className && over) { sizeBoard(); fitText(); }
  }
  const RELAY = 'meca-relay';   // the game this phone is in through our server, to go straight there after a reload
  $('blockedRetry').onclick = () => { retrying = stuck === 'wifi'; again = retrying; if (!retrying) stuck = null; store.del(RELAY); net.retry(); setStatus('connecting'); drawBlocked(); };
  $('blockedHelp').onclick = () => {
    if (stuck === 'relay') { stuck = 'wifi'; again = false; store.del(RELAY); net.retry(); } else { stuck = 'relay'; net.relay(); }
    retrying = false; setStatus('connecting'); drawBlocked();
  };
  // prize names and shapes come from the host; very old hosts sent 'line' / 'two' / 'bingo'
  // rules: shown the first time on this phone, and from the help button
  function showHelp() {
    $('helpTitle').textContent = t.playerHelpTitle; $('helpOk').textContent = t.gotIt;
    $('helpRules').innerHTML = t.rules.map(x => `<li>${esc(x)}</li>`).join('');
    const names = (state.prizes || []).map(p => p.name);
    $('helpPrizes').textContent = names.length ? t.rulesPrizes + ' ' + names.join(' → ') : '';
    $('help').classList.add('on');
  }
  const prizeLabel = p => (state.prizes && state.prizes[p] && state.prizes[p].name) || I18N.prizeName(t, p);
  const hasPrize = () => state.prize !== null && state.prize !== undefined;

  const cellHtml = (s, i, M) => s
    ? `<div class="cell ${M.has(i) ? 'on' : ''}" data-i="${i}" title="${esc(s[0] + (s[1] ? ' — ' + s[1] : ''))}"><span class="tt">${esc(short(s[0]))}</span>${s[1] ? `<span class="ar">${esc(short(s[1]))}</span>` : ''}</div>`
    : '';
  function drawCard() {
    const c = P.card; if (!c) return;
    const M = new Set(P.marks);
    $('cardNo').textContent = `${t.card} #${c.no}`;
    const b = $('board');
    b.className = 'board ' + c.fmt;
    b.innerHTML = c.cells.map((s, i) => cellHtml(s, i, M)).join('');
    sizeBoard(); fitText();
  }
  // make the card fill the space between the header and the call button
  function sizeBoard() {
    const b = $('board'); if (!P.card) return;
    const top = b.getBoundingClientRect().top + scrollY;
    const cb = $('callbar'), side = getComputedStyle(cb).top === '0px';
    const bar = cb.classList.contains('hidden') || side ? 0 : cb.offsetHeight;
    const avail = innerHeight - top - bar - 12;
    const h = Math.max(44, Math.min(150, Math.floor((avail - 4 * 8) / 5)));
    b.style.setProperty('--cellH', h + 'px');
  }
  // shrink the text of each cell until it fits (long titles, narrow columns)
  function fitText() {
    const over = c => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1 || [...c.children].some(k => k.scrollWidth > k.clientWidth + 1);
    for (const c of document.querySelectorAll('#board .cell[data-i]')) {
      // first keep whole words and make the text smaller; only split words as a last resort
      c.classList.remove('split', 'tiny', 'clip'); c.style.removeProperty('--clamp');
      let f = 15; c.style.fontSize = f + 'px';
      while (f > 9 && over(c)) { f -= 0.5; c.style.fontSize = f + 'px'; }
      if (over(c)) { c.classList.add('tiny'); }
      if (over(c)) { c.classList.add('split', 'tiny'); f = 11; c.style.fontSize = f + 'px'; while (f > 9 && over(c)) { f -= 0.5; c.style.fontSize = f + 'px'; } }
      if (f < 10.5) c.classList.add('tiny');
      // extreme titles (one huge word in a narrow cell): cut with "…" instead of spilling out
      if (over(c)) { c.classList.add('clip'); c.style.setProperty('--clamp', Math.max(1, Math.floor((c.clientHeight - 8) / (f * 1.12)))); c.title = c.innerText; }
    }
    // one font size per row, so the card looks even
    const lines = {};
    for (const c of document.querySelectorAll('#board .cell[data-i]')) { const k = Math.floor(+c.dataset.i / 5); (lines[k] = lines[k] || []).push(c); }
    for (const cells of Object.values(lines)) {
      // cap every cell at the row's median size: similar sizes, without one long title shrinking the whole row
      const sizes = cells.map(c => parseFloat(c.style.fontSize)).sort((a, b) => a - b), med = sizes[Math.floor(sizes.length / 2)];
      cells.forEach(c => { if (parseFloat(c.style.fontSize) > med) c.style.fontSize = med + 'px'; if (parseFloat(c.style.fontSize) < 10.5) c.classList.add('tiny'); });
    }
  }
  let rT; addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(drawCard, 120); });
  // phone in landscape: full screen on the first tap, since browsers only allow it from a tap, not on rotation (no API on iPhone)
  const land = matchMedia('(orientation:landscape) and (max-height:500px)'); let fsArmed = land.matches;
  land.addEventListener('change', () => { if (land.matches) fsArmed = true; });
  document.addEventListener('click', () => {
    const de = document.documentElement;
    if (!fsArmed || !land.matches || $('play').classList.contains('hidden') || document.fullscreenElement || !de.requestFullscreen) return;
    fsArmed = false; de.requestFullscreen().catch(() => {});
  });
  // the web fonts can arrive after the card is drawn and are a bit wider: fit the text again
  try { document.fonts.ready.then(() => { if (document.querySelector('#board .cell[data-i]')) fitText(); }); document.fonts.addEventListener('loadingdone', () => { if (document.querySelector('#board .cell[data-i]')) fitText(); }); } catch (e) {}
  function drawState() {
    const pz = hasPrize() && state.prizes && state.prizes[state.prize];
    $('prize').innerHTML = state.over ? `<span class="pf">${icon('party-popper')} ${esc(t.allPrizesDone)}</span>` : hasPrize() ? `<span><span class="pf">${esc(t.playingFor)}</span> <b>${esc(prizeLabel(state.prize))}</b></span>${pz && window.PATUI ? PATUI.html('us', pz.pat, { label: prizeLabel(state.prize) }) : ''}` : '';
    const cb = $('callbar'); const was = cb.classList.contains('hidden'); cb.classList.toggle('hidden', !P.card || !(hasPrize() || REMOTE.shown())); $('callBtn').classList.toggle('hidden', !hasPrize()); if (was !== cb.classList.contains('hidden')) { sizeBoard(); fitText(); }
    if (hasPrize()) $('callBtn').innerHTML = `<span>${esc(t.call(prizeLabel(state.prize).replace(/\s*\(.*?\)/g, '').toUpperCase()))}</span>`;
    $('callBtn').disabled = !connected || busy;
    const W = Object.entries(state.winners || {}).filter(([, n]) => n && n.length).map(([p, n]) => `${icon('trophy')} <b>${esc(prizeLabel(p))}</b>: ${n.map(esc).join(', ')}`);
    $('winners').innerHTML = W.join('<br>'); $('winners').classList.toggle('hidden', !W.length);
  }
  let res = null; // the result on screen, redrawn on a language change
  function drawResult() {
    const { ok, prize, reason } = res, sub = ok ? '' : reason === 'wrong' ? t.youWrong : reason === 'closed' ? t.prizeClosed : t.youIncomplete;
    $('resGame').textContent = gameName; $('resGame').classList.toggle('hidden', !gameName);
    $('resT').textContent = ok ? t.youWon(prizeLabel(prize)) : t.notValid;
    if (!ok && reason === 'wrong') $('resS').innerHTML = icon('triangle-exclamation-point') + ' ' + esc(sub); else $('resS').textContent = sub;
  }
  function result(ok, prize, reason) {
    const r = $('res'); r.className = 'res on ' + (ok ? 'ok' : 'no'); res = { ok, prize, reason }; drawResult();
    ok ? FX.win() : FX.nope();
    try { navigator.vibrate && navigator.vibrate(ok ? [80, 60, 80, 60, 200] : [300]); } catch (e) {}
    setTimeout(() => r.classList.remove('on'), ok ? 5000 : 3000);
  }

  function onMessage(m) {
    if (!m || !m.t) return;
    const relang = m.lang && m.lang !== lang && I18N.T[m.lang];
    if (relang) { lang = m.lang; texts(); drawCard(); if (last) setStatus(last); }
    if (m.skin && window.Skin && Skin.valid(m.skin) && Skin.id(m.skin) !== Skin.get()) Skin.set(m.skin, false);
    if (typeof m.name === 'string' && m.name.slice(0, 40) !== gameName) { gameName = m.name.slice(0, 40); drawTitle(); if (P.card && !$('play').classList.contains('hidden')) { sizeBoard(); fitText(); } }
    if ('event' in m && window.Events && (Events.valid(m.event) ? m.event : null) !== Events.get()) Events.set(m.event, false);
    if (m.t === 'welcome') {
      // same game, same card: keep my marks; a different card means a new game
      if (!P.card || P.card.no !== m.card.no || JSON.stringify(P.card.cells) !== JSON.stringify(m.card.cells)) P = { card: m.card, marks: [] };
      store.set(K(), P); state = m; show('play'); drawCard(); drawState(); REMOTE.state(m.remote);
      $('helpBtn').classList.remove('hidden');
      if (net.relayed && store.get(RELAY) !== code) { store.set(RELAY, code); toast(() => t.relayIn, 5000, 'globe'); }
      if (!store.get('meca-help-seen')) { store.set('meca-help-seen', 1); showHelp(); }
    } else if (m.t === 'state' && joining) {   // a peek only brings the skin and language
      const before = JSON.stringify(state.winners || {});
      state = { ...state, ...m }; drawState(); REMOTE.state(m.remote);
      if (JSON.stringify(m.winners || {}) !== before) {
        for (const [p, n] of Object.entries(m.winners || {})) if (n && n.length) toast(() => t.winnerIs(n.join(', '), prizeLabel(p)), 5000, 'trophy');
      }
    } else if (m.t === 'result') {
      busy = false; drawState();
      result(!!m.ok, m.prize, m.reason);
      (m.wrong || []).forEach(i => { const c = document.querySelector(`.cell[data-i="${i}"]`); if (c) { c.classList.add('wrong'); setTimeout(() => c.classList.remove('wrong'), 4000); } });
    } else if (m.t === 'full') { show('msg'); $('msgText').textContent = t.gameFull; }
    else if (['remote', 'offer', 'asked', 'songs', 'marked'].includes(m.t)) REMOTE.message(m);
    else if (m.t === 'over') { REMOTE.end(); show('msg'); $('msgText').textContent = t.gameOver; $('callbar').classList.add('hidden'); store.del(K()); if (net.relayed) { net.close(); store.del(RELAY); } }   // our server isn't asked again for a game that is over
    // overlays open now were filled in the old language; redrawn last so they get this message's prize names
    if (relang) { REMOTE.draw(); FX.retoast(); if ($('help').classList.contains('on')) showHelp(); if ($('res').classList.contains('on')) drawResult(); }
  }
  // without a name yet the connection opens early and only peeks at the game (skin, language)
  let joining = false, last = null;
  function onStatus(s, detail) {
    last = s; connected = s === 'open'; if (s === 'failed') failure = 'relay: ' + detail;
    if (s === 'blocked' || s === 'failed') { stuck = s === 'failed' ? 'failed' : 'wifi'; retrying = false; }
    if (s === 'open') { stuck = null; retrying = again = false; }
    setStatus(s); drawBlocked();
    if (s === 'open') net.send(joining ? { t: 'join', dev, name } : { t: 'peek' });
    if (joining && s === 'notfound' && !P.card) { show('msg'); $('msgText').textContent = t.notFound; }
    drawState(); s === 'lost' ? REMOTE.lost() : REMOTE.draw();
  }
  const open = () => { if (!net) net = NET.joinRoom(code, { relay: store.get(RELAY) === code, onMessage, onStatus }); };
  function connect() {
    joining = true;
    show(P.card ? 'play' : 'msg'); if (!P.card) $('msgText').textContent = t.connecting;
    if (P.card) { drawCard(); drawState(); }
    if (net) { if (last) onStatus(last); } else open();
  }

  $('board').onclick = e => {
    const c = e.target.closest('.cell[data-i]'); if (!c) return;
    const i = +c.dataset.i, k = P.marks.indexOf(i);
    if (k >= 0) P.marks.splice(k, 1); else P.marks.push(i);
    c.classList.toggle('on', k < 0); store.set(K(), P);
    if (k < 0) FX.mark(c);
  };
  $('callBtn').onclick = () => { if (!connected || !hasPrize()) return; busy = true; drawState(); net.send({ t: 'claim', dev, prize: state.prize, marks: P.marks }); setTimeout(() => { busy = false; drawState(); }, 6000); };
  $('res').onclick = () => $('res').classList.remove('on');
  $('helpBtn').onclick = showHelp; $('helpOk').onclick = () => $('help').classList.remove('on');
  $('codeForm').onsubmit = e => { e.preventDefault(); const c = $('codeIn').value.trim().toUpperCase(); if (c.length === 5) { code = c; history.replaceState(null, '', '?r=' + c + (params.get('net') ? '&net=' + params.get('net') : '') + (params.get('debug') === '1' ? '&debug=1' : '')); P = loadP(); start(); } };
  $('nameForm').onsubmit = e => { e.preventDefault(); const n = $('nameIn').value.trim(); if (!n) return; name = n; store.set('meca-name', n); connect(); };

  function start() {
    if (!code) { show('enter'); return; }
    if (!name) { show('name'); $('nameIn').focus(); open(); return; }
    connect();
  }
  REMOTE.init({ send: m => net && net.send(m), connected: () => connected, card: () => P.card, resize() { drawState(); if (P.card && !$('play').classList.contains('hidden')) { sizeBoard(); fitText(); } } });
  texts(); setStatus('connecting'); start();
})();
