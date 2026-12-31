// Connection between the host's browser and the players' phones: the only one host.js and play.js talk to.
// Underneath there are three routes with the same shape (they add themselves to NET.routes):
//   direct (net-direct.js)  PeerJS: phone ↔ host over WebRTC. What everybody tries first.
//   relay  (net-relay.js)   our server passes the messages on over WebSocket, for phones the direct route can't connect.
//   local  (net-local.js)   tabs of one browser, for testing: ?net=local on both URLs. ?net=relay on the player's skips direct.
// A route: host(code, { key, onMessage(id, message, reply, relayed), onStatus(status, detail), onPeerLeft(id) }) → { broadcast, send, close }
//          join(code, { onMessage(message), onStatus(status, detail) }) → { send, close }
// The connection lifecycle goes to the console as [mb-net] lines; ?debug=1 adds PeerJS detail
// and the type of each message received. Never payloads, names or ICE addresses.
(function (G) {
  const params = new URLSearchParams(location.search), ONLY = params.get('net');
  const DEBUG = params.get('debug') === '1';
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  const stamp = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3); };
  const log = (...a) => console.info('[mb-net]', stamp(), ...a);
  const warn = (...a) => console.warn('[mb-net]', stamp(), ...a);
  const dlog = (...a) => { if (DEBUG) log(...a); };
  const routes = {};

  // Host: every route open at once; a player is a connection id, whichever route brought it.
  // onMessage(id, message, reply, relayed: through our server). Statuses: the main route's open / error / blocked, and relay-open / relay-lost.
  // key: made up by the host's browser for this game, so only it can take its room back on our server
  function hostRoom(code, { key, onMessage, onStatus, onPeerLeft }) {
    const names = ONLY === 'local' ? ['local'] : ['direct', 'relay'];
    const open = names.map((name, i) => {
      const own = id => name + ':' + id;
      return [name, routes[name].host(code, { key,
        onMessage: (id, m, reply, relayed) => { dlog('recv ' + (m && m.t) + ' from ' + own(id)); onMessage(own(id), m, reply, !!relayed); },
        onStatus: (s, detail) => { if (!i) onStatus(s, detail); else if (s === 'open' || s === 'lost') onStatus(name + '-' + s); },
        onPeerLeft: id => onPeerLeft && onPeerLeft(own(id)) })];
    });
    return {
      broadcast: d => open.forEach(([, r]) => r.broadcast(d)),
      send: (id, d) => { const cut = id.indexOf(':'), r = open.find(([n]) => n === id.slice(0, cut)); if (r) r[1].send(id.slice(cut + 1), d); },
      close: () => open.forEach(([, r]) => r.close())
    };
  }

  // Player: one route at a time. retry() starts the direct one again; relay() leaves it for our server.
  // Statuses: open, lost, notfound, error, blocked (this phone can't reach the host directly) and failed (nor through our server).
  function joinRoom(code, { relay, onMessage, onStatus }) {
    let route = null, name = '', turn = 0;
    const use = next => {
      if (route) route.close();
      const mine = ++turn; name = next; log('player: room ' + code + ', ' + next + ' route');   // a closed route may still have events on their way
      route = routes[next].join(code, {
        onMessage: m => { if (mine === turn) { dlog('recv ' + (m && m.t)); onMessage(m); } },
        onStatus: (s, detail) => { if (mine === turn) onStatus(s, detail); } });
    };
    const main = ONLY === 'local' ? 'local' : 'direct', far = ONLY === 'local' ? 'local-relay' : 'relay';
    use(relay || ONLY === 'relay' ? far : main);
    return {
      send: d => route.send(d),
      close: () => { turn++; route.close(); },
      retry: () => use(main),
      relay: () => use(far),
      get relayed() { return name.endsWith('relay'); }
    };
  }

  G.NET = { hostRoom, joinRoom, routes, log, warn, debug: DEBUG };
})(window);
