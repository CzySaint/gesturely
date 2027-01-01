import { useSyncExternalStore } from "react";

export const LOG_AREAS = ["tracking", "model", "api", "privacy", "cache"] as const;
export type LogArea = (typeof LOG_AREAS)[number];

/**
 * What the app did since the page opened. Kept in memory only, and never holds user text:
 * say that a sign was added, not which one.
 */
export interface LogEvent {
  id: number;
  /** Local clock time, for reading */
  at: string;
  /** ISO time, for the exported file */
  time: string;
  area: LogArea;
  level: "info" | "error";
  message: string;
}

const MAX_EVENTS = 200;
const NONE: LogEvent[] = [];
let events: LogEvent[] = NONE;
let nextId = 1;
const listeners = new Set<() => void>();

export function logEvent(area: LogArea, message: string, level: LogEvent["level"] = "info"): void {
  const now = new Date();
  events = [
    { id: nextId++, at: now.toLocaleTimeString(), time: now.toISOString(), area, level, message },
    ...events,
  ].slice(0, MAX_EVENTS);
  listeners.forEach((listener) => listener());
}

export const readEvents = () => events;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useEventLog = () => useSyncExternalStore(subscribe, readEvents, () => NONE);

export type LogFilter = "all" | LogArea | "error";
export const filterEvents = (all: LogEvent[], filter: LogFilter) =>
  filter === "all" ? all : all.filter(({ area, level }) => (filter === "error" ? level === "error" : area === filter));
