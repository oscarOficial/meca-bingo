// Player side of the remote: a bar with the music next to the call button, the whole remote on a screen of its own, and asking for it,
// passing it and taking it. It only sends orders to the host (js/remote-host.js) and never knows the title of the song playing.
(function () {
  const { $, icon, esc, toast } = FX;
  let H = null, mine = false, holder, v = null, screen = null, asked = false, offer = null, songs = null, pick = null, closedAsk = 0;   // holder undefined: a host without remote; v: the host's view, only for who has it
  const T = () => I18N.get(document.documentElement.lang), send = (what, more) => H.send({ t: 'remote', do: what, ...more });
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const btn = (act, html, cls = '', more = '') => `<button type="button" class="btn ${cls}" data-act="${act}" ${H.connected() ? '' : 'disabled'} ${more}>${html}</button>`;
  const round = (act, ic, label, cls = '') => btn(act, icon(ic), 'rb ' + cls, `aria-label="${esc(label)}" title="${esc(label)}"`);
  const music = () => { const t = T(); return round('prev', 'skip-back', t.ctlPrev) + round('toggle', v.playing ? 'pause' : 'play', v.playing ? t.ctlPause : t.ctlPlay, 'main') + round('next', 'skip-forward', t.ctlNext); };

  function drawBar() {
    const b = $('rbar'), t = T(), on = holder !== undefined && H.card(), was = b.className; b.className = 'rbar' + (on ? '' : ' hidden') + (mine ? ' mine' : '');
    document.querySelector('.wrap').classList.toggle('hasbar', !!on); if (!on) return was !== b.className;
    b.innerHTML = mine ? `<button type="button" class="rname" data-act="open" aria-label="${esc(t.remoteOpen)}">${icon('remote')}<span class="rlong">${esc(t.remote)}</span>${icon('caret-up')}</button>`
        + (!v ? '' : v.music ? music() : btn('mark', icon('hand') + `<span>${esc(t.markShort)}</span>`, 'rmark'))
      : `<span class="rname">${icon('remote')}<span class="rlong">${esc(holder ? t.remoteHas(holder.name) : t.remoteFree)}</span>${holder ? `<span class="rwho" aria-hidden="true">${esc(holder.name)}</span>` : ''}</span>` + btn('ask', `<span>${esc(asked ? t.remoteAsked : t.remoteAsk)}</span>`, 'cy rwant', asked ? 'disabled' : '');
    return was !== b.className;
  }
  const head = title => `<div class="rhead">${screen === 'main' ? '' : btn('main', icon('caret-left'), 'rback', `aria-label="${esc(T().remoteOpen)}"`)}<h2 id="rTitle">${esc(title)}</h2>${screen === 'main' ? `<span class="pill ok">● ${esc(T().remoteYours)}</span>` : ''}</div>`;
  const tile = (act, ic, on, can, label, sub) => `<button type="button" class="rtile ${on ? 'on' : ''}" data-act="${act}" aria-pressed="${on}" ${can && H.connected() ? '' : 'disabled'}>${icon(ic)}<span><b>${esc(label)}</b><small>${esc(sub)}</small></span></button>`;
  function drawMain() {
    const t = T();
    return `<div class="rmain"><div class="rleft">${head(t.remote)}<div class="rnow"><small>${v.n} / ${v.total}</small><b>${esc(v.n ? t.songN(v.n) : t.waitingFirst)}</b><p>${esc(t.remoteHidden)}</p></div>
      ${v.music ? `<div class="rmusic">${music()}</div>` : ''}${v.mark ? btn('mark', icon('hand') + ' ' + esc(t.markSong), 'big rbig') : ''}
      ${v.mark && v.n ? btn('undo', icon('undo') + ' ' + esc(t.undo), 'rundo') : ''}${v.music ? '' : `<p class="mut rnote">${esc(t.markNoExt)}</p>`}</div>
      <div class="rright"><label class="lbl">${esc(t.remoteBig)}</label><div class="rtiles">
      ${tile('lyrics', 'quotes', v.lyrics, v.lyrics || v.hasLyrics, v.lyrics ? t.lyricsOff : t.lyricsOn, t.lyricsAll)}
      ${tile('karaoke', 'mic', v.karaoke, v.karaoke || v.hasKaraoke, v.karaoke ? t.karaokeOff : t.karaokeOn, v.karaoke || v.hasKaraoke ? t.karaokeStops : t.karaokeNone)}</div>
      <div class="rfoot">${v.offer ? `<p class="mut">${esc(t.remoteWaiting(v.offer.name))}</p>` : ''}${btn('pass', esc(t.remotePass), 'cy')}<button type="button" class="btn big" data-act="close">${esc(t.backToCard)}</button></div></div></div>`;
  }
  const drawPass = () => { const t = T();
    return head(t.remoteTo) + `<p class="rtext">${esc(t.remoteKeeps)}</p>` + (v.players.length ? `<ul class="rlist">${v.players.map(p => `<li><span><b>${esc(p.name)}</b> <small>#${p.card}</small></span>${btn('to', esc(t.remotePassOne), 'cy', `data-card="${p.card}" aria-label="${esc(t.remotePassOne + ' ' + p.name)}"`)}</li>`).join('')}</ul>` : `<p class="mut">${esc(t.remoteNobody)}</p>`)
      + `<div class="rfoot">${btn('main', esc(t.remoteKeep), 'cy')}</div>`; };
  const drawMark = () => { const t = T(); return head(t.whatPlays) + `<input type="text" id="rFind" placeholder="${esc(t.find)}" aria-label="${esc(t.find)}" autocomplete="off"><div class="rsongs" id="rSongs"></div><div class="rconf hidden" id="rConf" role="status"></div>`; };
  function drawSongs() {
    const box = $('rSongs'); if (!box) return; const q = norm($('rFind').value.trim());
    box.innerHTML = songs ? songs.map((s, i) => [s, i]).filter(([s]) => !q || norm(s[0] + ' ' + s[1]).includes(q)).sort((a, b) => norm(a[0][0]).localeCompare(norm(b[0][0])))
      .map(([s, i]) => `<button type="button" class="rsong ${i === pick ? 'on' : ''}" data-song="${i}"><b>${esc(s[0])}</b><small>${esc(s[1])}</small></button>`).join('') : '';
    const c = $('rConf'), t = T(); c.classList.toggle('hidden', pick === null);
    if (pick !== null) c.innerHTML = `<p>${esc(t.markAsk(songs[pick][0], songs[pick][1]))}</p><div class="row">${btn('unpick', esc(t.no), 'cy')}${btn('yes', esc(t.markYes), 'big')}</div>`;
  }
  function drawScreen() {
    const r = $('remote'), on = !!(mine && v && screen); r.classList.toggle('on', on); document.querySelector('.wrap').inert = on; $('callbar').inert = on;
    if (!on) { r.innerHTML = ''; return; }
    if (screen === 'mark' && $('rFind')) { drawSongs(); return; }   // the search box keeps its text and the keyboard
    const at = document.activeElement && r.contains(document.activeElement) && document.activeElement.dataset.act;
    r.innerHTML = `<div class="rin">${screen === 'mark' ? drawMark() : screen === 'pass' ? drawPass() : drawMain()}</div>`; if (screen === 'mark') { $('rFind').oninput = drawSongs; drawSongs(); }
    if (at) { const e = r.querySelector(`[data-act="${at}"]`); if (e) e.focus({ preventScroll: true }); }
  }
  // someone passes it to me, or asks me for it
  function drawAsk() {
    const b = $('rask'), t = T(), a = mine && v && v.ask && v.ask.card !== closedAsk ? v.ask : null, on = !!H.card() && (offer !== null && !mine || !!a); b.classList.toggle('on', on); if (!on) { b.innerHTML = ''; return; }
    const say = (title, text, yes, no) => { b.innerHTML = `<section role="alertdialog" aria-labelledby="rAskT" aria-describedby="rAskP"><i>${icon('remote')}</i><div><h2 id="rAskT">${esc(title)}</h2><p id="rAskP">${esc(text)}</p></div><div class="bbtns">${yes}${no}</div></section>`; };
    if (a) say(t.remoteAsks(a.name), t.remoteAsksText, btn('give', esc(t.remoteGive), 'big'), btn('deny', esc(t.notNow), 'cy'));
    else say(offer ? t.remoteOffer(offer) : t.remoteOfferHost, t.remoteOfferText, btn('take', esc(t.remoteTake), 'big'), btn('decline', esc(t.notNow), 'cy'));
  }
  function draw() { if (!H) return; const moved = drawBar(); drawScreen(); drawAsk(); if (moved) H.resize(); }

  function act(e) {
    const s = e.target.closest('[data-song]'); if (s) { pick = +s.dataset.song; drawSongs(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
    if (a === 'open' || a === 'main') screen = 'main'; else if (a === 'close') screen = null; else if (a === 'pass') screen = 'pass';
    else if (a === 'mark') { screen = 'mark'; pick = null; songs = null; send('songs'); }
    else if (a === 'unpick') { pick = null; drawSongs(); return; } else if (a === 'yes') { send('mark', { i: pick }); pick = null; screen = 'main'; }
    else if (a === 'to') { send('pass', { to: +b.dataset.card }); screen = 'main'; }
    else if (a === 'ask') { asked = true; send('ask'); }
    else if (a === 'take' || a === 'decline') { offer = null; send(a); }
    else if (a === 'give' || a === 'deny') { closedAsk = v.ask ? v.ask.card : 0; send(a); }
    else send(a);
    if (a === 'toggle') v.playing = !v.playing;   // at once; the host's view puts it right
    draw();
  }

  window.REMOTE = {
    init(h) { H = h; ['rbar', 'remote', 'rask'].forEach(id => { $(id).onclick = act; }); addEventListener('keydown', e => { if (e.key === 'Escape' && screen) { screen = screen === 'main' ? null : 'main'; draw(); } }); },
    // after every state of the game: who has it now (undefined when the game has no remote: a manual one)
    state(now) {
      const was = mine; holder = now; mine = !!(now && H.card() && now.card === H.card().no);
      if (mine !== was) { screen = null; v = mine ? v : null; asked = false; offer = null; closedAsk = 0; if (mine) toast(() => T().remoteNow, 4000, 'remote'); else if (H.connected()) toast(() => T().remoteGone, 4000, 'remote'); }
      draw();
    },
    message(m) {
      if (m.t === 'remote') { v = m; if (!m.ask) closedAsk = 0; }
      else if (m.t === 'offer') offer = typeof m.from === 'string' ? m.from : null;
      else if (m.t === 'asked') { asked = false; toast(() => T().remoteDenied, 4000, 'remote'); }
      else if (m.t === 'songs') songs = Array.isArray(m.list) ? m.list : [];
      else if (m.t === 'marked') toast(() => m.ok ? T().markDone : T().markTwice, 3000, 'hand');
      draw();
    },
    shown: () => holder !== undefined, lost() { asked = false; offer = null; draw(); }, draw,
    end() { holder = undefined; mine = false; v = null; screen = null; asked = false; offer = null; draw(); }
  };
})();
