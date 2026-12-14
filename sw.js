// Bump this number on every update, or phones keep the old version
var CACHE_NAME = 'masroufi-cache-v5';

var CORE_ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './js/constants.js',
  './js/store.js',
  './js/parser.js',
  './js/charts.js',
  './js/backup.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CORE_ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  var pathname = url.pathname.toLowerCase();
  var isNetworkFirst =
    req.mode === 'navigate' ||
    pathname.endsWith('/') ||
    pathname.endsWith('/index.html') ||
    pathname.endsWith('.js') ||
    pathname.endsWith('.css');

  if (isNetworkFirst) {
    // Network-first for HTML, JS, and CSS so phones get updates on the next open
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then(function (networkRes) {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          var copy = networkRes.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return networkRes;
      }).catch(function () {
        return caches.match(req).then(function (cached) {
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return caches.match('./index.html').then(function (fallbackPage) {
              return fallbackPage || new Response('Offline', { status: 503, statusText: 'Offline' });
            });
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      })
    );
    return;
  }

  // Cache-first for static assets (icons, manifest)
  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (networkRes) {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          var copy = networkRes.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return networkRes;
      });
    })
  );
});
