// A saved game chosen on the landing page, on its way to host.html: kept in this browser (IndexedDB, as it can be too big for other stores
// because of the photos) and deleted as soon as it is taken. Nothing is uploaded.
(function () {
  const run = (mode, fn) => new Promise(res => {
    let r; try { r = indexedDB.open('meca-handoff', 1); } catch (e) { return res(null); }
    r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onerror = () => res(null);
    r.onsuccess = () => { const d = r.result, tx = d.transaction('f', mode), out = fn(tx.objectStore('f')); tx.oncomplete = () => { d.close(); res(out.result); }; tx.onerror = tx.onabort = () => { d.close(); res(null); }; };
  });
  window.HANDOFF = {
    put: text => run('readwrite', s => s.put(text, 'game')),
    take: () => run('readwrite', s => { const q = s.get('game'); q.onsuccess = () => s.delete('game'); return q; })
  };
})();
