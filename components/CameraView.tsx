"use client";

import type { ReactNode } from "react";
import type { useGestureTracker } from "@/lib/useGestureTracker";

type Tracker = ReturnType<typeof useGestureTracker>;

/** Video with the skeleton drawn on top. Mirroring is display only; data is never mirrored. */
export function CameraView({
  tracker,
  mirrored = false,
  hideVideo = false,
  className = "",
  children,
}: {
  tracker: Tracker;
  mirrored?: boolean;
  hideVideo?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 ${className}`}>
      <video
        ref={tracker.videoRef}
        playsInline
        muted
        className={`absolute inset-0 h-full w-full object-cover ${mirrored ? "scale-x-[-1]" : ""} ${
          tracker.cameraActive && !hideVideo ? "" : "invisible"
        }`}
      />
      <canvas
        ref={tracker.canvasRef}
        width={640}
        height={480}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      {children}
    </div>
  );
}
