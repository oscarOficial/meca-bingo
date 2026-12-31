// Reading a public playlist from its link: shared by the host screen and the paper cards page.
// Amazon Music has no public API: the Meca Bingo Sync extension reads the list from an Amazon Music tab.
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
  // Amazon only draws the songs on screen, and a tab nobody sees doesn't scroll: read there, a long list stops after a few songs.
  // So the list opens in a window of its own, on top, where the extension finds it and reads it.
  // ask(type, data, ms): a request to the extension. Call it from a click, or the browser blocks the window
  const AMAZON = /^https:\/\/music\.amazon\.(es|com|co\.uk|de|fr|it)\//i;   // the extension's (extension/players.json)
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function askAmazon(url, T, ask) {
    const link = url.replace(/^http:/i, 'https:').replace(/#.*/, '');
    if (!AMAZON.test(link)) return ask('import', { url });   // the extension says no
    const w = Math.max(700, Math.round(screen.availWidth / 2)), left = (screen.availLeft || 0) + Math.max(0, screen.availWidth - w);
    // #mbcover: the extension hides the page while it reads
    const win = open(link + '#mbcover', 'mbAmazon', `popup,width=${w},height=${screen.availHeight},left=${left},top=${screen.availTop || 0}`);
    if (!win) throw fail(() => T().amazonBlocked);
    try { win.focus(); } catch (e) {}
    // the extension opens a hidden tab if it doesn't find this one yet: wait until it sees a player. A player already there
    // at the first try may be another tab, so give the window time to load
    const seen = async () => (await ask('getState', {}, 2000)).player;
    if (await seen()) await sleep(3000);
    else for (const until = Date.now() + 15000; Date.now() < until && !(await seen());) await sleep(300);
    const r = await ask('import', { url: link });
    if (r.ok && r.tracks && r.tracks.length) win.close();   // else it stays open, to sign in or look at the list
    return r;
  }
  G.PLAYLISTS = { load, fail, isAmazon, askAmazon };
})(window);
