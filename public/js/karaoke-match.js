// Karaoke: names of YouTube videos → songs, and which video goes with each song of a playlist.
// No DOM, tested by tests/karaoke.test.js. Needs game.js (shortName).
(function (G) {
  const KARAOKE = /karaoke|kareoke|караоке|instrumental|instumental|\bletras?\b|lyrics?|paroles|songtext|\btesto\b|sing[\s-]?along|backing track|playback|podkład/i;
  // words around "karaoke" at the end of a video's name ("LETRA (INSTRUMENTAL KARAOKE) HD")
  const EXTRA = new Set(('karaoke kareoke karaokes instrumental instumental letra letras lyric lyrics paroles version versión versione versie wersja verze track songs song video vídeo videos hd hq 4k '
    + 'official oficial original key tono with con avec mit con on screen en pantalla full studio no lead vocal vocals sing along singalong backing and y e').split(' '));
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // a link (or a bare id) → the video's id, or null
  function videoId(s) {
    const x = String(s || '').trim(); if (/^[\w-]{11}$/.test(x)) return x;
    try {
      const u = new URL(/^https?:/i.test(x) ? x : 'https://' + x), h = u.hostname.replace(/^(www|m|music)\./, '');
      const id = h === 'youtu.be' ? u.pathname.slice(1, 12) : h === 'youtube.com' || h === 'youtube-nocookie.com' ? u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/) || [])[1] : null;
      return /^[\w-]{11}$/.test(id || '') ? id : null;
    } catch (e) { return null; }
  }
  // drop the ending made only of EXTRA words, if it says it is a karaoke
  function dropTail(s) {
    const w = s.split(/\s+/); let k = w.length;
    while (k > 0 && (EXTRA.has(w[k - 1].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) || !/[\p{L}\p{N}]/u.test(w[k - 1]))) k--;
    return KARAOKE.test(w.slice(k).join(' ')) ? w.slice(0, k).join(' ') : s;
  }
  // "La Oreja de Van Gogh - Rosas LETRA (INSTRUMENTAL KARAOKE)" → { artist: 'La Oreja de Van Gogh', title: 'Rosas' }.
  // Most channels write "Artist - Song"; the others the host swaps by hand
  function cleanName(name, channel) {
    const raw = String(name || '').trim(), style = raw.match(/in the style of\s+["“']?([^"”'()\[\]|]+)/i);
    let s = raw.replace(/\s*in the style of\s+["“']?[^"”'()\[\]|]+["”']?/i, ' ').replace(/\bISRC\b.*$/i, '').replace(/\s*[\(\[][^\)\]]*[\)\]]?/g, ' ');
    s = s.split('|').map(x => x.trim()).find(x => x && dropTail(x)) || s;
    s = s.replace(/^\s*karaoke\b[\s:–—-]*/i, '').replace(/\s+/g, ' ').trim();
    const parts = s.split(/\s[-–—]\s/).map((x, i) => i && /^karaoke\b/i.test(x) ? '' : dropTail(x)).map(x => x.replace(/^[\s,–—-]+|[\s,–—-]+$/g, '')).filter(Boolean);
    if (!parts.length) return { title: raw, artist: '' };
    if (style) return { title: parts.join(' - '), artist: style[1].trim() };
    if (parts.length > 1) return { artist: parts[0], title: parts.slice(1).join(' - ') };
    return { title: parts[0], artist: / - Topic$/.test(channel || '') && !KARAOKE.test(channel) ? channel.replace(/ - Topic$/, '') : '' };
  }
  // a video that says it is a karaoke and has the words on screen ("… - Topic" channels only have the sound)
  const looksKaraoke = v => KARAOKE.test(v.name || '') && !/ - Topic$/.test(v.channel || '');

  // the song's plain name: also without a named remix ("Macarena - Bayside Boys Remix"), which the cards keep
  const base = s => { const x = G.MB.shortName(s.title); return s.artist ? x.replace(/\s[-–—]\s.*\b(?:re)?mix\b.*$/i, '') || x : x; };
  const share = (words, set) => words.length ? words.filter(w => set.has(w)).length / words.length : 0;
  // songs: [{ title, artist }], videos: [{ id, name, channel }] →
  // { rows: [{ title, artist, video (or null), sure }] in the songs' order, extra: the videos no song took }
  function match(songs, videos) {
    const V = videos.map(v => { const n = ' ' + norm(v.name + ' ' + (v.channel || '')) + ' '; return { n, set: new Set(n.trim().split(' ')) }; });
    const pairs = [];
    songs.forEach((s, i) => {
      const T = norm(base(s)), A = norm(String(s.artist || '').split(/,|&|\bfeat\b|\bft\b|;| x /i)[0]);
      if (!T) return;
      V.forEach((v, j) => {
        const inName = v.n.includes(' ' + T + ' '), part = share(T.split(' '), v.set), who = A ? share(A.split(' '), v.set) : 0, by = who >= .5;
        if (!inName && !(who === 1 && part >= .6)) return;
        // converters keep the order of the list: it settles ties (two versions of a song)
        const near = 1 - Math.abs(i / songs.length - j / videos.length);
        pairs.push({ i, j, score: (inName ? 2 : part) + (by ? 1 : 0) + near * .2, sure: inName && (by || !A) });
      });
    });
    pairs.sort((a, b) => b.score - a.score);
    const got = {}, used = new Set();
    for (const p of pairs) if (!got[p.i] && !used.has(p.j)) { got[p.i] = p; used.add(p.j); }
    return { rows: songs.map((s, i) => ({ title: s.title, artist: s.artist || '', video: got[i] ? videos[got[i].j] : null, sure: !!got[i] && got[i].sure })),
      extra: videos.filter((_, j) => !used.has(j)) };
  }
  // the lines to paste in the converter
  const lines = songs => songs.map(s => (s.artist ? s.artist + ' - ' : '') + base(s) + ' karaoke').join('\n');

  G.KMATCH = { videoId, cleanName, looksKaraoke, match, lines };
})(typeof window !== 'undefined' ? window : globalThis);
