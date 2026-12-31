// Cloudflare Worker: serves the static app from /public, the playlist importer, the lyrics API and the fallback connection.
// Domains come from site.config.json (canonical address, extra domains, redirects).
import { handlePlaylist, handleVideos } from './playlist.js';
import { handleLyrics } from './lyrics.js';
import { handleEvent, handleStats } from './stats.js';
import { handleRoom, GameRoom } from './rooms.js';
import SITE from '../site.config.json';
import TEXTS from '../site/landing.i18n.json';
import OCCASIONS from '../site/occasions/occasions.json';   // occasion pages: id -> URL slug per language
import PLAYLISTS from '../site/playlists/playlists.json';   // playlist pages: id -> { url, …, slugs: URL slug per language }
import STATS_PAGE from './stats-page.html';   // not in /public: only the stats host serves it

const CANONICAL = SITE.canonical;
const STATS_HOST = SITE.statsHost;
const LANGS = Object.keys(TEXTS);          // landing languages: /en/, /es/...
const DEFAULT_LANG = 'en';
const OTHER_PAGES = ['/extension.html', '/privacy.html'];
const PAGES = [...Object.values(OCCASIONS), ...Object.values(PLAYLISTS).map(p => p.slugs)];   // /<lang>/<slug>/ pages: slug per language

// best landing language for this visitor (Accept-Language), e.g. "es-ES,es;q=0.9,en;q=0.8" → es
function pickLang(request) {
  const prefs = (request.headers.get('accept-language') || '').split(',')
    .map(p => { const [tag, q] = p.trim().split(';q='); return { l: tag.slice(0, 2).toLowerCase(), q: q ? +q : 1 }; })
    .sort((a, b) => b.q - a.q);
  const hit = prefs.find(p => LANGS.includes(p.l));
  return hit ? hit.l : DEFAULT_LANG;
}

function withHeaders(res, path) {
  const r = new Response(res.body, res);
  const h = r.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (!path.startsWith('/api/')) h.set('Strict-Transport-Security', 'max-age=31536000');
  return r;
}

const text = (body, type) => new Response(body, { headers: { 'content-type': type + '; charset=utf-8', 'cache-control': 'public, max-age=3600' } });

export { GameRoom };   // the Durable Object class, bound as ROOMS in wrangler.jsonc

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    // Optional: every other domain sends visitors to the canonical one
    if (SITE.redirectToCanonical && !isLocal && url.hostname !== CANONICAL && !url.pathname.startsWith('/api/')) {
      url.hostname = CANONICAL;
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === '/api/playlist' && request.method === 'GET') return handlePlaylist(request);
    if (url.pathname === '/api/videos' && request.method === 'GET') return handleVideos(request);
    if (url.pathname === '/api/lyrics' && request.method === 'GET') return handleLyrics(request, CANONICAL);
    if (url.pathname === '/api/room') return handleRoom(request, env, url);
    // stats count only games played on the canonical domain, not the other domains or the develop preview
    if (url.pathname === '/api/event' && request.method === 'POST') return handleEvent(request, env, new Set([CANONICAL]));
    // the stats page lives only on the stats host (the develop preview), which has no database: it asks production
    if (/^\/stats(\.html|\/)?$/.test(url.pathname)) return isLocal || url.hostname === STATS_HOST
      ? withHeaders(new Response(STATS_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }), url.pathname)
      : new Response('Not found', { status: 404 });
    if (url.pathname === '/api/stats' && request.method === 'GET') {
      if (url.hostname !== STATS_HOST) return handleStats(request, env);
      // goes out over the public internet (global_fetch_strictly_public): Cloudflare blocks a worker calling itself
      const r = await fetch(`https://${CANONICAL}/api/stats${url.search}`, { headers: { authorization: request.headers.get('authorization') || '' } });
      return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/robots.txt') {
      // Only the canonical domain is indexed; copies on other domains are not
      if (url.hostname !== CANONICAL) return text('User-agent: *\nDisallow: /\n', 'text/plain');
      return text(`User-agent: *\nAllow: /\nDisallow: /play.html\nDisallow: /download/\nSitemap: https://${CANONICAL}/sitemap.xml\n`, 'text/plain');
    }
    if (url.pathname === '/sitemap.xml') {
      // one <url> per language version, every version as an alternate (x-default: "/" for the landing, the English page for the others)
      const group = (path, xdef) => {
        const alt = LANGS.map(l => `    <xhtml:link rel="alternate" hreflang="${l}" href="https://${CANONICAL}${path(l)}"/>`).join('\n')
          + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="https://${CANONICAL}${xdef}"/>`;
        return LANGS.map(l => `  <url>\n    <loc>https://${CANONICAL}${path(l)}</loc>\n${alt}\n  </url>`);
      };
      const urls = group(l => `/${l}/`, '/')
        .concat(...PAGES.map(s => group(l => `/${l}/${s[l]}/`, `/${DEFAULT_LANG}/${s[DEFAULT_LANG]}/`)))
        .concat(OTHER_PAGES.map(p => `  <url><loc>https://${CANONICAL}${p}</loc></url>`)).join('\n');
      return text(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`, 'application/xml');
    }
    // the home page sends each visitor to their language
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const to = new URL(`/${pickLang(request)}/${url.search}`, url);
      return new Response(null, { status: 302, headers: { location: to.toString(), vary: 'Accept-Language', 'cache-control': 'private, no-store' } });
    }
    const lm = url.pathname.match(/^\/([a-z]{2})(\/(index\.html)?)?$/);
    if (lm && LANGS.includes(lm[1])) {
      if (lm[2] !== '/') return Response.redirect(new URL(`/${lm[1]}/${url.search}`, url).toString(), 301);
      const page = `/${lm[1]}/index.html`;
      return withHeaders(await env.ASSETS.fetch(new Request(new URL(page, url), request)), page);
    }
    // occasion and playlist pages /<lang>/<slug>/ (a slug only under its own language)
    const om = url.pathname.match(/^\/([a-z]{2})\/([a-z0-9-]+)(\/(index\.html)?)?$/);
    if (om && LANGS.includes(om[1]) && PAGES.some(s => s[om[1]] === om[2])) {
      if (om[3] !== '/') return Response.redirect(new URL(`/${om[1]}/${om[2]}/${url.search}`, url).toString(), 301);
      const page = `/${om[1]}/${om[2]}/index.html`;
      return withHeaders(await env.ASSETS.fetch(new Request(new URL(page, url), request)), page);
    }
    // "/" and "/host" style addresses go to the matching .html page
    let page = url.pathname;
    if (/^\/(host|play|privacy|legal|extension)\/?$/.test(page)) page = page.replace(/\/?$/, '.html');
    const res = await env.ASSETS.fetch(new Request(new URL(page + url.search, url), request));
    return withHeaders(res, page);
  }
};
