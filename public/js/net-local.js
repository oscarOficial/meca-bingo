// Local route (js/net.js): host and players are tabs of the same browser, over a BroadcastChannel. For testing, ?net=local.
// Its "local-relay" stands in for our server when a player asks for it, and NET.fake() lets the UX check fake each status.
(function (G) {
  const { log } = G.NET, PREFIX = 'mecabingo-';

  function host(code, { onMessage, onStatus }) {
    const conns = new Map();   // player id -> send function
    const bc = new BroadcastChannel(PREFIX + code);
    log('local: BroadcastChannel ' + PREFIX + code + ' (host)');
    bc.onmessage = e => {
      const m = e.data; if (!m || m.to !== 'host') return;
      if (m.blocked) { onStatus('blocked'); return; }
      if (!conns.has(m.from)) conns.set(m.from, d => bc.postMessage({ to: m.from, data: d }));
      onMessage(m.from, m.data, conns.get(m.from), m.from[0] === 'r');
    };
    setTimeout(() => onStatus('open'), 0);
    return { broadcast: d => bc.postMessage({ to: '*', data: d }), send: (id, d) => conns.get(id) && conns.get(id)(d), close: () => { log('local: close'); bc.close(); } };
  }

  const join = relay => (code, { onMessage, onStatus }) => {
    const me = (relay ? 'r' : 'p') + Math.random().toString(36).slice(2, 8);
    const bc = new BroadcastChannel(PREFIX + code);
    log('local: BroadcastChannel ' + PREFIX + code + ' (player ' + me + ')');
    bc.onmessage = e => { const m = e.data; if (m && (m.to === me || m.to === '*')) onMessage(m.data); };
    setTimeout(() => onStatus('open'), relay ? 400 : 50);
    G.NET.fake = s => { onStatus(s); if (s === 'blocked') bc.postMessage({ to: 'host', from: me, blocked: true }); };
    return { send: d => bc.postMessage({ to: 'host', from: me, data: d }), close: () => { log('local: close'); bc.close(); } };
  };

  G.NET.routes.local = { host, join: join(false) };
  G.NET.routes['local-relay'] = { join: join(true) };
})(window);
