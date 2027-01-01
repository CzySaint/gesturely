import { useSyncExternalStore } from "react";

export type Route = "/api/translate" | "/api/tts";

/** One request to an online service, or one that was stopped before it left. Memory only. */
export interface Outbound {
  id: number;
  at: string;
  route: Route;
  /** Exactly the JSON body. null if the request was blocked, because then nothing was built for sending. */
  payload: unknown;
  status: "waiting" | "online" | "fallback" | "blocked";
  latencyMs: number | null;
  /** Why it fell back or was blocked */
  note: string | null;
}

const MAX_KEPT = 10;
const NONE: Outbound[] = [];
let sent: Outbound[] = NONE;
let nextId = 1;
const listeners = new Set<() => void>();

const publish = (next: Outbound[]) => {
  sent = next.slice(0, MAX_KEPT);
  listeners.forEach((listener) => listener());
};
const add = (entry: Omit<Outbound, "id" | "at">) => {
  const id = nextId++;
  publish([{ id, at: new Date().toLocaleTimeString(), ...entry }, ...sent]);
  return id;
};

/** Records a request as it leaves. Call the returned function once with the outcome. */
export function startOutbound(route: Route, payload: unknown) {
  const startedAt = performance.now();
  const id = add({ route, payload, status: "waiting", latencyMs: null, note: null });
  return (status: "online" | "fallback", note: string | null = null) =>
    publish(
      sent.map((entry) => (entry.id === id ? { ...entry, status, note, latencyMs: performance.now() - startedAt } : entry))
    );
}

/** Records that something was kept on the device. Never pass the private text itself. */
export const blockOutbound = (route: Route, note: string) =>
  void add({ route, payload: null, status: "blocked", latencyMs: null, note });

export const readOutbound = () => sent;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useOutbound = () => useSyncExternalStore(subscribe, readOutbound, () => NONE);
