// A prepared game as a file, to keep it safe or take it to another computer: playlist, karaoke videos, settings, messages, photos and skin.
// The file can come from anyone, so read() copies only what it knows, checked one by one. No DOM, tested by tests/backup.test.js. Needs game.js and karaoke-match.js.
(function (G) {
  const KIND = 'meca-bingo-backup', VERSION = 1;
  const str = (s, max) => typeof s === 'string' ? s.trim().slice(0, max) : '';
  const list = (x, max) => Array.isArray(x) ? x.slice(0, max) : [];
  const one = (x, all, def) => all.includes(x) ? x : def;
  const link = u => typeof u === 'string' && /^https?:\/\//i.test(u) ? u.slice(0, 2000) : undefined;
  const num = (x, min, max, def) => Number.isFinite(+x) && x !== null && x !== '' ? Math.max(min, Math.min(max, Math.round(+x))) : def;

  const make = (S, photos, skin) => JSON.stringify({ kind: KIND, version: VERSION, saved: new Date().toISOString(), game: { cfg: S.cfg, playlist: S.playlist, kar: S.kar || null, msgs: S.msgs }, skin, photos });
  const fileName = (name, date) => (str(name, 40).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game').replace(/^/, 'meca-bingo-') + '-' + date + '.json';

  function shape(p) {
    if (!p || typeof p !== 'object') return null;
    if (p.kind === 'full') return { kind: 'full' };
    if (p.kind === 'lines') { const dirs = one(p.dirs, ['h', 'hv', 'hd', 'hvd'], 'hvd'); return { kind: 'lines', dirs, need: num(p.need, 1, { h: 5, hv: 10, hd: 7, hvd: 12 }[dirs], 1) }; }
    const masks = p.kind === 'masks' ? list(p.masks, 50).map(m => [...new Set(list(m, 25).filter(c => Number.isInteger(c) && c >= 0 && c < 25))]).filter(m => m.length) : [];
    return masks.length ? { kind: 'masks', masks } : null;
  }
  function prize(p) {
    if (!p || typeof p !== 'object') return null;
    const known = typeof p.preset === 'string' && G.MB.presetById('us', p.preset), pat = known ? known.pat : shape(p.pat); if (!pat) return null;
    const out = { preset: known ? known.id : p.preset === 'custom' ? 'custom' : '', pat }, name = str(p.name, 60); if (name) out.name = name;
    return out;
  }
  function config(c) {
    c = c && typeof c === 'object' ? c : {};
    const out = { fmt: 'us', clip: one(+c.clip, [0, 30, 45, 60, 90], 0), gap: one(c.gap, ['next', 'pause'], 'next'), maxPlayers: num(c.maxPlayers, 1, 30, 30), moment: num(c.moment, 0, 60, 6), gameName: str(c.gameName, 40) };
    if (c.mode === 'auto' || c.mode === 'manual') out.mode = c.mode;
    const prizes = list(c.prizes, G.MB.MAX_PRIZES).map(prize).filter(Boolean); out.prizes = prizes.length ? prizes : G.MB.defaultPrizes('us');
    return out;
  }
  function karaoke(k, songs) {
    if (!k || typeof k !== 'object' || !Array.isArray(k.rows) || k.rows.length !== songs) return null;   // the rows go by position
    const rows = k.rows.map(r => {
      const id = r && G.KMATCH.videoId(r.id); if (!id) return { id: '', name: '', state: 'none' };
      return { id, name: str(r.name, 300), state: one(r.state, ['ok', 'check', 'gone'], 'check'), out: r.out === true, hand: r.hand === true };
    });
    const videos = list(k.list && k.list.videos, 100).filter(v => v && G.KMATCH.videoId(v.id)).map(v => ({ id: G.KMATCH.videoId(v.id), name: str(v.name, 300), channel: str(v.channel, 200) }));
    return { open: false, list: videos.length ? { url: link(k.list.url) || '', videos } : null, rows };
  }
  // the file's text → { cfg, playlist, kar, msgs, skin, photos }, or null when it isn't one of ours. msgs only has the lists that came with something
  function read(text) {
    let b; try { b = JSON.parse(text); } catch (e) { return null; }
    if (!b || b.kind !== KIND || !(b.version <= VERSION) || !b.game || typeof b.game !== 'object') return null;
    const g = b.game, p = g.playlist || {}, tracks = list(p.tracks, 2000).map(s => ({ title: str(s && s.title, 300), artist: str(s && s.artist, 300), ...(s && s.added === true && { added: true }) })), msgs = {};
    if (!tracks.length || tracks.some(s => !s.title)) return null;
    const playlist = { title: str(p.title, 200), provider: one(p.provider, ['spotify', 'deezer', 'apple', 'youtube', 'amazon'], 'pasted'), tracks };
    if (link(p.url)) playlist.url = link(p.url); if (p.note === 'spotify100') playlist.note = p.note;
    for (const k of ['wait', 'win', 'lose']) { const l = list(g.msgs && g.msgs[k], 100).map(s => str(s, 200)).filter(Boolean); if (l.length) msgs[k] = l; }
    return { cfg: config(g.cfg), playlist, kar: karaoke(g.kar, tracks.length), msgs, skin: str(b.skin, 40), photos: list(b.photos, 200).filter(s => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) };
  }

  G.BACKUP = { make, read, fileName };
})(typeof window !== 'undefined' ? window : globalThis);
