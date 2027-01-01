"use client";

import { useCallback, useEffect, useState } from "react";

export interface Health {
  translate: { online: boolean; model: string | null };
  tts: { online: boolean; model: string | null };
}

export type HealthCheck =
  | { status: "checking"; health: null }
  | { status: "ok"; health: Health }
  | { status: "unreachable"; health: null };

const LIMIT_MS = 6000;

async function fetchHealth(): Promise<Health | null> {
  try {
    const response = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(LIMIT_MS) });
    return response.ok ? ((await response.json()) as Health) : null;
  } catch {
    return null;
  }
}

/** Which online services this server has. Always settles, so nothing waits forever. */
export function useHealth(): HealthCheck & { retry: () => void } {
  const [check, setCheck] = useState<HealthCheck>({ status: "checking", health: null });
  const retry = useCallback(() => {
    setCheck({ status: "checking", health: null });
    void fetchHealth().then((health) => setCheck(health ? { status: "ok", health } : { status: "unreachable", health: null }));
  }, []);
  useEffect(retry, [retry]);
  return { ...check, retry };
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
