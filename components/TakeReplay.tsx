"use client";

import { useEffect, useRef } from "react";
import { drawFrame } from "@/lib/drawing";
import type { TrackerPacket } from "@/lib/tracking";

/** Loops a recording at its original speed. With reduced motion it stays on the middle frame. */
export function TakeReplay({ packets, mirrored, className = "" }: { packets: TrackerPacket[]; mirrored: boolean; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const first = packets[0].frame.timestampMs;
    const lengthMs = packets[packets.length - 1].frame.timestampMs - first + 400;
    const startedAt = performance.now();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let animation = 0;
    const draw = () => {
      const elapsed = still ? lengthMs / 2 : (performance.now() - startedAt) % lengthMs;
      const packet = packets.findLast(({ frame }) => frame.timestampMs - first <= elapsed) ?? packets[0];
      if (canvasRef.current) drawFrame(canvasRef.current, packet.frame, { mirrored });
      animation = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(animation);
  }, [mirrored, packets]);
  return <canvas ref={canvasRef} role="img" aria-label="Replay of your recording" className={`object-contain ${className}`} />;
}
