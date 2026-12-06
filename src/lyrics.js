// GET /api/lyrics?title=&artist=&duration=  (called from src/worker.js)
// The lyrics of one song from LRCLIB (lrclib.net, free and community-made), for the host's lyrics panel.
// Only the title, artist and length reach LRCLIB, asked by this Worker: never the visitor's address or headers.
// Returns { synced: [{ t, text }], plain, instrumental } (t in seconds; synced is empty when there is no timing)
// or { notFound: true } (a 200, so the browser console stays clean).

const API = 'https://lrclib.net/api/';

export async function handleLyrics(request, site) {
  const q = new URL(request.url).searchParams, arg = k => (q.get(k) || '').replace(/\s+/g, ' ').trim();
  const title = arg('title'), artist = arg('artist'), d = Math.round(+q.get('duration'));
  if (!title || title.length > 200 || artist.length > 200) return json({ error: 'bad' }, 400);
  const dur = d > 0 && d < 3600 ? d : 0;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(new URL('/api/lyrics?' + new URLSearchParams({ title, artist, dur }), request.url));
  const hit = cache && await cache.match(key);
  if (hit) return hit;
  try {
    const res = json(await find(title, artist, dur, site));
    if (cache) await cache.put(key, res.clone());
    return res;
  } catch (e) {
    return json({ error: 'failed' }, 502);
  }
}

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': status === 200 ? 'public, max-age=86400' : 'no-store' }
});

async function find(title, artist, dur, site) {
  const ask = async (path, params) => {
    const r = await fetch(API + path + '?' + new URLSearchParams(params), { headers: { 'user-agent': `MecaBingo (https://${site})` } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`lrclib answered ${r.status}`);
    return r.json();
  };
  // the exact song (LRCLIB wants an artist; the length picks the right version), else the search result closest in length
  let s = artist ? await ask('get', { track_name: title, artist_name: artist, ...(dur ? { duration: dur } : {}) }) : null;
  if (!s) {
    const list = (await ask('search', { track_name: title, ...(artist ? { artist_name: artist } : {}) })) || [];
    s = list.filter(x => x.syncedLyrics || x.plainLyrics || x.instrumental)
      .sort((a, b) => (dur ? Math.abs(a.duration - dur) - Math.abs(b.duration - dur) : 0) || !a.syncedLyrics - !b.syncedLyrics)[0];
  }
  if (!s) return { notFound: true };
  // another version (live, radio edit…) has other timings: keep only its words
  const timed = !dur || !s.duration || Math.abs(s.duration - dur) <= 10;
  return { synced: timed ? parseLrc(s.syncedLyrics || '') : [], plain: s.plainLyrics || '', instrumental: !!s.instrumental };
}

// LRC: "[00:17.48]Ooh, you can dance" → { t: 17.48, text: 'Ooh, you can dance' }. A line may carry several times
// (a repeated chorus); tags like [ar:ABBA] and lines without a time are skipped; a time with no words is a break ('').
export function parseLrc(lrc) {
  const out = [];
  for (const line of String(lrc).split(/\r?\n/)) {
    const m = line.match(/^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)(.*)$/);
    if (!m) continue;
    const text = m[2].replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();   // word timings of "enhanced" LRC
    for (const [, mm, ss] of m[1].matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)) out.push({ t: Math.round((mm * 60 + parseFloat(ss.replace(':', '.'))) * 100) / 100, text });
  }
  return out.sort((a, b) => a.t - b.t);
}
