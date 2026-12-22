// Offline use: the app's own files are kept, and each poster once it has been seen.
const VERSION = 'dev'; // the build writes the commit here
const SHELL = 'anime-shelf-' + VERSION;
const COVERS = 'anime-shelf-covers';
const FILES = [
  './', 'boot.js', 'style.css', 'app.js', 'manifest.webmanifest', 'fonts/nunito.woff2', 'icons/app-192.png', 'icons/app-512.png',
  'art/welcome.webp', 'art/sit.webp', 'art/hero.webp', 'art/yes.webp', 'art/no.webp', 'art/maybe.webp', 'art/winter.webp', 'art/spring.webp', 'art/summer.webp', 'art/fall.webp', 'art/face.webp', 'art/face-yes.webp', 'art/face-no.webp', 'art/face-maybe.webp',
  'ui/dom.js', 'ui/prefs.js', 'ui/install.js', 'views/shelf.js', 'views/search.js', 'views/detail.js', 'views/importer.js', 'views/backup.js', 'views/seasons.js', 'views/more.js', 'views/sync.js', 'views/chat.js', 'views/join.js', 'lib/assistant.js', 'lib/franchise.js', 'lib/suggest.js', 'lib/stories.js', 'lib/sync.js', 'vendor/cloud.js', 'lib/parse.js', 'lib/keys.js', 'lib/anilist.js', 'lib/finder.js', 'lib/posters.js', 'lib/shelf.js', 'lib/store.js', 'lib/keep.js', 'lib/stats.js', 'lib/import.js'];

self.addEventListener('install', event => event.waitUntil(
  caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));

// Other sites of this account share the origin, so only this app's caches are touched.
self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('anime-shelf-') && k !== SHELL && k !== COVERS).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

async function cover(request) {
  const cache = await caches.open(COVERS);
  const kept = await cache.match(request.url);
  if (kept) return kept;
  const res = await fetch(request);
  if (res.ok) cache.put(request.url, res.clone());
  return res;
}

// The files of one version were stored together and are served together. Taking some from the network and
// some from the cache could mix two versions on a slow connection, and then the app would not start at all.
// A new version is downloaded whole by the browser and used from the next start.
async function shell(request) {
  const cache = await caches.open(SHELL);
  const key = request.mode === 'navigate' ? './' : request;
  return (await cache.match(key, { ignoreSearch: true })) || fetch(request);
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === 'https://s4.anilist.co') return event.respondWith(cover(request));
  if (url.origin === location.origin && url.pathname.startsWith(new URL('./', location).pathname)) event.respondWith(shell(request));
});
