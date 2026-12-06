// Meca Bingo Sync store pages: the one place for their links (host, landing footer, extension page).
(function () {
  const S = window.EXT_STORES = { edge: 'https://microsoftedge.microsoft.com/addons/detail/meca-bingo-sync/jdkejadbliplmenkjebcboggjpnaibpi',
    firefox: 'https://addons.mozilla.org/firefox/addon/meca-bingo/', chrome: 'https://chromewebstore.google.com/detail/kjefpodcfpmpoocaeliddebomimbckic' };
  // this browser's store page, or null where there is none (phones, Safari, others); Brave and Opera get Chrome's
  window.extStoreFor = ua => /Mobile|Android/.test(ua) ? null : /Edg\//.test(ua) ? S.edge
    : /Firefox\//.test(ua) ? S.firefox : /Chrome\//.test(ua) ? S.chrome : null;
})();
