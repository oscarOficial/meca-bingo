// node tests/patterns.test.js — rules for prize patterns
require('../public/js/game.js'); const MB = globalThis.MB;
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('❌', m); } else console.log('✓', m); };
const songs = c => c.filter(s => s >= 0);
for (const fmt of ['us']) {
  const cards = MB.makeCards(40, 30, fmt, 'x');
  for (const c of cards) for (const p of MB.PRESETS[fmt]) if (!MB.shapesFor(c, fmt, p.pat).shapes.length) ok(false, `${fmt} ${p.id} has shapes`);
  const c = cards[0], all = c.map((_, i) => i).filter(i => c[i] >= 0);
  ok(MB.checkClaim(c, fmt, { kind: 'full' }, all, songs(c)).ok, `${fmt}: full card wins`);
  ok(MB.checkClaim(c, fmt, { kind: 'full' }, all, songs(c).slice(1)).reason === 'wrong', `${fmt}: unplayed mark is wrong`);
  ok(!MB.checkClaim(c, fmt, { kind: 'full' }, all.slice(1), songs(c)).ok, `${fmt}: missing one is incomplete`);
  // every preset is won when the whole card is marked
  for (const p of MB.PRESETS[fmt]) if (MB.shapesFor(c, fmt, p.pat).shapes.length) ok(MB.checkClaim(c, fmt, p.pat, all, songs(c)).ok, `${fmt}: ${p.id} won by a full card`);
}
// 5×5: rows and columns; stamp = any of 4 squares; X; drawn mask
const u = MB.makeCards(60, 1, 'us', 'z')[0];
const hv = { kind: 'lines', dirs: 'hv', need: 1 };
ok(MB.checkClaim(u, 'us', hv, [1, 6, 11, 16, 21], songs(u)).ok, 'us: a full column is a vertical line');
ok(!MB.checkClaim(u, 'us', { kind: 'lines', dirs: 'h', need: 1 }, [1, 6, 11, 16, 21], songs(u)).ok, 'us: a column is not a horizontal line');
ok(!MB.checkClaim(u, 'us', hv, [1, 6, 11, 16], songs(u)).ok, 'us: 4 of a column are not a line');
ok(!MB.checkClaim(u, 'us', { kind: 'lines', dirs: 'h', need: 2 }, [0, 1, 2, 3, 4], songs(u)).ok, 'us: one row is not two lines');
ok(MB.checkClaim(u, 'us', MB.presetById('us', 'corners').pat, [0, 4, 20, 24], songs(u)).ok, 'us: corners');
ok(MB.checkClaim(u, 'us', MB.presetById('us', 'stamp').pat, [18, 19, 23, 24], songs(u)).ok, 'us: bottom-right stamp');
ok(!MB.checkClaim(u, 'us', MB.presetById('us', 'stamp').pat, [18, 19, 23], songs(u)).ok, 'us: incomplete stamp');
ok(MB.checkClaim(u, 'us', MB.presetById('us', 'line').pat, [4, 8, 12, 16, 20], songs(u)).ok, 'us: diagonal line');
ok(!MB.checkClaim(u, 'us', MB.presetById('us', 'lineH').pat, [4, 8, 12, 16, 20], songs(u)).ok, 'us: diagonal is not a horizontal line');
ok(MB.checkClaim(u, 'us', { kind: 'masks', masks: [[0, 2, 4]] }, [0, 2, 4], songs(u)).ok, 'us: drawn shape');
// migration
const m = MB.migratePrizes({ fmt: 'us', vertical: true, diagonal: true, prizes: { line: true, two: true, bingo: true } });
ok(m.length === 3 && m[0].preset === 'line' && m[1].preset === 'two' && m[2].preset === 'full', 'migration us');
const m2 = MB.migratePrizes({ fmt: 'us', prizes: { line: true, bingo: true } });
ok(m2[0].preset === 'lineH' && m2[1].preset === 'full', 'migration us horizontal');
// saved configs from the removed 3×9 card load as valid 5×5 configs
const us = id => MB.presetById('us', id).pat, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const n1 = MB.normalizeCfg({ fmt: 'es', prizes: [{ preset: 'lineHV', pat: { kind: 'lines', dirs: 'hv', need: 1 } }, { preset: 'full', pat: { kind: 'full' } }] });
ok(n1.fmt === 'us' && n1.prizes.length === 1 && n1.prizes[0].preset === 'full' && same(n1.prizes[0].pat, us('full')), 'normalize es: lineHV dropped, full kept');
const n2 = MB.normalizeCfg({ fmt: 'es', prizes: [{ preset: 'custom', pat: { kind: 'masks', masks: [[0, 2, 4, 10, 12, 14]] } }] });
ok(n2.fmt === 'us' && same(n2.prizes, MB.defaultPrizes('us')), 'normalize es: drawn shape dropped, default prizes');
const n3 = MB.normalizeCfg({ fmt: 'es', prizes: [{ preset: 'corners', pat: { kind: 'masks', masks: [[0, 4, 10, 14]] } }] });
ok(n3.prizes.length === 1 && n3.prizes[0].preset === 'corners' && same(n3.prizes[0].pat, us('corners')), 'normalize es: corners become the 5×5 corners');
const n4 = MB.normalizeCfg({ fmt: 'us', prizes: [{ preset: 'custom', pat: { kind: 'masks', masks: [[0, 6]] } }] });
ok(same(n4.prizes[0].pat.masks, [[0, 6]]), 'normalize us: drawn shape kept');
const n5 = MB.normalizeCfg({ vertical: true, diagonal: true, prizes: { line: true, bingo: true } });
ok(n5.fmt === 'us' && n5.prizes[0].preset === 'line' && n5.vertical === undefined, 'normalize: old switches');
// simulation: line before full, sensible numbers
let t = Date.now(); const su = MB.simulate('us', 55, 30, MB.PRESETS.us.map(p => ({ pat: p.pat })));
console.log('  us medians', MB.PRESETS.us.map((p, i) => p.id + ':' + su[i].median).join(' '), `(${Date.now() - t} ms)`);
ok(su[0].median < su[su.length - 1].median, 'us sim: line before full');
// shorter names on the cards: the version after a dash goes, any other dash stays
const names = {
  'Hungry Like the Wolf - 2009 Remaster': 'Hungry Like the Wolf', '1979 - Remastered 2012': '1979', 'Smooth Operator - Single Version': 'Smooth Operator', "Jingle Bell Rock - Daryl's Version": 'Jingle Bell Rock',
  'Fairytale of New York (feat. Kirsty MacColl) - Edit': 'Fairytale of New York', 'Wonderful Christmastime - Edited Version / Remastered 2011': 'Wonderful Christmastime', 'Little Saint Nick - 1991 Remix': 'Little Saint Nick',
  'It Must Have Been Love - From the Film "Pretty Woman"': 'It Must Have Been Love', 'My Heart Will Go On - Love Theme from "Titanic"': 'My Heart Will Go On', 'O Holy Night - Spotify Singles Holiday': 'O Holy Night',
  "Santa Claus Is Comin' to Town - Live at C.W. Post College, Greenvale, NY - December 1975": "Santa Claus Is Comin' to Town", 'Corazón Partío - En Vivo': 'Corazón Partío', 'Ella Y Yo - Featuring Don Omar': 'Ella Y Yo',
  'Queen - Bohemian Rhapsody - Remastered 2011': 'Queen - Bohemian Rhapsody', 'Oasis - Live Forever': 'Oasis - Live Forever', 'Portugal. The Man - Live in the Moment': 'Portugal. The Man - Live in the Moment', 'Mi Gente - J Balvin': 'Mi Gente - J Balvin',
  'Ob-La-Di, Ob-La-Da': 'Ob-La-Di, Ob-La-Da', '(Remix)': '(Remix)', 'Crazy feat. Someone': 'Crazy', 'Video Killed the Radio Star': 'Video Killed the Radio Star' };
