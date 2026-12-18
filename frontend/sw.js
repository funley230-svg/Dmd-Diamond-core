/* Offline cache for the app shell. API calls are never cached, so ledger data is always fresh. */
'use strict';
var CACHE = 'mdimer-shell-v3';
var SHELL = ['./', 'index.html', 'css/app.css', 'js/sha256.js', 'js/guardian-rules.js', 'js/engine.js', 'js/api.js', 'js/chain.js', 'js/market.js', 'js/ui.js', 'js/views.js', 'js/app.js',
  'manifest.webmanifest', 'assets/icons/icon.svg', 'assets/icons/logo.svg', 'assets/icons/icon-192.png', 'assets/icons/favicon-32.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/api/') === 0) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req).then(function (hit) { return hit || caches.match('index.html'); }); }));
});
