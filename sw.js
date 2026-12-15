// Offline support: caches the whole app on first visit, then serves it from the cache.
// The cache name changes whenever any file changes, so a new deploy replaces the old copy.
const CACHE = 'bedrock-a7412e68d0';
const FILES = ["./", "index.html", "privacy.html", "engine.js", "pack.json", "pack-core1.json", "campaigns.json", "manifest.webmanifest", "fonts/fonts.css", "fonts/IBMPlexMono-500-latin-ext.woff2", "fonts/IBMPlexMono-500-latin.woff2", "fonts/IBMPlexSans-400-latin-ext.woff2", "fonts/IBMPlexSans-400-latin.woff2", "fonts/IBMPlexSans-500-latin-ext.woff2", "fonts/IBMPlexSans-500-latin.woff2", "fonts/IBMPlexSans-600-latin-ext.woff2", "fonts/IBMPlexSans-600-latin.woff2", "fonts/IBMPlexSans-700-latin-ext.woff2", "fonts/IBMPlexSans-700-latin.woff2", "fonts/VT323-400-latin-ext.woff2", "fonts/VT323-400-latin.woff2", "icons/apple-180.png", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Network first (so updates show up when online). If the network fails, or takes over 3 seconds
  // on a weak signal, the saved copy is used instead; the download still finishes and updates the cache.
  const cached = () => caches.match(e.request, {ignoreSearch: true}).then(r => r || caches.match('index.html'));
  const net = fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; });
  e.respondWith(new Promise(resolve => {
    let settled = false; const give = r => { if (!settled && r) { settled = true; resolve(r); } };
    const t = setTimeout(() => cached().then(give), 3000);
    net.then(r => { clearTimeout(t); give(r); }, () => { clearTimeout(t); cached().then(r => give(r || Response.error())); });
  }));
});
