"use client";

import { useHealth } from "@/lib/health";

/** What this server has configured right now, from /api/health. */
export function OnlineStatus() {
  const health = useHealth();
  const rows = [
    ["Sentence polish", health?.translate],
    ["Cloud voice", health?.tts],
  ] as const;
  return (
    <dl className="mt-3 space-y-1.5 border-t border-zinc-800 pt-3 text-xs">
      {rows.map(([name, service]) => (
        <div key={name} className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-zinc-400">{name} (optional)</dt>
          <dd className="font-mono text-zinc-200">{!service ? "Checking..." : service.online ? service.model : "Off, runs on the device"}</dd>
        </div>
      ))}
    </dl>
  );
}
