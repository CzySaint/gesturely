"use client";

import type { ConnectionMode, TransportStatus } from "@/lib/wsClient";

interface ModeToggleProps {
  mode: ConnectionMode;
  status: TransportStatus;
  onChange: (nextMode: ConnectionMode) => void;
  compact?: boolean;
}

export function ModeToggle({ mode, status, onChange, compact = false }: ModeToggleProps) {
  const statusDot =
    status === "connected"
      ? "bg-emerald-400"
      : status === "connecting"
        ? "bg-cyan-400 animate-pulse"
        : "bg-amber-400";

  const statusText =
    status === "connected"
      ? "WS Live"
      : status === "connecting"
        ? "Connecting"
        : mode === "live"
          ? "Local Live"
          : "Demo Sim";

  return (
    <div className="inline-flex items-center gap-2">
      <div
        role="group"
        aria-label="Operating mode"
        className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900/90 p-0.5"
      >
        <button
          type="button"
          onClick={() => onChange("live")}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            mode === "live"
              ? "bg-cyan-400 text-zinc-950"
              : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          Live
        </button>
        <button
          type="button"
          onClick={() => onChange("demo")}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            mode === "demo"
              ? "bg-amber-400 text-zinc-950"
              : "text-zinc-400 hover:text-zinc-100"
          }`}
        >
          Demo
        </button>
      </div>

      {!compact && (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/70 px-2 py-1 font-mono text-[11px] text-zinc-300">
          <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
          {statusText}
        </span>
      )}
    </div>
  );
}
