// 換了卡片圖或新增檔案時，把版本號加一。
const CACHE = '7wd-solo-v6';
const FILES = [
  './', 'index.html', 'manifest.json', 'css/style.css', 'js/data.js', 'js/app.js',
  'assets/parchment.webp', 'assets/sym-dot.webp', 'assets/sym-triangle.webp',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/apple-touch-icon.png',
  'assets/cards/d-back.webp',
  'assets/cards/d-d01.webp',
  'assets/cards/d-d02.webp',
  'assets/cards/d-d03.webp',
  'assets/cards/d-d04.webp',
  'assets/cards/d-d05.webp',
  'assets/cards/d-d06.webp',
  'assets/cards/d-d07.webp',
  'assets/cards/d-d08.webp',
  'assets/cards/d-d09.webp',
  'assets/cards/d-d10.webp',
  'assets/cards/d-d11.webp',
  'assets/cards/d-d12.webp',
  'assets/cards/l-aristotle.webp',
  'assets/cards/l-back.webp',
  'assets/cards/l-bilkis.webp',
  'assets/cards/l-caesar.webp',
  'assets/cards/l-cleopatra.webp',
  'assets/cards/l-hammurabi.webp',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Pages and code: try the network first so updates show up, fall back to the cache offline.
// Card images never change: serve them from the cache.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
    return;
  }
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
