// Garde une copie de l'application sur l'appareil pour qu'elle s'ouvre même sans réseau.
// Les demandes au serveur (Apps Script) ne passent pas par ici.
const CACHE = 'bar-v0.13.0';
const FICHIERS = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/pwa-192x192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Réseau d'abord (pour recevoir les mises à jour), copie locale si pas de réseau.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      // no-cache : redemande toujours au serveur s'il y a une version plus récente
      const rep = await fetch(e.request, { signal: ctrl.signal, cache: 'no-cache' });
      clearTimeout(t);
      if (rep.ok) (await caches.open(CACHE)).put(e.request, rep.clone());
      return rep;
    } catch (err) {
      const copie = await caches.match(e.request, { ignoreSearch: true });
      return copie || caches.match('index.html');
    }
  })());
});
