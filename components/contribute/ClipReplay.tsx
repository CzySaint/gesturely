"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { clearCanvas, drawFrame } from "@/lib/drawing";
import { toFrame } from "@/lib/contribute/clip";
import type { Clip } from "@/lib/contribute/contract";

export interface ReplayHandle {
  restart: () => void;
}

/** Gap after which a point frame no longer belongs to the picture on screen */
const STALE_MS = 250;

/**
 * Plays a clip in a loop. The skeleton follows the video's own clock, so the two cannot drift apart.
 * Without a video the points play alone. `split` puts them side by side instead of on top.
 */
export function ClipReplay({ videoUrl, clip, mirrored = false, split = null, handle, onVideoError }: {
  videoUrl: string | null;
  clip: Clip | null;
  mirrored?: boolean;
  /** Classes of the two panes when they stand side by side */
  split?: { panes: string; pane: string } | null;
  handle?: Ref<ReplayHandle>;
  onVideoError?: () => void;
}) {
  const video = useRef<HTMLVideoElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const startedAt = useRef(0);
  const frames = useMemo(() => clip?.frames.map((frame) => ({ at: frame.timestampMs, frame: toFrame(frame) })) ?? [], [clip]);

  const restart = () => {
    startedAt.current = performance.now();
    if (!video.current) return;
    video.current.currentTime = 0;
    void video.current.play().catch(() => {});
  };
  useImperativeHandle(handle, () => ({ restart }), []);

  useEffect(() => {
    const surface = canvas.current;
    if (!frames.length) return clearCanvas(surface);
    startedAt.current = performance.now();
    const loopMs = frames[frames.length - 1].at + 400;
    let animation = 0;
    const draw = () => {
      const at = video.current ? video.current.currentTime * 1000 : (performance.now() - startedAt.current) % loopMs;
      const current = frames.findLast((entry) => entry.at <= at);
      if (surface) {
        if (current && at - current.at < STALE_MS) drawFrame(surface, current.frame, { mirrored });
        else clearCanvas(surface);
      }
      animation = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(animation);
  }, [frames, mirrored, videoUrl]);

  const flip = mirrored ? "scale-x-[-1]" : "";
  const picture = videoUrl ? (
    <video key={videoUrl} ref={video} src={videoUrl} autoPlay loop muted playsInline aria-label="Recorded clip" onError={onVideoError} className={`absolute inset-0 h-full w-full object-contain ${flip}`} />
  ) : null;
  const skeleton = <canvas ref={canvas} role="img" aria-label="Tracked points of the clip" className="absolute inset-0 h-full w-full object-contain" />;

  if (!split) return <div className="relative min-h-0 w-full flex-1">{picture}{skeleton}</div>;
  return (
    <div className={split.panes}>
      <div className={split.pane}>{picture ?? <p className="absolute inset-0 flex items-center justify-center px-8 text-center text-soft">The video is deleted. Only the points are left.</p>}</div>
      <div className={split.pane}>{skeleton}</div>
    </div>
  );
}
