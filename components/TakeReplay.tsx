"use client";

import { useEffect, useRef } from "react";
import { drawFrame } from "@/lib/drawing";
import type { TrackerPacket } from "@/lib/tracking";

/** Loops a recording at its original speed. */
export function TakeReplay({ packets, mirrored }: { packets: TrackerPacket[]; mirrored: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const first = packets[0].frame.timestampMs;
    const lengthMs = packets[packets.length - 1].frame.timestampMs - first + 400;
    const startedAt = performance.now();
    let animation = 0;
    const draw = () => {
      const elapsed = (performance.now() - startedAt) % lengthMs;
      const packet = packets.findLast(({ frame }) => frame.timestampMs - first <= elapsed) ?? packets[0];
      if (canvasRef.current) drawFrame(canvasRef.current, packet.frame, { mirrored });
      animation = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(animation);
  }, [mirrored, packets]);
  return (
    <canvas
      ref={canvasRef}
      aria-label="Replay of your recording"
      className="aspect-[4/3] w-full rounded-xl border border-zinc-800 bg-zinc-950 object-contain"
    />
  );
}
