// Offline support. Trackers, WASM and trained models are cached the first time they load.
// Keep ASSETS in step with ASSET_CACHE in lib/assets.ts.
const ASSETS = "gesturely-assets-mediapipe-1.4.0-onnx-1.31.1";
// The page registers /sw.js?v=<build>, so each release gets its own page cache.
const PAGES = `gesturely-pages-${new URL(location.href).searchParams.get("v") ?? "dev"}`;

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

/** Only this site's own files, and never answers of the server or the reviewer's page. */
function cacheable(url) {
  return url.origin === location.origin && !/^\/(api|review)(\/|$)/.test(url.pathname) && url.pathname !== "/sw.js";
}
const cacheFor = (url) => (url.pathname.startsWith("/vendor/") ? ASSETS : PAGES);

self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep" || !Array.isArray(event.data.urls)) return;
  event.waitUntil(
    Promise.all(
      [...new Set(event.data.urls)].map(async (address) => {
        const url = new URL(address);
        if (!cacheable(url)) return;
        const cache = await caches.open(cacheFor(url));
        if (!(await cache.match(url.href))) await cache.add(url.href).catch(() => {});
      })
    )
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || !cacheable(url)) return;
  // Build files have a content hash in their name, and ASSETS names the versions of the runtimes in
  // /vendor/, so these copies never go stale. A stalled network must not hold up a saved tracker.
  const fixed = /^\/(_next\/static|vendor)\//.test(url.pathname);
  event.respondWith(fixed ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  return (await caches.match(request)) ?? store(request);
}

async function networkFirst(request) {
  try {
    return await store(request);
  } catch (error) {
    const hit = await caches.match(request, { ignoreVary: true });
    if (hit) return hit;
    if (request.mode === "navigate") return offlinePage();
    throw error;
  }
}

async function store(request) {
  const response = await fetch(request);
  if (response.status === 200) {
    const copy = response.clone();
    caches.open(cacheFor(new URL(request.url))).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

function offlinePage() {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Offline | Gesturely</title><body style="margin:0;background:#dfe3e4;color:#14191b;font:1.125rem/1.55 system-ui;padding:3rem 1.5rem;max-width:34rem">
<h1 style="font-size:2rem;line-height:1.15;margin:0">This page is not saved yet</h1>
<p>You are offline, and this page has not been opened on this device before. Connect once to save it, or go to a page you have used.</p>
<p><a style="color:inherit;font-weight:700" href="/live">Live</a> <a style="color:inherit;font-weight:700;margin-left:1.5rem" href="/">Overview</a></p>
<p><button onclick="location.reload()" style="font:inherit;font-weight:600;padding:.6rem 1.1rem;border:1.5px solid #14191b;border-radius:6px;background:#fff;color:#14191b">Try again</button></p>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
