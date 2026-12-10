// Laterano Study - Unified Service Worker (Offline Cache & Fresh Data Sync)
const CACHE_NAME = 'hihi-note-v2.16-neobrutalism';
const CACHE_PREFIX = 'hihi-note-';
const STATIC_ASSETS = [
  './',
  './hihi-leaderboard.js',
  './hihi-monitor.js',
  './index.html',
  './hihi-phiquiz.css',
  './laterano-pwa.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        STATIC_ASSETS.map((asset) =>
          fetch(new Request(asset, { cache: 'no-cache' }))
            .then((res) => (res && res.ok ? cache.put(asset, res) : null))
            .catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => (key.startsWith(CACHE_PREFIX) || key.startsWith('hihi-study-')) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (event.request.headers.has('range')) return;
  const url = new URL(event.request.url);

  // Tuyệt đối không cache API dữ liệu hoặc file đính kèm riêng tư của luuhihi trong Service Worker
  if (url.hostname === 'luuhihi.ngxuanhai123.workers.dev') return;
  if (url.pathname.endsWith('.mp3') || url.pathname.endsWith('.m4a')) return;

  if (
    url.hostname.includes('fonts.') ||
    url.hostname.includes('cdnjs.') ||
    url.pathname.endsWith('.webmanifest') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.webp') ||
    url.pathname.endsWith('.svg')
  ) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request)
          .then((response) => {
            if (response && response.status === 200) {
              const clone = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 504, statusText: 'Offline' }));
      })
    );
    return;
  }

  const networkReq = url.origin === self.location.origin
    ? new Request(event.request.url, { cache: 'no-cache' })
    : event.request;
  event.respondWith(
    fetch(networkReq)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          const cacheTarget = (event.request.mode === 'navigate' && url.origin === self.location.origin && url.searchParams.has('note'))
            ? new Request('./index.html')
            : event.request;
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheTarget, clone));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html').then((fallback) => fallback || new Response('', { status: 504, statusText: 'Offline' }));
          }
          return new Response('', { status: 504, statusText: 'Offline' });
        })
      )
  );
});
