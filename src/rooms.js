// Fallback route for phones that can't reach the host directly (WebRTC blocked): one Durable Object per game
// code passes messages between the host's browser and those phones over WebSocket. It knows nothing about
// bingo, the game still runs in the host's browser, and nothing is stored or logged. Client: public/js/net-relay.js.
//
// Frames (text). The host first sends its key, then "<player>\n<message>" ("*" = every player here), and gets
// "<player>\n<message>" and "-<player>" when one leaves. A player sends and gets bare messages.
// Both sides get "ready" once they are in, and players "gone" when the host leaves; "ping" is answered "pong" without waking the object.
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 40;   // the game allows 30; the rest is for phones back before their old socket closed
const MAX_LENGTH = { host: 65536, player: 4096 };   // characters per message (a card is about 3000)
const MAX_RATE = { host: 300, player: 30 }, RATE_MS = 10000;
const CLOSE = { badCode: 4000, full: 4003, noHost: 4004, tooMuch: 4008, taken: 4009, replaced: 4010, origin: 4403, off: 4503 };   // 4004 and 4009 also in net-relay.js

// a browser hides the status of a WebSocket that fails to open, so refusals open it and close it with their reason
function refuse(code) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept(); server.close(code);
  return new Response(null, { status: 101, webSocket: client });
}

// GET /api/room?r=<code>&as=host|player, WebSocket only and only from our own pages
export function handleRoom(request, env, url) {
  const code = (url.searchParams.get('r') || '').toUpperCase();
  if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('WebSocket only', { status: 426, headers: { upgrade: 'websocket' } });
  if (!/^[A-Z0-9]{5}$/.test(code)) return refuse(CLOSE.badCode);
  let from = ''; try { from = new URL(request.headers.get('origin')).host; } catch (e) {}
  if (from !== url.host) return refuse(CLOSE.origin);
  if (!env.ROOMS) return refuse(CLOSE.off);
  return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.rate = new WeakMap();
  }
  // what a socket is survives hibernation in its attachment: { key } for the host (once it gave it), { id } for a player
  info(ws) { return ws.deserializeAttachment() || {}; }
  open(tag, but) { return this.ctx.getWebSockets(tag).filter(ws => ws !== but && ws.readyState === WebSocket.OPEN); }
  host(but) { return this.open('host', but).find(ws => this.info(ws).key); }

  fetch(request) {
    const [client, server] = Object.values(new WebSocketPair());
    if (new URL(request.url).searchParams.get('as') === 'host') this.ctx.acceptWebSocket(server, ['host']);
    else {
      const refused = !this.host() ? CLOSE.noHost : this.open('player').length >= MAX_PLAYERS ? CLOSE.full : 0;
      if (refused) return refuse(refused);
      const id = crypto.randomUUID().slice(0, 8);
      this.ctx.acceptWebSocket(server, ['player', id]); server.serializeAttachment({ id }); server.send('ready');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, msg) {
    const { key, id } = this.info(ws), who = id ? 'player' : 'host';
    if (typeof msg !== 'string' || msg.length > MAX_LENGTH[who] || this.tooFast(ws, MAX_RATE[who])) return ws.close(CLOSE.tooMuch);
    if (id) { const h = this.host(); return h ? h.send(id + '\n' + msg) : ws.close(CLOSE.noHost); }
    if (!key) return this.hostIn(ws, msg);
    const cut = msg.indexOf('\n'); if (cut < 1) return;
    const to = msg.slice(0, cut), text = msg.slice(cut + 1);
    for (const p of this.open(to === '*' ? 'player' : to)) if (this.info(p).id) p.send(text);
  }
  // the key is made up by the host's browser: a reloaded host takes its room back, nobody else can
  hostIn(ws, key) {
    if (!/^[\w-]{16,64}$/.test(key)) return ws.close(CLOSE.taken);
    const old = this.host(ws);
    if (old && this.info(old).key !== key) return ws.close(CLOSE.taken);
    if (old) { this.dropPlayers(); old.close(CLOSE.replaced); }
    ws.serializeAttachment({ key }); ws.send('ready');
  }
  // without their host the players come back by themselves, and join again. "gone" because browsers can take seconds to report a close
  dropPlayers() { for (const p of this.open('player')) { p.send('gone'); p.close(CLOSE.noHost); } }

  webSocketClose(ws) {
    try { ws.close(); } catch (e) {}   // answer the closing, or the other side waits seconds for it
    const { key, id } = this.info(ws), h = this.host(ws);
    if (id && h) h.send('-' + id);
    if (key && !h) this.dropPlayers();
  }
  webSocketError(ws) { this.webSocketClose(ws); }

  tooFast(ws, max) {
    const now = Date.now(), r = this.rate.get(ws);
    if (!r || now - r.since > RATE_MS) { this.rate.set(ws, { since: now, n: 1 }); return false; }
    return ++r.n > max;
  }
}
