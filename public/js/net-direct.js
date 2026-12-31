// Direct route (js/net.js): PeerJS, phone ↔ host over WebRTC. Its public server only introduces the two browsers.
(function (G) {
  const { log, warn, debug } = G.NET, PREFIX = 'mecabingo-';
  const peerOpts = () => ({ debug: debug ? 2 : 0 });
  const SIGNAL_DOWN = ['network', 'server-error', 'socket-error', 'socket-closed', 'ssl-unavailable'];

  // ICE states and a count of local candidate types; the candidate string itself holds IPs.
  // addEventListener only: PeerJS uses the on* properties.
  // onBlocked, at most once and only before open: ICE failed, dropped before ever connecting, or not
  // open 15 s after the other side's offer/answer arrived. A wrong code or offline host never
  // answers: not blocked. A drop after open is a lost connection, not a blocked one.
  function watchIce(c, onBlocked) {
    let done = false, up = false, tm = 0;
    const blocked = () => { if (!done) { done = true; clearTimeout(tm); onBlocked(); } };
    c.on('open', () => { done = true; clearTimeout(tm); }); c.on('close', () => { done = true; clearTimeout(tm); });
    const pc = c.peerConnection; if (!pc) return;
    const n = { host: 0, srflx: 0, relay: 0, prflx: 0 };
    pc.addEventListener('icecandidate', e => { const t = e.candidate && / typ (\w+)/.exec(e.candidate.candidate || ''); if (t) n[t[1]] = (n[t[1]] || 0) + 1; });
    pc.addEventListener('iceconnectionstatechange', () => {
      log('ice ' + c.connectionId + ': ' + pc.iceConnectionState);
      if (pc.iceConnectionState === 'failed') log('ice failed: no direct route (likely strict NAT / different networks)');
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') up = true;
      if (st === 'failed' || (st === 'disconnected' && !up)) blocked();
    });
    pc.addEventListener('signalingstatechange', () => { if (pc.remoteDescription && !tm && !up) tm = setTimeout(blocked, 15000); });
    pc.addEventListener('icegatheringstatechange', () => {
      log('ice gathering: ' + pc.iceGatheringState);
      if (pc.iceGatheringState === 'complete') log('candidates: host ' + n.host + ', srflx ' + n.srflx + ', relay ' + n.relay + (n.prflx ? ', prflx ' + n.prflx : ''));
    });
  }

  // A hung first request to the signalling server otherwise leaves the console silent. onDown: no answer in 15 s
  function watchSignal(peer, onDown) {
    const host = (peer.options && peer.options.host) || '?';
    log('connecting to signalling server ' + host);
    const timers = [5, 15].map(s => setTimeout(() => {
      warn('still waiting for signalling server ' + host + ' after ' + s + 's: it is likely unreachable from this network (firewall, ad blocker, captive portal) or down');
      if (s === 15 && onDown) onDown();
    }, s * 1000));
    const clear = () => timers.forEach(clearTimeout);
    peer.on('open', clear); peer.on('error', clear); peer.on('close', clear);
  }

  // ---------- host side ----------
  function host(code, { onMessage, onStatus, onPeerLeft }) {
    const conns = new Map();   // connection id -> send function
    const opened = new Set();  // player peer ids that have connected: their reconnects aren't blocked
    let closed = false, peer;
    const start = why => {
      if (closed) return;
      log('host: room ' + code + ', peer id ' + PREFIX + code.toLowerCase() + (why ? ' (restart after ' + why + ')' : ''));
      peer = new Peer(PREFIX + code.toLowerCase(), peerOpts());
      watchSignal(peer);
      peer.on('open', id => { log('signalling server open, id ' + id); onStatus('open'); });
      peer.on('connection', c => {
        log('incoming connection ' + c.connectionId + ' from ' + c.peer);
        watchIce(c, () => { if (!opened.has(c.peer)) onStatus('blocked'); });
        c.on('open', () => { log('conn ' + c.connectionId + ' open'); opened.add(c.peer); conns.set(c.connectionId, d => { try { c.send(d); } catch (e) {} }); });
        c.on('data', d => onMessage(c.connectionId, d, conns.get(c.connectionId) || (x => c.send(x))));
        c.on('close', () => { log('conn ' + c.connectionId + ' close'); conns.delete(c.connectionId); onPeerLeft(c.connectionId); });
        c.on('error', e => log('conn ' + c.connectionId + ' error ' + e.type, e.message));
      });
      peer.on('disconnected', () => {
        log('signalling server disconnected' + (closed ? '' : ', reconnecting in 1.5s'));
        if (!closed) setTimeout(() => { if (peer && !peer.destroyed) { log('reconnect'); peer.reconnect(); } }, 1500);
      });
      peer.on('close', () => log('peer close'));
      peer.on('error', e => {
        // after a reload the old id can still be taken for a few seconds
        const restart = e.type === 'unavailable-id' || e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error';
        log('error ' + e.type, e.message, restart ? '(restart in 3s)' : '(no restart)');
        onStatus('error', e.type);
        if (restart) {
          try { peer.destroy(); } catch (x) {}
          setTimeout(() => start(e.type), 3000);
        }
      });
    };
    start();
    return {
      broadcast: d => conns.forEach(send => send(d)),
      send: (id, d) => conns.get(id) && conns.get(id)(d),
      close: () => { closed = true; try { peer.destroy(); } catch (e) {} }
    };
  }

  // ---------- player side ----------
  function join(code, { onMessage, onStatus }) {
    let send = () => {}, closed = false, peer, conn, retry = 0, everOpen = false;
    let down = 0, again = 0;   // failures in a row to reach the signalling server; the timer of the next attempt
    const later = ms => { clearTimeout(again); again = setTimeout(connect, ms); };
    function connect() {
      if (closed) return;
      if (!peer || peer.destroyed) {
        peer = new Peer(peerOpts());
        watchSignal(peer, () => onStatus('blocked'));
        peer.on('open', id => { log('signalling server open, id ' + id); down = 0; connect(); });
        peer.on('disconnected', () => log('signalling server disconnected'));
        peer.on('error', e => {
          onStatus(e.type === 'peer-unavailable' ? (everOpen ? 'lost' : 'notfound') : 'error', e.type);
          // no WebRTC in this browser, or no way to be introduced to the host: as stuck as a blocked connection
          if (e.type === 'browser-incompatible' || (SIGNAL_DOWN.includes(e.type) && ++down >= 2)) onStatus('blocked');
          const wait = Math.min(10000, 2000 + 1000 * retry++);
          log('error ' + e.type, e.message, '(retry in ' + wait / 1000 + 's)');
          later(wait);
        });
        return;
      }
      if (peer.disconnected) { log('reconnect'); peer.reconnect(); return; }
      log('connecting to ' + PREFIX + code.toLowerCase());
      const c = conn = peer.connect(PREFIX + code.toLowerCase(), { reliable: true });
      // also when reconnecting: a phone that left the Wi-Fi in the middle of a game needs the same help
      watchIce(c, () => onStatus('blocked'));
      c.on('open', () => { log('conn ' + c.connectionId + ' open'); retry = 0; everOpen = true; send = d => conn.send(d); onStatus('open'); });
      c.on('data', onMessage);
      c.on('close', () => { log('conn ' + c.connectionId + ' close, retry in 2s'); send = () => {}; onStatus('lost'); later(2000); });
      c.on('error', e => log('conn ' + c.connectionId + ' error ' + e.type, e.message));
    }
    connect();
    return { send: d => send(d), close: () => { closed = true; clearTimeout(again); try { peer.destroy(); } catch (e) {} } };
  }

  G.NET.routes.direct = { host, join };
})(window);
