// Generic service worker: nothing in here depends on the app's version or its file list, so it
// never needs editing when the app changes.
//
//  - Network first: every load fetches the current files, so a new deploy shows up on the next
//    load instead of the one after. The browser revalidates with the server, so unchanged files
//    cost almost nothing.
//  - Offline, or on a weak connection: if the network does not answer within a few seconds, the
//    copy saved from the last good load is used instead. The network request carries on in the
//    background and refreshes that copy.
//  - Everything the app fetches is saved as it is used, so new files need no list. PRECACHE only
//    makes the first install work offline straight away.
//  - The cache is named after this worker's own scope, so other sites on the same host are left
//    alone, and the name never changes.

const CACHE = 'app:' + self.registration.scope;
const PRECACHE = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const SLOW_MS = 4000;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // one at a time and individually forgiving: a missing file must not stop the install
      Promise.all(PRECACHE.map((url) =>
        fetch(new Request(url, { cache: 'reload' }))
          .then((res) => (res && res.ok ? cache.put(url, res) : null))
          .catch(() => null)
      ))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // clear out the cache the earlier, hand-versioned worker left behind
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('millplan-web-')).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

function saved(request) {
  return caches.match(request, { ignoreSearch: true }).then((hit) => {
    if (hit) return hit;
    return request.mode === 'navigate' ? caches.match('./index.html') : undefined;
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const sameOrigin = new URL(request.url).origin === self.location.origin;

  event.respondWith(new Promise((resolve) => {
    let answered = false;
    const answer = (res) => { if (!answered && res) { answered = true; resolve(res); return true; } return false; };

    // slow network: fall back to the saved copy if there is one, otherwise keep waiting
    const timer = setTimeout(() => { saved(request).then(answer); }, SLOW_MS);

    // 'no-cache' = ask the server whether the file changed instead of trusting the browser's
    // own HTTP cache (GitHub Pages lets that go stale for ten minutes)
    fetch(request, sameOrigin ? { cache: 'no-cache' } : undefined)
      .then((res) => {
        clearTimeout(timer);
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        answer(res);
      })
      .catch(() => {
        clearTimeout(timer);
        saved(request).then((hit) => { if (!answer(hit)) answer(Response.error()); });
      });
  }));
});
