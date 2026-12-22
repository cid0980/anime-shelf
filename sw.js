// Offline use: the app's own files are kept, and each poster once it has been seen.
const VERSION = 'dev'; // the build writes the commit here
const SHELL = 'anime-shelf-' + VERSION;
const COVERS = 'anime-shelf-covers';
const FILES = [
  './', 'style.css', 'app.js', 'manifest.webmanifest', 'fonts/nunito.woff2', 'icons/app-192.png', 'icons/app-512.png',
  'art/welcome.webp', 'art/sit.webp', 'art/yes.webp', 'art/no.webp', 'art/maybe.webp', 'art/winter.webp', 'art/spring.webp', 'art/summer.webp', 'art/fall.webp', 'art/face.webp', 'art/face-yes.webp', 'art/face-no.webp', 'art/face-maybe.webp',
  'ui/dom.js', 'ui/prefs.js', 'ui/install.js', 'views/shelf.js', 'views/search.js', 'views/detail.js', 'views/importer.js', 'views/backup.js', 'views/seasons.js', 'views/more.js', 'views/sync.js', 'views/chat.js', 'views/join.js', 'lib/assistant.js', 'lib/franchise.js', 'lib/stories.js', 'lib/sync.js', 'vendor/cloud.js', 'lib/parse.js', 'lib/keys.js', 'lib/anilist.js', 'lib/finder.js', 'lib/posters.js', 'lib/shelf.js', 'lib/store.js', 'lib/stats.js', 'lib/import.js'];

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

// Newest first: the network, but fall back to the kept copy when it is slow or gone.
async function shell(request) {
  const cache = await caches.open(SHELL);
  const key = request.mode === 'navigate' ? './' : request;
  const network = fetch(request, { cache: 'no-cache' }).then(res => {
    if (res.ok) cache.put(key, res.clone());
    return res;
  });
  const quick = await Promise.race([network.catch(() => null), new Promise(done => setTimeout(done, 2500, null))]);
  return quick || (await cache.match(key, { ignoreSearch: true })) || network;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === 'https://s4.anilist.co') return event.respondWith(cover(request));
  if (url.origin === location.origin && url.pathname.startsWith(new URL('./', location).pathname)) event.respondWith(shell(request));
});
