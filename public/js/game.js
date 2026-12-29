// Card generation and prize rules. No DOM here, so it can be tested on its own.
(function (G) {
  // ---- seeded random numbers (so a game can be rebuilt from its seed) ----
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

  // the only card: 5×5 ('us'; the 3×9 'es' card was removed, `fmt` stays in messages and stats)
  const FORMATS = {
    us: { rows: 5, cols: 5, songs: 25, perRow: 5, minSongs: 55, label: '5×5' }
  };
  const MAX_PLAYERS = 30;

  // Songs needed for a number of players. From simulations (500 games per point) with the
  // cards this app makes: first-line ties ≤ 20% and full-card ties ≤ 25%. Smoothed and rounded up.
  const NEED = {
    us: [[4, 48], [8, 50], [12, 52], [20, 55], [30, 58]]
  };
  function minSongs(fmt, players = MAX_PLAYERS) {
    for (const [n, songs] of NEED[fmt]) if (players <= n) return songs;
    return NEED[fmt][NEED[fmt].length - 1][1];
  }
  // how many players a playlist of `songs` songs can take (0 = too short for any game)
  function maxPlayersFor(fmt, songs) {
    let best = 0;
    for (let p = 1; p <= MAX_PLAYERS; p++) if (minSongs(fmt, p) <= songs) best = p;
    return best;
  }

  function shuffle(arr, rnd) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

  // Build `count` different cards. Songs are spread evenly so every song matters.
  function makeCards(nSongs, count, fmt, seed) {
    const F = FORMATS[fmt];
    const rnd = mulberry32(hashStr(String(seed)));
    const usage = new Array(nSongs).fill(0);
    const seen = new Set(), cards = [];
    let guard = 0;
    while (cards.length < count && guard++ < count * 50) {
      // least-used songs first, random among equals
      const order = shuffle([...Array(nSongs).keys()], rnd).sort((a, b) => usage[a] - usage[b]);
      // take a few more than needed and pick randomly from them, so cards are not too alike
      const pool = order.slice(0, Math.min(nSongs, F.songs + Math.ceil(F.songs * 0.6)));
      const pick = shuffle(pool, rnd).slice(0, F.songs);
      const key = [...pick].sort((a, b) => a - b).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      pick.forEach(s => usage[s]++);
      cards.push(shuffle(pick, rnd));
    }
    return cards;
  }

  // ================= prize patterns =================
  // A prize is { name, pat } where pat is one of:
  //   { kind: 'lines', dirs: 'h' | 'hv' | 'hvd', need: n }  any n complete lines
  //   { kind: 'full' }                                       the whole card
  //   { kind: 'masks', masks: [[...], ...] }                 any of these shapes (one drawn shape = one mask)
  // Masks are lists of cells of the 5×5 card.
  const MAX_PRIZES = 4;
  const GRID = { us: { rows: 5, cols: 5 } };
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  const US_ROWS = range(0, 5).map(r => range(0, 5).map(c => r * 5 + c));
  const US_COLS = range(0, 5).map(c => range(0, 5).map(r => r * 5 + c));
  const US_DIAG = [[0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
  const PRESETS = {
    us: [
      { id: 'line', pat: { kind: 'lines', dirs: 'hvd', need: 1 } },
      { id: 'lineH', pat: { kind: 'lines', dirs: 'h', need: 1 } },
      { id: 'two', pat: { kind: 'lines', dirs: 'hvd', need: 2 } },
      { id: 'corners', pat: { kind: 'masks', masks: [[0, 4, 20, 24]] } },
      { id: 'stamp', pat: { kind: 'masks', masks: [[0, 1, 5, 6], [3, 4, 8, 9], [15, 16, 20, 21], [18, 19, 23, 24]] } },
      { id: 'x', pat: { kind: 'masks', masks: [[...US_DIAG[0], ...US_DIAG[1]]] } },
      { id: 'plus', pat: { kind: 'masks', masks: [[...US_ROWS[2], ...US_COLS[2]]] } },
      { id: 't', pat: { kind: 'masks', masks: [[...US_ROWS[0], ...US_COLS[2]]] } },
      { id: 'l', pat: { kind: 'masks', masks: [[...US_COLS[0], ...US_ROWS[4]]] } },
      { id: 'diamond', pat: { kind: 'masks', masks: [[2, 6, 8, 10, 14, 16, 18, 22]] } },
      { id: 'frame', pat: { kind: 'masks', masks: [[...US_ROWS[0], ...US_ROWS[4], ...US_COLS[0], ...US_COLS[4]]] } },
      { id: 'full', pat: { kind: 'full' } },
    ],
  };
  for (const f in PRESETS) for (const p of PRESETS[f]) if (p.pat.masks) p.pat.masks = p.pat.masks.map(m => [...new Set(m)].sort((a, b) => a - b));
  const presetById = (fmt, id) => PRESETS[fmt].find(p => p.id === id);
  // default prizes for a card type
  const defaultPrizes = fmt => [{ preset: 'line' }, { preset: 'full' }].map(p => ({ preset: p.preset, pat: presetById(fmt, p.preset).pat }));

  // old settings (vertical / diagonal / line-two-bingo switches) → prize list
  function migratePrizes(cfg) {
    if (Array.isArray(cfg.prizes)) return cfg.prizes;
    const old = cfg.prizes || { line: true, bingo: true }, fmt = 'us', out = [];
    const dirs = 'h' + (cfg.vertical ? 'v' : '') + (cfg.diagonal ? 'd' : '');
    if (old.line) out.push({ preset: '', pat: { kind: 'lines', dirs, need: 1 } });
    if (old.two) out.push({ preset: '', pat: { kind: 'lines', dirs, need: 2 } });
    if (old.bingo || !out.length) out.push({ preset: 'full', pat: { kind: 'full' } });
    // match a preset when there is one, so the name and picture are the usual ones
    for (const p of out) { const hit = PRESETS[fmt].find(x => JSON.stringify(x.pat) === JSON.stringify(p.pat)); if (hit) p.preset = hit.id; }
    return out;
  }
  // A saved host config → a valid 5×5 config. Configs from the 3×9 card (fmt 'es', or none in very
  // old ones) keep the presets that exist on 5×5, with the 5×5 shape; other presets and drawn
  // shapes (3×5 positions) are dropped.
  function normalizeCfg(cfg) {
    const out = { ...cfg, fmt: 'us' };
    let prizes = migratePrizes(cfg);
    if (cfg.fmt !== 'us') prizes = prizes.map(p => {
      const hit = presetById('us', p.preset);
      return hit ? { ...p, pat: hit.pat } : !p.preset && p.pat.kind !== 'masks' ? p : null;
    }).filter(Boolean);
    out.prizes = prizes.length ? prizes : defaultPrizes('us');
    delete out.vertical; delete out.diagonal;
    return out;
  }
  // The shapes (lists of card cells) that win this prize on this card, and how many are needed.
  function shapesFor(cells, fmt, pat) {
    const F = FORMATS[fmt], song = i => cells[i] >= 0;
    const keep = list => list.filter(song);
    let shapes = [], need = 1;
    if (pat.kind === 'full') shapes = [keep(cells.map((_, i) => i))];
    else if (pat.kind === 'lines') {
      need = Math.max(1, pat.need || 1);
      for (let r = 0; r < F.rows; r++) shapes.push(keep(range(0, F.cols).map(c => r * F.cols + c)));
      if (pat.dirs.includes('v')) US_COLS.forEach(c => shapes.push(keep(c)));
      if (pat.dirs.includes('d')) US_DIAG.forEach(d => shapes.push(keep(d)));
    } else if (pat.kind === 'masks') shapes = (pat.masks || []).map(keep);
    return { shapes: shapes.filter(s => s.length), need };
  }
  function prizeDone(cells, fmt, pat, isMarked) {
    const { shapes, need } = shapesFor(cells, fmt, pat);
    const done = shapes.filter(s => s.every(isMarked));
    return { ok: done.length >= need, done };
  }

  // Check a claim. Only what the player marked counts; every mark must be a song that has played.
  function checkClaim(cells, fmt, pat, marks, played) {
    const P = new Set(played), M = new Set(marks.filter(i => cells[i] >= 0));
    const wrong = [...M].filter(i => !P.has(cells[i]));
    if (wrong.length) return { ok: false, reason: 'wrong', wrong };
    const r = prizeDone(cells, fmt, pat, i => M.has(i));
    return { ok: r.ok, reason: r.ok ? 'ok' : 'incomplete', lines: r.done };
  }

  // Play many pretend games to see when each prize is usually won and how often there are ties.
  // Returns, per prize, the median song number of the first winner and the share of games with a tie.
  function simulate(fmt, nSongs, players, prizes, opts = {}) {
    const runs = opts.runs || 200, out = prizes.map(() => ({ at: [], ties: 0 }));
    const rnd = mulberry32(opts.seed || 12345);
    for (let g = 0; g < runs; g++) {
      const cards = makeCards(nSongs, players, fmt, 'sim' + g + '-' + (opts.seed || 1));
      const order = shuffle([...Array(nSongs).keys()], rnd), pos = new Array(nSongs);
      order.forEach((s, i) => { pos[s] = i + 1; });   // song s plays as song number pos[s]
      prizes.forEach((p, k) => {
        let best = Infinity, count = 0;
        for (const cells of cards) {
          const { shapes, need } = shapesFor(cells, fmt, p.pat);
          // a shape is done when its last song plays; the prize when the need-th shape is done
          const t = shapes.map(s => Math.max(...s.map(i => pos[cells[i]]))).sort((a, b) => a - b)[need - 1];
          if (t === undefined) continue;
          if (t < best) { best = t; count = 1; } else if (t === best) count++;
        }
        if (best < Infinity) { out[k].at.push(best); if (count > 1) out[k].ties++; }
      });
    }
    return out.map(o => { const a = o.at.sort((x, y) => x - y); return { median: a.length ? a[Math.floor(a.length / 2)] : null, ties: a.length ? o.ties / a.length : 0, never: 1 - a.length / runs }; });
  }

  // Kept for older callers and tests: the lines a card has.
  function lines(cells, fmt, rules) {
    const dirs = 'h' + (rules && rules.vertical ? 'v' : '') + (rules && rules.diagonal ? 'd' : '');
    return shapesFor(cells, fmt, { kind: 'lines', dirs, need: 1 }).shapes.map(c => ({ cells: c }));
  }

  function roomCode(rnd = Math.random) {
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    return Array.from({ length: 5 }, () => A[Math.floor(rnd() * A.length)]).join('');
  }

  // "Title - Artist" lines pasted by the host
  function parsePasted(text) {
    return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
      const p = l.replace(/^\d+[\.\)]\s*/, '').split(/\s[-–—]\s/);
      return { title: p[0].trim(), artist: (p.slice(1).join(' - ') || '').trim() };
    }).filter(t => t.title);
  }

  // Shorter names on a card: drop "(From the film…)", "[feat. …]", "feat. …" and the version that
  // services add after a dash ("- 2009 Remaster", "- Radio Edit"). Only known endings: in some
  // playlists the title is "Artist - Song", and there the dash must stay
  const WORDS = '(?:(?!\\s[-–—]\\s).)*';   // up to the next dash, so "Artist - Song - 2011 Remaster" only loses its end
  const VERSION = new RegExp('\\s[-–—]\\s+(?:' + [
    WORDS + '\\bremaster(?:ed|izad[oa])?\\b.*', WORDS + '\\b(?:version|versión|edit)\\b[\\s\\d]*',
    '(?:(?:\\d{4}|original|extended|club|radio|single|album|stereo|mono)\\s+)*(?:mix|remix|mono|stereo)[\\s\\d]*',
    '(?:live|en vivo|en directo|ao vivo)(?:\\W*\\d{4}|\\s(?:at|from|desde)\\b.*|\\sin\\b.*\\d{4}.*)?',
    '(?:(?:love\\s)?theme\\s)?from\\s(?:["“«\']|the\\s(?:film|movie|motion|original|soundtrack)).*',
    '(?:feat\\.?|ft\\.?|featuring)\\s.*', 'spotify singles.*', 'bonus track', '(?:instrumental|vocal|acoustic|acústic[oa]|demo)'
  ].join('|') + ')$', 'i');
  function shortName(s) {
    const full = String(s || '');
    return full.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '').trim().replace(VERSION, '').replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, '').trim() || full;
  }

  G.MB = { FORMATS, MAX_PLAYERS, MAX_PRIZES, GRID, PRESETS, presetById, defaultPrizes, migratePrizes, normalizeCfg, shapesFor, prizeDone, minSongs, maxPlayersFor, makeCards, lines, checkClaim, simulate, roomCode, parsePasted, shortName, mulberry32, hashStr };
})(typeof window !== 'undefined' ? window : globalThis);
