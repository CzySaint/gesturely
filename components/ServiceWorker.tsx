"use client";

import { useEffect } from "react";
import { logEvent } from "@/lib/eventLog";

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
        logEvent("cache", "Offline worker is active");
      })
      .catch(() => logEvent("cache", "The offline worker could not start, so this visit needs a connection", "error"));
  }, []);
  return null;
}
