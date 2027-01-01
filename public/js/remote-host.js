// Host side of the remote: one player runs the music, the lyrics and the karaoke of this screen from their phone (js/remote-play.js).
// This page decides everything: who has it, and whether an order comes from them. Phones only ask, and never get the title of the song.
// Only in automatic mode: in a manual game the host plays the music somewhere else, so there is nothing to run from here.
// A phone is known to the others by its card number, never by its device id, which would let them pass for it.
(function () {
  const { $, icon, esc, toast } = FX, GONE_MS = 60000;
  let H = null, lines = new Map(), offer = null, ask = null, sent = '', goneT = 0;   // lines: device -> { cid, reply }; offer, ask: devices
  const T = () => I18N.get(document.documentElement.lang), S = () => H.state();
  const available = () => S().mode === 'auto';
  const player = dev => dev && S().players && S().players[dev];
  const tell = (dev, m) => { const l = lines.get(dev); if (l) l.reply(m); };
  const seen = dev => { const p = player(dev); return p ? { card: p.card + 1, name: p.name } : null; };
  const byCard = no => Object.keys(S().players).find(d => S().players[d].card + 1 === +no);

  // what only the one who has it needs to draw the remote
  function view() {
    const s = S(), at = H.controls();
    return { t: 'remote', ...at, n: s.played.length, total: s.playlist.tracks.length, lyrics: LYRICS.isOpen(), hasLyrics: LYRICS.has(), karaoke: KARAOKE.isOpen(), hasKaraoke: KARAOKE.can(),
      ask: seen(ask), offer: seen(offer), players: Object.keys(s.players).filter(d => d !== s.remote && lines.has(d)).map(seen) };
  }
  function sync() {
    if (S().phase !== 'game' || !available() || !S().remote) return;
    const m = view(), key = JSON.stringify(m); if (key === sent || !lines.has(S().remote)) return;
    sent = key; tell(S().remote, m);
  }
  setInterval(() => { if (H) sync(); }, 500);   // play/pause, the lyrics and the karaoke also change from here or from the player's tab

  function changed() { sent = ''; H.changed(); draw(); sync(); }
  function endOffer() { if (offer) tell(offer, { t: 'offer', from: null }); offer = null; }
  function endAsk(no) { if (ask && no) tell(ask, { t: 'asked', ok: false }); ask = null; }
  function setHolder(dev) {
    endOffer(); if (ask !== dev) endAsk(true); ask = null; clearTimeout(goneT);
    S().remote = dev || null; changed();
    if (dev) toast(() => T().remoteHost(player(dev).name), 5000, 'remote');
  }
  // from: who offers it, for the phone's dialog; from this screen, nobody
  function offerTo(dev, from) {
    if (!available() || !player(dev) || dev === S().remote || !lines.has(dev)) return;
    if (ask === dev) { setHolder(dev); return; }   // they already said they want it
    endOffer(); offer = dev; tell(dev, { t: 'offer', from: from || '' }); draw(); sync();
  }
  // no signal from its phone for a while: free again, so the others aren't left without it
  function watchGone() {
    clearTimeout(goneT);
    if (S().remote && !lines.has(S().remote)) goneT = setTimeout(() => { if (S().phase === 'game' && S().remote && !lines.has(S().remote)) setHolder(null); }, GONE_MS);
  }

  function order(dev, m, reply) {
    if (!available()) return;
    const s = S(), mine = s.remote === dev;
    if (m.do === 'ask') { if (!mine) { endAsk(true); ask = dev; draw(); sync(); } return; }
    if (m.do === 'take') { if (offer === dev) setHolder(dev); return; }
    if (m.do === 'decline') { if (offer === dev) { offer = null; draw(); sync(); } return; }
    if (!mine) return;
    if (m.do === 'pass') offerTo(byCard(m.to), player(dev).name);
    else if (m.do === 'give') { if (ask) setHolder(ask); }
    else if (m.do === 'deny') { endAsk(true); draw(); }
    else if (m.do === 'songs') reply({ t: 'songs', list: s.playlist.tracks.map(x => [x.title, x.artist || '']) });
    else if (m.do === 'mark') { const i = +m.i, ok = Number.isInteger(i) && !!s.playlist.tracks[i] && !s.played.includes(i); if (ok) { KARAOKE.close(); LYRICS.close(true); H.mark(i); } reply({ t: 'marked', ok }); }
    else if (m.do === 'undo') { if (s.played.length) H.undo(); }
    else if (['prev', 'toggle', 'next'].includes(m.do)) { if (H.controls().music) { KARAOKE.close(); if (m.do !== 'toggle') LYRICS.close(true); H.control(m.do); } }
    else if (m.do === 'lyrics') { if (LYRICS.isOpen()) LYRICS.close(true); else { KARAOKE.close(); LYRICS.open(); } }
    else if (m.do === 'karaoke') { if (KARAOKE.isOpen()) KARAOKE.close(); else if (KARAOKE.can()) { LYRICS.close(true); KARAOKE.open(); } }
    sync();
  }

  // the box next to the players: who has it, who asks for it, and how to give it or take it back
  function draw() {
    const box = $('remoteBox'), s = S(), on = s.phase === 'game' && available() && Object.keys(s.players || {}).length > 0; box.classList.toggle('hidden', !on); if (!on) return;
    const t = T(), has = player(s.remote), asks = player(ask), waits = player(offer), btn = (act, text, cls) => `<button class="btn ${cls || ''}" type="button" data-act="${act}">${esc(text)}</button>`;
    const say = (title, text, btns) => { box.innerHTML = `<b>${icon('remote')} ${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}${btns ? `<div class="row">${btns}</div>` : ''}`; };
    if (asks) say(t.remoteAsks(asks.name), has ? t.remoteHost(has.name) : '', btn('give', t.remoteGive, 'cy') + btn('deny', t.notNow));
    else if (waits) say(t.remoteWaiting(waits.name), has ? t.remoteHost(has.name) : '', btn('cancel', t.cancel));
    else if (has) say(t.remoteHost(has.name), t.remoteHostHint, btn('back', t.remoteBack));
    else say(t.remoteHostFree, t.remoteHostFreeHint);
  }

  window.REMOTE = {
    init(h) {
      H = h;
      $('remoteBox').onclick = e => {
        const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
        if (a === 'give' && ask) setHolder(ask); else if (a === 'deny') { endAsk(true); draw(); sync(); } else if (a === 'cancel') { endOffer(); draw(); sync(); } else if (a === 'back') setHolder(null);
      };
      $('chips').onclick = e => { const b = e.target.closest('[data-card]'); if (b) offerTo(byCard(b.dataset.card)); };
    },
    start() { lines = new Map(); offer = ask = null; sent = ''; watchGone(); draw(); },
    joined(dev, cid, reply) { lines.set(dev, { cid, reply }); sent = ''; watchGone(); draw(); sync(); if (offer === dev) tell(dev, { t: 'offer', from: '' }); },
    left(cid) { for (const [dev, l] of lines) if (l.cid === cid) { lines.delete(dev); if (offer === dev) offer = null; if (ask === dev) ask = null; } watchGone(); draw(); },
    available, holder: () => seen(S().remote), order, draw
  };
})();
