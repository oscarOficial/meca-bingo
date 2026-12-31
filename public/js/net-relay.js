// Relay route (js/net.js): our server passes messages between the host and the phones that can't reach it directly.
// WebSocket to /api/room (src/rooms.js, where the frames are explained). The game still runs in the host's browser.
(function (G) {
  const { log } = G.NET, NO_HOST = 4004, TAKEN = 4009;
  const READY_MS = 8000, PING_MS = 45000, PONG_MS = 6000;

  // one socket, until it goes down (onDown, once): "ready" from the server opens it, and a ping keeps it
  // from being dropped as idle and tells when the phone has silently lost the network (also checked as soon as it is unlocked)
  function socket(code, as, { hello, onReady, onFrame, onDown }) {
    let ws, ready = false, over = false, ping = 0, wait = 0;
    const beat = () => { if (ready && (as === 'host' || !document.hidden) && ws.readyState === 1) { ws.send('ping'); expect(PONG_MS, 'pong'); } };
    const end = () => { over = true; clearInterval(ping); clearTimeout(wait); document.removeEventListener('visibilitychange', beat); try { ws.close(); } catch (e) {} };
    const down = (why, code) => {
      if (over) return; end();
      log('relay ' + as + ' down: ' + why); onDown(code);
    };
    const expect = (ms, what) => { clearTimeout(wait); wait = setTimeout(() => down('no ' + what, 'no ' + what), ms); };
    try { ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/room?r=' + encodeURIComponent(code) + '&as=' + as); }
    catch (e) { setTimeout(() => down(e.name)); return { send() {}, close: end }; }
    expect(READY_MS, 'answer');
    ws.onopen = () => { if (hello) ws.send(hello); };
    ws.onmessage = e => {
      if (e.data === 'pong') { clearTimeout(wait); return; }
      if (e.data === 'gone') { down('the host left', NO_HOST); return; }
      if (e.data !== 'ready') { onFrame(e.data); return; }
      clearTimeout(wait); log('relay ' + as + ' ready');
      ready = true; ping = setInterval(beat, PING_MS); document.addEventListener('visibilitychange', beat);
      onReady();
    };
    ws.onclose = e => down('closed ' + e.code, e.code);   // the server's reasons: CLOSE in src/rooms.js; 1006 never got there
    return { send: d => { if (ws.readyState === 1) ws.send(d); }, close: end };
  }
  const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  // growing waits. seen: not while the page is hidden, a phone forgotten in a pocket must not use up the server's daily allowance
  const later = (fn, n, seen) => {
    let off = false;
    const go = () => { if (off) return; if (seen && document.hidden) document.addEventListener('visibilitychange', go, { once: true }); else fn(); };
    const tm = setTimeout(go, Math.min(60000, 2000 * 2 ** n) * (0.8 + Math.random() * 0.4));
    return () => { off = true; clearTimeout(tm); };
  };

  function host(code, { key, onMessage, onStatus, onPeerLeft }) {
    const ids = new Set(); let s, closed = false, tries = 0, stop = () => {};
    const send = (id, d) => s.send(id + '\n' + JSON.stringify(d));
    const left = id => { if (ids.delete(id)) onPeerLeft(id); };
    const start = () => {
      s = socket(code, 'host', { hello: key,
        onReady() { tries = 0; onStatus('open'); },
        onFrame(f) {
          if (f[0] === '-') { left(f.slice(1)); return; }
          const cut = f.indexOf('\n'), id = f.slice(0, cut), m = parse(f.slice(cut + 1)); if (cut < 1 || !m) return;
          ids.add(id); onMessage(id, m, d => send(id, d), true);
        },
        onDown(why) { [...ids].forEach(left); onStatus('lost'); if (!closed) stop = later(start, why === TAKEN ? 5 : tries++); } });
    };
    start();
    return { send, broadcast: d => { if (ids.size) send('*', d); }, close: () => { closed = true; stop(); s.close(); } };
  }

  // two tries to get in, then it says so and waits for the player; once in, it keeps coming back
  function join(code, { onMessage, onStatus }) {
    let s, closed = false, tries = 0, been = false, stop = () => {};
    const start = () => {
      s = socket(code, 'player', {
        onReady() { tries = 0; been = true; onStatus('open'); },
        onFrame(f) { const m = parse(f); if (m) onMessage(m); },
        onDown(why) {
          if (closed) return;
          if (why === NO_HOST) log('relay: the host is not there');
          if (been) onStatus('lost'); else if (tries >= 1) { onStatus('failed', why); return; }
          stop = later(start, tries++, true);
        } });
    };
    start();
    return { send: d => s.send(JSON.stringify(d)), close: () => { closed = true; stop(); s.close(); } };
  }

  G.NET.routes.relay = { host, join };
})(window);
