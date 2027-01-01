"use client";

import type { ReactNode } from "react";
import type { GestureTracker } from "@/lib/useGestureTracker";
import type { ModelState } from "@/lib/useRecognizer";
import { formatFps } from "@/lib/format";
import { ProblemHelp, StartSteps, StatusBadge } from "./Status";

/** Four corners that mark where hands should stay. Brighter while a hand is being tracked. */
export function FrameLines({ inset = "inset-x-[7%] bottom-[7%] top-[3.25rem]", seen = false }: { inset?: string; seen?: boolean }) {
  const corner = `absolute h-7 w-7 transition-colors ${seen ? "border-white" : "border-white/45"}`;
  return (
    <div aria-hidden className={`pointer-events-none absolute ${inset}`}>
      <span className={`${corner} left-0 top-0 border-l-2 border-t-2`} />
      <span className={`${corner} right-0 top-0 border-r-2 border-t-2`} />
      <span className={`${corner} bottom-0 left-0 border-b-2 border-l-2`} />
      <span className={`${corner} bottom-0 right-0 border-b-2 border-r-2`} />
    </div>
  );
}

/**
 * The camera picture with the tracked skeleton on top. Every state says what it is: off, starting,
 * blocked, simulated or live. Mirroring is display only; data is never mirrored.
 */
export function Viewfinder({
  tracker,
  model = null,
  mirrored = false,
  className = "",
  frame,
  off = "Press Start camera. The video stays on this device.",
  children,
}: {
  tracker: GestureTracker;
  model?: ModelState | null;
  mirrored?: boolean;
  className?: string;
  /** Position of the frame lines, as inset classes */
  frame?: string;
  /** Shown while the camera is off */
  off?: ReactNode;
  children?: ReactNode;
}) {
  const { phase, telemetry, problem, packet, cameraActive } = tracker;
  const hands = packet?.normalized.handCount ?? 0;
  const starting = phase === "asking" || phase === "downloading" || phase === "warming";
  return (
    <div className={`optic relative overflow-hidden rounded-[6px] ${className}`}>
      <video
        ref={tracker.videoRef}
        playsInline
        muted
        aria-label="Camera picture"
        className={`absolute inset-0 h-full w-full object-cover ${mirrored ? "scale-x-[-1]" : ""} ${cameraActive ? "" : "invisible"}`}
      />
      <canvas
        ref={tracker.canvasRef}
        width={640}
        height={480}
        aria-hidden
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${mirrored ? "scale-x-[-1]" : ""}`}
      />
      <FrameLines inset={frame} seen={hands > 0} />
      {(starting || phase === "off" || problem) && (
        <div className={`absolute inset-0 flex flex-col items-center justify-center overflow-y-auto px-[10%] pb-6 pt-14 ${cameraActive ? "bg-black/75" : ""}`}>
          {problem ? (
            <ProblemHelp problem={problem} />
          ) : starting ? (
            <StartSteps phase={phase} telemetry={telemetry} />
          ) : (
            <div className="max-w-sm text-center text-lg">{off}</div>
          )}
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
        <StatusBadge phase={phase} model={model} />
        {phase === "ready" && (
          <span className="rounded-[4px] bg-black px-2 py-1 font-mono text-xs">
            {hands === 1 ? "1 hand" : `${hands} hands`}{telemetry.fps !== null && `, ${formatFps(telemetry.fps)}`}
          </span>
        )}
      </div>
      {phase === "demo" && (
        <p className="absolute inset-x-3 bottom-3 text-center text-sm text-caution">
          Cartoon hand, not a real handshape
        </p>
      )}
      {children}
    </div>
  );
}
