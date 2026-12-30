// Karaoke: song names out of video names, and which video goes with each song. Run by tests/patterns.test.js
require('../public/js/game.js'); require('../public/js/karaoke-match.js'); const K = globalThis.KMATCH;
module.exports = ok => {
  const names = [
    ['La Oreja De Van Gogh - Rosas (Karaoke instrumental)', 'Rosas', 'La Oreja De Van Gogh'],
    ['Pereza - Princesas LETRA (INSTRUMENTAL KARAOKE) ISRC: ES54I0324549', 'Princesas', 'Pereza'],
    ['Melody - Esa diva (Karaoke) | Letra instrumental', 'Esa diva', 'Melody'],
    ['Dani Fernandez - Me has invitado a bailar Karaoke', 'Me has invitado a bailar', 'Dani Fernandez'],
    ['Saturno - Pablo Alboran -  LETRA ( INSTRUMENTAL KARAOKE )', 'Pablo Alboran', 'Saturno'],
    ['KARAOKE La Bachata Manuel Turizo', 'La Bachata Manuel Turizo', ''],
    ['A Puro Dolor - Karaoke mujer', 'A Puro Dolor', ''],
    ['Sobreviviré (Karaoke Version) (In The Style Of Monica Naranjo)', 'Sobreviviré', 'Monica Naranjo'],
    ['I Will Survive in the Style of "Gloria Gaynor" karaoke video with lyrics (no lead vocal)', 'I Will Survive', 'Gloria Gaynor'],
    ['ABBA - Dancing Queen (Karaoke Version)', 'Dancing Queen', 'ABBA'],
    ['Karaoke', 'Karaoke', '']
  ];
  for (const [n, title, artist] of names) { const r = K.cleanName(n, 'KaraokeMedia'); ok(r.title === title && r.artist === artist, `karaoke name: ${n} → ${r.title} / ${r.artist}`); }

  for (const s of ['https://www.youtube.com/watch?v=nPvWvXFaCfM&list=PL1', 'youtu.be/nPvWvXFaCfM?si=x', 'https://m.youtube.com/watch?v=nPvWvXFaCfM', 'https://www.youtube.com/embed/nPvWvXFaCfM', 'nPvWvXFaCfM'])
    ok(K.videoId(s) === 'nPvWvXFaCfM', 'video id: ' + s);
  for (const s of ['', 'https://example.com/watch?v=nPvWvXFaCfM', 'https://www.youtube.com/playlist?list=PL1', 'hello']) ok(K.videoId(s) === null, 'not a video: ' + s);

  const songs = [{ title: 'Macarena - Bayside Boys Remix', artist: 'Los del Río' }, { title: 'Dancing Queen', artist: 'ABBA' }, { title: 'Viva', artist: 'Some Band' }, { title: 'La Flaca', artist: 'Jarabe de Palo' }, { title: 'Bailando (feat. Descemer Bueno)', artist: 'Enrique Iglesias, Descemer Bueno' }];
  const videos = [{ id: 'a', name: 'Macarena, Los del Rio, Karaoke' }, { id: 'b', name: 'Abba - Dancing Queen ( Karaoke Version )' }, { id: 'c', name: 'La Flaca - Jarabe De Palo - LETRA (INSTRUMENTAL KARAOKE)' }, { id: 'd', name: 'Another song (Karaoke)' }, { id: 'e', name: 'Bailando - Karaoke' }];
  const { rows, extra } = K.match(songs, videos), id = i => rows[i].video && rows[i].video.id;
  ok(id(0) === 'a' && rows[0].sure, 'match: accents and version'); ok(id(1) === 'b' && rows[1].sure, 'match: other capitals');
  ok(id(2) === null, 'match: no video for a song that has none'); ok(id(3) === 'c' && rows[3].title === 'La Flaca', 'match: a swapped name keeps the song’s own title');
  ok(id(4) === 'e' && !rows[4].sure, 'match: without the artist it is not sure'); ok(extra.length === 1 && extra[0].id === 'd', 'match: the video left over');
  ok(!K.looksKaraoke({ name: 'ABBA - Dancing Queen (Official Video)' }) && K.looksKaraoke({ name: 'X (Karaoke)' }) && !K.looksKaraoke({ name: 'Macarena (Karaoke Version)', channel: 'Band - Topic' }), 'looks like a karaoke');
  ok(K.lines(songs.slice(0, 2)) === 'Los del Río - Macarena karaoke\nABBA - Dancing Queen karaoke', 'lines for the converter');
};
