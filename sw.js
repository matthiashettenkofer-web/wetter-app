// Service Worker: hält die App-Dateien offline bereit. Wetterdaten speichert app.js selbst.
const CACHE = 'wx-v42';
const SHELL = ['./', 'index.html', 'style.css', 'themes.css', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'}))))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if(u.origin !== location.origin) return; // API-Aufrufe nicht abfangen
  // Netz zuerst (damit Updates ankommen), sonst Cache
  // Seitenaufrufe (navigate) als einfache GET-Anfrage neu bauen: Safari mag Navigations-Requests mit Zusatzoptionen nicht immer
  const req = e.request.mode === 'navigate' ? new Request(e.request.url, {cache: 'no-cache', credentials: 'same-origin'}) : e.request;
  e.respondWith(fetch(req, e.request.mode === 'navigate' ? undefined : {cache: 'no-cache'}).then(r => {
    const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
