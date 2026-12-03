/* Split Tally service worker.
 * All URLs are built from the service worker scope, so the app works from any sub-path.
 * - index.html: network-first, cached copy when offline
 * - hashed assets (assets/): cache-first
 * - About pictures (EXTRA_URLS): cached together with index.html
 * - everything else (same-origin GET only): network-first with cache fallback
 */
'use strict';

var CACHE = 'split-tally-v1';
var CACHE_PREFIX = 'split-tally-';
var SCOPE = self.registration.scope;
var SCOPE_PATH = new URL(SCOPE).pathname;
var INDEX_URL = new URL('./', SCOPE).href;
var INDEX_PATHS = [SCOPE_PATH, SCOPE_PATH + 'index.html'];
var ASSETS_PATH = new URL('assets/', SCOPE).pathname;
var SELF_URL = self.location.href;
// Pictures on the About screen. They are not named in index.html, so they are cached explicitly.
var EXTRA_URLS = ['art-kiroween.svg', 'art-halloween.svg'].map(function (name) {
  return new URL(name, SCOPE).href;
});

function isCacheable(res) {
  return res && res.ok && res.type === 'basic' && !res.redirected;
}

// Absolute URLs of same-origin files that index.html references (scripts, styles, icons, manifest).
function urlsFromIndex(html) {
  var found = [];
  var re = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    try {
      var u = new URL(m[1], INDEX_URL);
      u.hash = '';
      if (u.origin !== self.location.origin) continue;
      if (u.pathname.indexOf(SCOPE_PATH) !== 0) continue;
      if (u.href === INDEX_URL || u.href === SELF_URL) continue;
      if (u.pathname.charAt(u.pathname.length - 1) === '/') continue;
      if (found.indexOf(u.href) === -1) found.push(u.href);
    } catch (e) { /* ignore unparsable URL */ }
  }
  return found;
}

// Lazy chunks named inside a cached script, so they work offline too.
function urlsFromScript(text, scriptUrl) {
  var found = [];
  var re = /(?:assets\/|\.\/)([A-Za-z0-9_.-]+\.(?:js|css))/g;
  var m;
  while ((m = re.exec(text)) !== null) {
    try {
      var u = m[0].indexOf('assets/') === 0 ? new URL(m[0], SCOPE) : new URL(m[0], scriptUrl);
      if (u.origin !== self.location.origin) continue;
      if (u.pathname.indexOf(ASSETS_PATH) !== 0) continue;
      if (/\/sw\.js$/.test(u.pathname)) continue; // the registration path is not a lazy chunk
      if (found.indexOf(u.href) === -1) found.push(u.href);
    } catch (e) { /* ignore unparsable URL */ }
  }
  return found;
}

async function cacheOne(cache, url, seen) {
  if (seen[url]) return;
  seen[url] = true;
  try {
    var res = await cache.match(url);
    if (!res) {
      var fresh = await fetch(url);
      if (!isCacheable(fresh)) return;
      await cache.put(url, fresh.clone());
      res = fresh;
    }
    if (/\.js$/.test(new URL(url).pathname)) {
      var text = await res.text();
      var nested = urlsFromScript(text, url);
      await Promise.all(nested.map(function (u) { return cacheOne(cache, u, seen); }));
    }
  } catch (e) { /* a missing asset is retried on the next online load */ }
}

// Stores index.html, caches every asset it references and drops assets it no longer references.
async function storeIndex(cache, response) {
  await cache.put(INDEX_URL, response.clone());
  var html = await response.text();
  var seen = {};
  var urls = urlsFromIndex(html);
  EXTRA_URLS.forEach(function (u) { if (urls.indexOf(u) === -1) urls.push(u); });
  await Promise.all(urls.map(function (u) { return cacheOne(cache, u, seen); }));
  var keys = await cache.keys();
  await Promise.all(keys.map(function (req) {
    var path = new URL(req.url).pathname;
    if (path.indexOf(ASSETS_PATH) === 0 && !seen[req.url]) return cache.delete(req);
    return undefined;
  }));
}

async function precache() {
  try {
    var cache = await caches.open(CACHE);
    var res = await fetch(INDEX_URL, { cache: 'reload' });
    if (!isCacheable(res)) return;
    await storeIndex(cache, res);
  } catch (e) { /* offline or server error: the next online navigation fills the cache */ }
}

self.addEventListener('install', function (event) {
  event.waitUntil(precache().then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name.indexOf(CACHE_PREFIX) === 0 && name !== CACHE) return caches.delete(name);
        return undefined;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

async function handleNavigation(event) {
  var request = event.request;
  var isIndex = INDEX_PATHS.indexOf(new URL(request.url).pathname) !== -1;
  try {
    var res = await fetch(request);
    if (isIndex && isCacheable(res)) {
      var copy = res.clone();
      event.waitUntil(caches.open(CACHE).then(function (cache) { return storeIndex(cache, copy); }).catch(function () {}));
    }
    return res;
  } catch (e) {
    var cached = await caches.match(INDEX_URL);
    if (cached) return cached;
    throw e;
  }
}

async function handleAsset(request) {
  var cached = await caches.match(request);
  if (cached) return cached;
  var res = await fetch(request);
  if (isCacheable(res)) {
    var copy = res.clone();
    caches.open(CACHE).then(function (cache) { return cache.put(request, copy); }).catch(function () {});
  }
  return res;
}

async function handleOther(request) {
  try {
    var res = await fetch(request);
    if (isCacheable(res)) {
      var copy = res.clone();
      caches.open(CACHE).then(function (cache) { return cache.put(request, copy); }).catch(function () {});
    }
    return res;
  } catch (e) {
    var cached = await caches.match(request);
    if (cached) return cached;
    throw e;
  }
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.href === SELF_URL) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
  } else if (url.pathname.indexOf(ASSETS_PATH) === 0) {
    event.respondWith(handleAsset(request));
  } else {
    event.respondWith(handleOther(request));
  }
});
