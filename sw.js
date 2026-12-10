// ImageForge service worker: offline-first, but it never pins an old version.
// Assets are served from the cache and refreshed in the background, so a new
// deploy shows up on the next load without the user clearing anything.
const CACHE = 'imageforge-v53';
const FILES = ['./', './index.html', './about.html', './style.css', './presets.js', './core.js',
  './render.js', './tools.js', './frame.js', './panels.js', './camera.js', './app.js', './save.js',
  './lens.html', './lens.js',
  './fonts/noto-kufi-arabic.woff2', './fonts/forge-mono.woff2',
  './manifest.webmanifest', './icon.svg',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The page asks for style.css?v=49 and app.js?v=47, while the install list holds
// the same files without the query. Match ignoring the query, or an offline
// phone finds nothing and opens a blank editor.
function matchCached(req) {
  return caches.match(req, { ignoreSearch: true });
}

// network-first: a new deploy shows up on the very next load, and the cache
// only answers when the phone is offline (or the network fails mid-load).
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-store' }).then(res => {
      if (res && res.status === 200 && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }).catch(() => matchCached(e.request).then(hit => {
      if (hit) return hit;
      if (e.request.mode === 'navigate') return matchCached('./index.html').then(p => p || Response.error());
      return Response.error();
    }))
  );
});
