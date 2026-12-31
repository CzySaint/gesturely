// Offline support. Trackers, WASM and trained models are cached the first time they load.
// Keep ASSETS in step with ASSET_CACHE in lib/assets.ts.
const ASSETS = "gesturely-assets-v1";
const PAGES = "gesturely-pages-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("gesturely-") && name !== ASSETS && name !== PAGES) await caches.delete(name);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Translation and speech requests are never cached.
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Build files have a content hash in their name, so a cached copy never goes stale.
  event.respondWith(url.pathname.startsWith("/_next/static/") ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  return (await caches.match(request)) ?? store(request, PAGES);
}

async function networkFirst(request) {
  try {
    return await store(request, new URL(request.url).pathname.startsWith("/vendor/") ? ASSETS : PAGES);
  } catch (error) {
    const hit = await caches.match(request, { ignoreVary: true });
    if (hit) return hit;
    throw error;
  }
}

async function store(request, name) {
  const response = await fetch(request);
  if (response.status === 200) {
    const copy = response.clone();
    caches.open(name).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}
