// Bump VERSION on every release: it is what makes installed phones pick up new files.
const VERSION = '2';
const PREFIX = 'am-manager-', CACHE = PREFIX + VERSION;
const FILES = ['./', 'manifest.webmanifest', 'css/app.css', 'sheet/code.js',
  ...['app', 'views', 'ui', 'store', 'sync', 'logic', 'qrcode'].map(f => `js/${f}.js`),
  ...['arabic', 'latin'].flatMap(s => [400, 500, 600].map(w => `fonts/plex-${s}-${w}.woff2`)),
  ...['icon-192', 'icon-512', 'maskable-512', 'apple-touch-icon', 'favicon'].map(i => `icons/${i}.png`)];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // the sync API is never cached
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
