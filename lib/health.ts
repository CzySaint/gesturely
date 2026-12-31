"use client";

import { useEffect, useState } from "react";

export interface Health {
  translate: { online: boolean; model: string | null };
  tts: { online: boolean; model: string | null };
}

/** Which online services this server has. null until it answers, and when offline. */
export function useHealth(): Health | null {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    fetch("/api/health")
      .then((response) => (response.ok ? response.json() : null))
      .then(setHealth)
      .catch(() => {});
  }, []);
  return health;
}

/** True when the browser says there is no network. */
export function useOffline(): boolean {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return offline;
}
