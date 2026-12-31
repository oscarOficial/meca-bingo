// The game as a file: what is saved comes back, and a file from anyone can't bring anything else. Run by tests/patterns.test.js
require('../public/js/game.js'); require('../public/js/karaoke-match.js'); require('../public/js/backup.js'); const B = globalThis.BACKUP, MB = globalThis.MB;
module.exports = ok => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const S = {
    phase: 'setup', cfg: { fmt: 'us', clip: 45, gap: 'pause', maxPlayers: 12, moment: 8, gameName: 'Fiesta', mode: 'manual', prizes: [{ preset: 'line', pat: MB.presetById('us', 'line').pat }, { preset: 'custom', pat: { kind: 'masks', masks: [[0, 6, 12]] }, name: 'Mine' }] },
    playlist: { title: 'List', provider: 'spotify', tracks: [{ title: 'One', artist: 'A' }, { title: 'Two', artist: '', added: true }], url: 'https://open.spotify.com/playlist/x' },
    kar: { open: true, list: { url: 'https://www.youtube.com/playlist?list=PL1', videos: [{ id: 'aaaaaaaaaaa', name: 'One karaoke', channel: 'Sing' }] }, rows: [{ id: 'aaaaaaaaaaa', name: 'One karaoke', state: 'ok', out: true, hand: true }, { id: '', name: '', state: 'none' }] },
    msgs: { wait: ['w'], win: ['x', 'y'], lose: ['z'] },
  };
  const photo = 'data:image/jpeg;base64,/9j/4AAQ', r = B.read(B.make(S, [photo], 'dance-floor'));
  ok(same(r.playlist, S.playlist) && same(r.msgs, S.msgs) && same(r.photos, [photo]) && r.skin === 'dance-floor', 'backup: playlist, messages, photos and skin come back');
  ok(Object.keys(S.cfg).every(k => same(r.cfg[k], S.cfg[k])), 'backup: the settings and prizes come back');
  ok(same(r.kar.rows, S.kar.rows) && same(r.kar.list, S.kar.list) && r.kar.open === false, 'backup: the karaoke videos come back, with its screen closed');

  for (const t of ['', 'hello', 'null', '[]', '{}', JSON.stringify({ kind: 'other', version: 1, game: S }), JSON.stringify({ kind: 'meca-bingo-backup', version: 2, game: S }), JSON.stringify({ kind: 'meca-bingo-backup', version: 1, game: { playlist: { tracks: [] } } })])
    ok(B.read(t) === null, 'backup: not a game: ' + t.slice(0, 40));

  const bad = B.read(JSON.stringify({ kind: 'meca-bingo-backup', version: 1, skin: 7, photos: ['x" onerror="alert(1)', 'https://example.com/a.jpg', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,AA" onerror="x'],
    game: { cfg: { clip: 7, gap: 'x', maxPlayers: 900, moment: 'x', gameName: {}, mode: 'x', phase: 'game', prizes: [{ preset: 'line', pat: { kind: 'full' } }, { pat: { kind: 'masks', masks: [[99, 'a', -1]] } }, null, { pat: { kind: 'lines', dirs: 'h', need: 99 } }] }, playlist: { provider: 'evil', url: 'javascript:alert(1)', tracks: [{ title: 'One', artist: 3, extra: 1 }] }, kar: { rows: [{}, {}] }, msgs: { wait: 'x', win: [1, 'ok'] } } }));
  ok(bad.photos.length === 0, 'backup: only real pictures are taken as photos');
  ok(!('url' in bad.playlist) && bad.playlist.provider === 'pasted' && same(bad.playlist.tracks, [{ title: 'One', artist: '' }]), 'backup: a playlist link must be a web address, and unknown fields are dropped');
  ok(bad.cfg.clip === 0 && bad.cfg.gap === 'next' && bad.cfg.maxPlayers === 30 && bad.cfg.moment === 6 && bad.cfg.gameName === '' && !('mode' in bad.cfg) && !('phase' in bad.cfg), 'backup: wrong settings become the usual ones');
  ok(same(bad.cfg.prizes, [{ preset: 'line', pat: MB.presetById('us', 'line').pat }, { preset: '', pat: { kind: 'lines', dirs: 'h', need: 5 } }]), 'backup: a known prize keeps its shape, one nobody can win is dropped');
  ok(bad.kar === null && same(bad.msgs, { win: ['ok'] }), 'backup: karaoke that does not go with the songs is dropped');
  ok(B.fileName('¡Te quiero una Jartá!', '2026-12-31') === 'meca-bingo-te-quiero-una-jarta-2026-12-31.json' && B.fileName('', '2026-12-31') === 'meca-bingo-game-2026-12-31.json', 'backup: file name');
};
