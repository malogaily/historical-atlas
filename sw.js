// Service worker: lets the atlas be installed and used offline.
//
// - The page's own files: network first, saved copy when offline (edits show up at once).
// - Border maps: saved once and served from the cache (they only change with a new BORDERS_CACHE name).
// - Map tiles you have looked at: saved, up to MAX_TILES.
// - Wikipedia is left alone (summaries are already kept in the browser's storage).
//
// The list and version between the markers are written by tools/update_sw.py.

// <precache>
const VERSION = 'dd82b9d2ef';
const PRECACHE = [
  './',
  'assets/favicon.svg',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png',
  'css/style.css',
  'data/areas.json',
  'data/battles.json',
  'data/corrections.json',
  'data/desc/ar.json',
  'data/desc/de.json',
  'data/desc/en.json',
  'data/desc/es.json',
  'data/desc/fa.json',
  'data/desc/fr.json',
  'data/desc/id.json',
  'data/desc/ru.json',
  'data/desc/tr.json',
  'data/desc/ur.json',
  'data/discoveries.json',
  'data/dynasties.json',
  'data/eras.json',
  'data/flags.json',
  'data/items.json',
  'data/journeys.json',
  'data/modern.json',
  'data/monuments.json',
  'data/names/ar.json',
  'data/names/de.json',
  'data/names/es.json',
  'data/names/fa.json',
  'data/names/fr.json',
  'data/names/id.json',
  'data/names/ru.json',
  'data/names/tr.json',
  'data/names/ur.json',
  'data/peoples.json',
  'data/photo_credits.json',
  'data/places.json',
  'data/polities.json',
  'data/religions.json',
  'data/rulers.json',
  'data/shapes/0.json',
  'data/shapes/1.json',
  'data/shapes/10.json',
  'data/shapes/11.json',
  'data/shapes/12.json',
  'data/shapes/13.json',
  'data/shapes/14.json',
  'data/shapes/15.json',
  'data/shapes/2.json',
  'data/shapes/3.json',
  'data/shapes/4.json',
  'data/shapes/5.json',
  'data/shapes/6.json',
  'data/shapes/7.json',
  'data/shapes/8.json',
  'data/shapes/9.json',
  'data/snapshots.json',
  'data/stats.json',
  'data/tours.json',
  'favicon.ico',
  'js/app.js',
  'js/calendar.js',
  'js/export.js',
  'js/favs.js',
  'js/globe.js',
  'js/i18n.js',
  'js/map.js',
  'js/morph.js',
  'js/names.js',
  'js/piper-worker.js',
  'js/search.js',
  'js/sheet.js',
  'js/speech.js',
  'js/theme.js',
  'js/timeline.js',
  'js/wiki.js',
  'locales/ar.json',
  'locales/de.json',
  'locales/en.json',
  'locales/es.json',
  'locales/fa.json',
  'locales/fr.json',
  'locales/id.json',
  'locales/index.json',
  'locales/ru.json',
  'locales/tr.json',
  'locales/ur.json',
  'manifest.webmanifest',
  'privacy.html',
  'vendor/fonts/Amiri-400-arabic.woff2',
  'vendor/fonts/Amiri-400-latin-ext.woff2',
  'vendor/fonts/Amiri-400-latin.woff2',
  'vendor/fonts/Amiri-700-arabic.woff2',
  'vendor/fonts/Amiri-700-latin-ext.woff2',
  'vendor/fonts/Amiri-700-latin.woff2',
  'vendor/fonts/fonts.css',
  'vendor/fonts/IBMPlexSansArabic-400-arabic.woff2',
  'vendor/fonts/IBMPlexSansArabic-400-latin-ext.woff2',
  'vendor/fonts/IBMPlexSansArabic-400-latin.woff2',
  'vendor/fonts/IBMPlexSansArabic-500-arabic.woff2',
  'vendor/fonts/IBMPlexSansArabic-500-latin-ext.woff2',
  'vendor/fonts/IBMPlexSansArabic-500-latin.woff2',
  'vendor/fonts/IBMPlexSansArabic-600-arabic.woff2',
  'vendor/fonts/IBMPlexSansArabic-600-latin-ext.woff2',
  'vendor/fonts/IBMPlexSansArabic-600-latin.woff2',
  'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/layers.png',
  'vendor/leaflet/leaflet.css',
  'vendor/leaflet/leaflet.js',
];
// </precache>

const SHELL_CACHE = `atlas-shell-${VERSION}`;
const BORDERS_CACHE = 'atlas-borders-2bc211e-i5km-p12';
const TILES_CACHE = 'atlas-tiles-v3'; // v3: the atlas's own tiles (assets/tiles) in place of Esri's
const MAX_TILES = 1500;
const VOICE_CACHE = 'atlas-voice-ar-v1'; // the built-in Arabic voice (js/piper-worker.js)
const KEEP = [SHELL_CACHE, BORDERS_CACHE, TILES_CACHE, VOICE_CACHE];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // One missing file should not stop the rest from being saved.
    await Promise.allSettled(PRECACHE.map((url) => save(cache, url)));
    await self.skipWaiting();
  })());
});

// Cloudflare answers privacy.html with a redirect to /privacy, and a browser refuses to open a saved
// page that was redirected: such an answer is saved as a plain one.
async function save(cache, url) {
  const res = await fetch(new Request(url, { cache: 'reload' }));
  if (!res.ok) return;
  await cache.put(url, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('atlas-') && !KEEP.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

// The page asks for every border map to be saved, after it has loaded.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-borders') return;
  event.waitUntil((async () => {
    const cache = await caches.open(BORDERS_CACHE);
    for (const url of event.data.urls || []) {
      if (await cache.match(url)) continue;
      try {
        const res = await fetch(url);
        if (res.ok) await cache.put(url, res);
      } catch { return; } // offline: try again next visit
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return; // worker/index.js: never saved

  if (url.pathname.endsWith('.geojson') || /\/assets\/relief(-2k)?\.jpg$/.test(url.pathname)) {
    event.respondWith(cacheFirst(req, BORDERS_CACHE));
  } else if (url.origin === self.location.origin && url.pathname.includes('/assets/tiles/')) {
    event.respondWith(tile(req, event));
  } else if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  }
});

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true })
      || (req.mode === 'navigate' ? await cache.match('./') : null);
    if (hit) return hit;
    throw err;
  }
}

// Saved tile at once if we have it (refreshed in the background), else the network.
async function tile(req, event) {
  const cache = await caches.open(TILES_CACHE);
  const hit = await cache.match(req);
  const refresh = fetch(req).then(async (res) => {
    if (res.ok) {
      await cache.put(req, res.clone());
      trim(cache);
    }
    return res;
  });
  if (hit) {
    event.waitUntil(refresh.catch(() => {}));
    return hit;
  }
  return refresh;
}

let trimming = false;
async function trim(cache) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
  } finally {
    trimming = false;
  }
}
