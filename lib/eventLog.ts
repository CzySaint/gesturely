import { useSyncExternalStore } from "react";

/** Errors and fallbacks since the page opened. Kept in memory only, and never holds user text. */
export interface LogEvent {
  id: number;
  at: string;
  area: "tracking" | "model" | "translate" | "voice" | "storage";
  message: string;
}

const MAX_EVENTS = 50;
const NONE: LogEvent[] = [];
let events: LogEvent[] = NONE;
let nextId = 1;
const listeners = new Set<() => void>();

export function logEvent(area: LogEvent["area"], message: string): void {
  events = [{ id: nextId++, at: new Date().toLocaleTimeString(), area, message }, ...events].slice(0, MAX_EVENTS);
  listeners.forEach((listener) => listener());
}

export const readEvents = () => events;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useEventLog = () => useSyncExternalStore(subscribe, readEvents, () => NONE);