for (const [a, b] of Object.entries(names)) ok(MB.shortName(a) === b, `short name: ${a} → ${MB.shortName(a)}`);
ok(MB.shortName(null) === '', 'short name: nothing gives an empty text');
// LRC lyrics parser of the Worker (src/lyrics.js is an ES module: loaded as one through a data: URL)
const lyricsSrc = require('fs').readFileSync(require('path').join(__dirname, '../src/lyrics.js'));
import('data:text/javascript;base64,' + lyricsSrc.toString('base64')).then(({ parseLrc }) => {
  const L = parseLrc(['[ar:ABBA]', '[ti:Dancing Queen]', '[length: 03:52]', '', '[00:17.48]Ooh, you can dance\r', '[01:03.5][00:25.26] Having the time  of your life ',
    '[00:30.00]', 'no time here', '[02:01.123]<02:01.123>Word <02:02.00>sync', '[00:40:50][Chorus] stays'].join('\n'));
  ok(same(L.map(l => l.t), [17.48, 25.26, 30, 40.5, 63.5, 121.12]), 'lyrics: times in seconds, sorted, tags and untimed lines skipped');
  ok(L[0].text === 'Ooh, you can dance' && L[1].text === 'Having the time of your life' && L[4].text === L[1].text, 'lyrics: text trimmed, one line per time');
  ok(L[2].text === '' && L[3].text === '[Chorus] stays' && L[5].text === 'Word sync', 'lyrics: empty line kept as a break, brackets in the words kept, word timings dropped');
  ok(same(parseLrc(''), []) && same(parseLrc('[ar:x]\nplain words'), []), 'lyrics: nothing timed gives no lines');
}, e => ok(false, 'lyrics: src/lyrics.js loads (' + e.message + ')')).then(() => {
  require('./karaoke.test.js')(ok); require('./backup.test.js')(ok);
  console.log(fails ? `${fails} FAILED` : 'all pattern tests passed'); process.exit(fails ? 1 : 0);
});
