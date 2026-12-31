"use client";

import { useEffect } from "react";

/** Makes visited pages work offline. Production only: it would serve stale code in development. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID}`, { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .then(({ active }) => {
        // The first visit loads its files before the worker exists, so hand over the list.
        const files = performance.getEntriesByType("resource").map(({ name }) => name);
        active?.postMessage({ type: "keep", urls: [location.href, ...files] });
      })
      .catch(() => {});
  }, []);
  return null;
}
