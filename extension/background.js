// Connects the Meca Bingo host page with the music player tab.
// The three lists below are written by tools/build_extension.py from players.json and site.config.json
const AMAZON = ['https://music.amazon.es/*', 'https://music.amazon.com/*', 'https://music.amazon.co.uk/*', 'https://music.amazon.de/*', 'https://music.amazon.fr/*', 'https://music.amazon.it/*'];   // players that can import a playlist and start it in shuffle
const PLAYERS = ['https://music.amazon.es/*', 'https://music.amazon.com/*', 'https://music.amazon.co.uk/*', 'https://music.amazon.de/*', 'https://music.amazon.fr/*', 'https://music.amazon.it/*', 'https://open.spotify.com/*', 'https://www.deezer.com/*', 'https://music.youtube.com/*', 'https://music.apple.com/*', 'https://beta.music.apple.com/*'];  // every supported music web player
const SITE = ['https://mecabingo.es/*', 'https://mecabingo.oscasais.es/*', 'https://develop-meca-bingo.oscasais.workers.dev/*', 'https://meca-bingo.oscasais.workers.dev/*'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function siteTabs() { return chrome.tabs.query({ url: SITE }); }
async function tellSite(msg) { for (const t of await siteTabs()) chrome.tabs.sendMessage(t.id, msg).catch(() => {}); }
async function playerTab() { const t = await chrome.tabs.query({ url: PLAYERS, audible: true }); return t[0] || (await chrome.tabs.query({ url: PLAYERS }))[0]; }
async function amazonTab() { return (await chrome.tabs.query({ url: AMAZON }))[0]; }
// only open https addresses whose host is one of the given match patterns ('https://<host>/*')
function allowedUrl(url, patterns) {
  if (typeof url !== 'string') return false;
  let u; try { u = new URL(url); } catch (e) { return false; }
  return u.protocol === 'https:' && patterns.some(p => new URL(p.replace('/*', '/')).hostname === u.hostname);
}

// open (or reuse) the Amazon tab in the background, wait until its script answers
async function openAmazon(url, cover) {
  let tab = await amazonTab();
  const target = url + (cover ? '#mbcover' : '');
  if (tab) await chrome.tabs.update(tab.id, { url: target });
  else tab = await chrome.tabs.create({ url: target, active: false });
  return whenReady(tab);
}
// wait (up to 30 s) until the player script in the tab answers; null if the tab was closed
async function whenReady(tab) {
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const t = await chrome.tabs.get(tab.id).catch(() => null);
    if (!t) return null;
    if (t.status === 'complete') { const r = await chrome.tabs.sendMessage(tab.id, { type: 'mb-status' }).catch(() => null); if (r) return tab; }
  }
  return tab;
}
// the extension's texts in the game's language (chrome.i18n only knows the browser's), for the player tab
const TEXTS = {};
async function texts(lang) {
  if (typeof lang !== 'string' || !/^[a-z]{2}$/.test(lang)) return undefined;
  if (!(lang in TEXTS)) TEXTS[lang] = fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`)).then(r => r.json())
    .then(j => Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v.message]))).catch(() => null);
  return (await TEXTS[lang]) || undefined;
}
async function focus(tabId) { try { const t = await chrome.tabs.update(tabId, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); } catch (e) {} }

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    switch (msg && msg.type) {
      // ---- from the host page (through bridge.js) ----
      case 'mb-import': {
        if (!allowedUrl(msg.url, AMAZON)) return reply({ ok: false, error: 'badurl' });
        const tab = await openAmazon(msg.url, true);
        if (!tab) return reply({ ok: false, error: 'notab' });
        const r = await chrome.tabs.sendMessage(tab.id, { type: 'mb-import', texts: await texts(msg.lang) }).catch(() => null);
        return reply(r || { ok: false, error: 'noscript' });
      }
      case 'mb-start': {
        if (!allowedUrl(msg.url, AMAZON)) return reply({ ok: false, error: 'badurl' });
        const host = sender.tab;
        await chrome.storage.session.set({ hostTab: host && host.id });
        let tab = await amazonTab();
        const { shown = [] } = await chrome.storage.session.get('shown');
        // Chrome only plays sound in a tab that has been on screen once: show it briefly (covered) the first time
        const mustShow = !tab || !shown.includes(tab.id);
        if (!tab || !(await chrome.tabs.sendMessage(tab.id, { type: 'mb-status' }).catch(() => null))) tab = await openAmazon(msg.url, true);
        if (!tab) return reply({ ok: false, error: 'notab' });
        if (mustShow) { await focus(tab.id); await chrome.storage.session.set({ shown: [...shown, tab.id] }); }
        const r = await chrome.tabs.sendMessage(tab.id, { type: 'mb-start', url: msg.url, texts: await texts(msg.lang) }).catch(() => null);
        if (host) await focus(host.id);
        return reply(r || { ok: false, error: 'noscript' });
      }
      case 'mb-open': {   // other players can't start a playlist: open it on screen once (so it may play sound), back to the host
        if (!allowedUrl(msg.url, PLAYERS)) return reply({ ok: false, error: 'badurl' });
        const host = sender.tab;
        await chrome.storage.session.set({ hostTab: host && host.id });
        // a new game reuses this player's tab from the last one, so there is only one music tab
        const old = (await chrome.tabs.query({ url: `https://${new URL(msg.url).hostname}/*` }))[0];
        const tab = await whenReady(old ? await chrome.tabs.update(old.id, { url: msg.url, active: true })
          : await chrome.tabs.create({ url: msg.url, active: true, ...(host ? { windowId: host.windowId } : {}) }));
        if (!tab) return reply({ ok: false, error: 'notab' });
        const { shown = [] } = await chrome.storage.session.get('shown');
        await chrome.storage.session.set({ shown: [...shown, tab.id] });
        chrome.tabs.sendMessage(tab.id, { type: 'mb-shuffle' }).catch(() => {});   // so the playlist plays in random order (Spotify)
        if (host) await focus(host.id);
        return reply({ ok: true });
      }
      case 'mb-control': {
        const tab = await playerTab();
        if (!tab) return reply({ ok: false, error: 'notab' });
        return reply((await chrome.tabs.sendMessage(tab.id, { type: 'mb-control', action: msg.action }).catch(() => null)) || { ok: false, error: 'noscript' });
      }
      case 'mb-getstate': {
        const tab = await playerTab();
        const r = tab ? await chrome.tabs.sendMessage(tab.id, { type: 'mb-status', game: !!sender.tab, texts: await texts(msg.lang) }).catch(() => null) : null;
        return reply({ player: !!tab, playing: !!(r && r.playing), track: (r && r.track) || null, signedOut: (r && r.signedOut) || null });
      }
      // ---- from the player tab (provider.js) ----
      case 'mb-track': tellSite({ type: 'mb-track', title: msg.title, artist: msg.artist, pos: msg.pos, dur: msg.dur, ts: msg.ts }); await chrome.storage.session.set({ heard: Date.now() }); return reply({ ok: true });
      case 'mb-pos': tellSite({ type: 'mb-pos', pos: msg.pos, dur: msg.dur, playing: msg.playing, ts: msg.ts }); return reply({ ok: true });
      case 'mb-state': tellSite({ type: 'mb-state', playing: msg.playing }); return reply({ ok: true });
      case 'mb-needtap': if (sender.tab) await focus(sender.tab.id); return reply({ ok: true });
      default: return reply({ ok: false });
    }
  })();
  return true;
});

// the music tab was closed: tell the host page
chrome.tabs.onRemoved.addListener(async () => { if (!(await playerTab())) tellSite({ type: 'mb-state', playing: false, player: false }); });
