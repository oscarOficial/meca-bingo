// Reading a public playlist from its link: shared by the host screen and the paper cards page.
(function (G) {
  const isAmazon = u => /^https?:\/\/music\.amazon\./i.test(u || '');
  // text: the message for the person, a function so it follows a language change; provider and code: for the host's stats
  const fail = (text, provider, code) => Object.assign(new Error(text()), { text, provider, code });
  // T: the page's current texts; readAmazon(url): asks the extension, only it can read Amazon Music
  async function load(url, T, readAmazon) {
    if (isAmazon(url)) return readAmazon(url);
    let r, d;
    try { r = await fetch('/api/playlist?url=' + encodeURIComponent(url)); d = await r.json(); } catch (e) { throw fail(() => T().errNetwork); }
    if (!r.ok) {
      const prov = () => T().providers[d.provider] || '';
      if (d.detail) console.warn('playlist import:', d.detail);
      throw fail(() => d.error === 'unsupported' ? T().errUnsupported : d.error === 'empty' ? T().errEmpty(prov()) : T().errFailed(prov()), d.provider || 'unknown', d.error || 'failed');
    }
    return { title: d.title, provider: d.provider, tracks: d.tracks, note: d.note, url: d.url || url };
  }
  G.PLAYLISTS = { load, fail };
})(window);
