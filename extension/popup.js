function setStatus(id, cls, text) { const e = document.getElementById(id); e.className = cls; e.textContent = text; }
const PLAYER_NAMES = 'Amazon Music, Spotify, Deezer, YouTube Music, Apple Music';  // written by tools/build_extension.py
const SITE = ['https://mecabingo.es/*', 'https://mecabingo.oscasais.es/*', 'https://develop-meca-bingo.oscasais.workers.dev/*', 'https://meca-bingo.oscasais.workers.dev/*'];
const _ = (k, s) => chrome.i18n.getMessage(k, s);
document.querySelectorAll('[data-i18n]').forEach(e => e.textContent = _(e.dataset.i18n));
document.querySelectorAll('[data-i18n-title]').forEach(e => e.title = _(e.dataset.i18nTitle));
document.documentElement.lang = chrome.i18n.getUILanguage();
async function draw() {
  const s = await chrome.runtime.sendMessage({ type: 'mb-getstate' }).catch(() => null);
  if (!s || !s.player) setStatus('player', 'no', _('noPlayer', PLAYER_NAMES));
  else if (s.playing) setStatus('player', 'ok', _('playing')); else setStatus('player', 'warn', _('paused'));
  const tg = document.getElementById('tg'); tg.textContent = s && s.playing ? '⏸' : '▶'; tg.classList.toggle('playing', !!(s && s.playing));
  // Firefox makes site access opt-in: without it the bridge never runs and the host page can't see the extension
  const access = await chrome.permissions.contains({ origins: SITE }).catch(() => true);
  document.getElementById('access').hidden = access && !allowed; document.getElementById('allow').hidden = access;
  if (!access) setStatus('accessMsg', 'no', _('noSiteAccess')); else if (allowed) setStatus('accessMsg', 'ok', _('reloadHost'));
  const site = access ? await chrome.tabs.query({ url: SITE }) : [];
  setStatus('site', site.length ? 'ok' : 'no', site.length ? _('hostOpen') : _('hostClosed'));
}
let allowed = false;   // access just granted here: the host page must be reloaded for the bridge to start
document.getElementById('allow').onclick = async () => { allowed = await chrome.permissions.request({ origins: SITE }).catch(() => false); draw(); };
document.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => { await chrome.runtime.sendMessage({ type: 'mb-control', action: b.dataset.a }); setTimeout(draw, 400); });
draw(); setInterval(draw, 1000);
