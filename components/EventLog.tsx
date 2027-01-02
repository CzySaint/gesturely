"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { filterEvents, LOG_AREAS, useEventLog, type LogFilter } from "@/lib/eventLog";
import { download } from "@/lib/format";
import { Section } from "./ui/Layout";

const NAMES: Record<LogFilter, string> = {
  all: "All",
  tracking: "Tracking",
  model: "Model",
  api: "API",
  privacy: "Privacy",
  cache: "Cache",
  error: "Error",
};
const FILTERS: LogFilter[] = ["all", ...LOG_AREAS, "error"];

/** What the app did since it was opened. Kept in memory, and never holds what anyone signed or typed. */
export function EventLog() {
  const events = useEventLog();
  const [filter, setFilter] = useState<LogFilter>("all");
  const shown = filterEvents(events, filter);
  return (
    <Section
      title="Event log"
      aside={
        <button
          type="button"
          className="key"
          disabled={!shown.length}
          onClick={() => download("gesturely-events.json", [JSON.stringify(shown, null, 2)])}
        >
          <Download aria-hidden /> Export JSON
        </button>
      }
    >
      <div role="group" aria-label="Show events about" className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map((name) => {
          const count = filterEvents(events, name).length;
          return (
            <button key={name} type="button" className="key min-h-9 px-2.5 py-1 text-sm pointer-coarse:min-h-11" aria-pressed={filter === name} onClick={() => setFilter(name)}>
              {NAMES[name]} <span className="font-mono text-xs">{count}</span>
            </button>
          );
        })}
      </div>
      <ol tabIndex={0} aria-label="Events, newest first" className="h-72 overflow-y-auto border-y border-hair bg-panel px-3">
        {shown.map(({ id, at, area, level, message }) => (
          <li key={id} className="grid grid-cols-[minmax(0,1fr)] gap-x-4 border-b border-hair py-1.5 text-sm sm:grid-cols-[10.5rem_minmax(0,1fr)]">
            <span className="font-mono text-xs text-soft sm:pt-px">{at} {NAMES[area]}</span>
            <span className={level === "error" ? "font-semibold text-error" : ""}>{level === "error" && "Error: "}{message}</span>
          </li>
        ))}
        {!shown.length && (
          <li className="py-3 text-sm text-soft">
            {events.length ? "No events of this kind since the app was opened." : "Nothing has happened since the app was opened. Start the camera to see events."}
          </li>
        )}
      </ol>
    </Section>
  );
}
