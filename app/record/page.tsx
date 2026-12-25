"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Download, Pause, Play, RotateCcw, Timer } from "lucide-react";
import { ModeToggle } from "@/components/ModeToggle";
import { ALPHABET_LETTERS } from "@/lib/demoSigns";
import { drawHandSkeleton } from "@/lib/handTracking";
import type { LandmarkPoint } from "@/lib/normalizeLandmarks";
import { useGestureTracker } from "@/lib/useGestureTracker";
import type { InferencePacket } from "@/lib/wsClient";

interface CapturedSampleFrame {
  frameIndex: number;
  timestampMs: number;
  landmarks21: LandmarkPoint[];
  vector63: number[];
  vector138: number[];
}

const TARGET_BURST_FRAMES = 50;

export default function RecordDatasetPage() {
  const [selectedLetter, setSelectedLetter] = useState("A");
  const [phase, setPhase] = useState<"idle" | "countdown" | "recording" | "ready">("idle");
  const [countdown, setCountdown] = useState(3);
  const [capturedFrames, setCapturedFrames] = useState<CapturedSampleFrame[]>([]);
  const [replayIndex, setReplayIndex] = useState(0);
  const [isReplaying, setIsReplaying] = useState(false);

  const replayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const handlePacket = useCallback((pkt: InferencePacket) => {
    if (phaseRef.current !== "recording") return;

    const hand21 = pkt.hands[0] ?? [];
    setCapturedFrames((prev) => {
      if (prev.length >= TARGET_BURST_FRAMES) return prev;
      const next: CapturedSampleFrame[] = [
        ...prev,
        {
          frameIndex: prev.length,
          timestampMs: pkt.normalized.timestampMs,
          landmarks21: hand21,
          vector63: pkt.normalized.primary63,
          vector138: pkt.normalized.vector138,
        },
      ];
      if (next.length >= TARGET_BURST_FRAMES) {
        setPhase("ready");
        setReplayIndex(0);
        setIsReplaying(true);
      }
      return next;
    });
  }, []);

  const {
    videoRef,
    canvasRef,
    mode,
    status,
    cameraActive,
    cameraStarting,
    cameraError,
    setMode,
    startCamera,
    stopCamera,
  } = useGestureTracker({
    facingMode: "user",
    mirrored: true,
    initialMode: "demo",
    forcedDemoLetter: selectedLetter,
    onPacket: handlePacket,
  });

  const startCountdown = useCallback(() => {
    if (phaseRef.current === "countdown" || phaseRef.current === "recording") return;
    setCapturedFrames([]);
    setIsReplaying(false);
    setReplayIndex(0);
    setCountdown(3);
    setPhase("countdown");
  }, []);

  // Spacebar shortcut to start 3-second countdown
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        e.preventDefault();
        startCountdown();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [startCountdown]);

  // 3-second countdown timer
  useEffect(() => {
    if (phase !== "countdown") return;
    if (countdown <= 0) {
      setPhase("recording");
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [phase, countdown]);

  // Replay animation timer
  useEffect(() => {
    if (!isReplaying || capturedFrames.length === 0) return;
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => (prev + 1) % capturedFrames.length);
    }, 45);
    return () => window.clearInterval(timer);
  }, [isReplaying, capturedFrames.length]);

  // Render active replay frame onto replay canvas
  useEffect(() => {
    const canvas = replayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frame = capturedFrames[replayIndex];
    if (!frame || frame.landmarks21.length < 21) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    drawHandSkeleton(ctx, [frame.landmarks21], canvas.width, canvas.height, {
      mirrored: mode === "live" && cameraActive,
      lineColor: "rgba(52, 211, 153, 0.9)",
      wristColor: "#22d3ee",
    });
  }, [cameraActive, capturedFrames, mode, replayIndex]);

  const downloadJson = () => {
    if (capturedFrames.length === 0) return;
    const payload = {
      platform: "Gesturely",
      schemaVersion: "1.0",
      targetEndpoint: "POST /api/samples",
      label: selectedLetter,
      frameCount: capturedFrames.length,
      capturedAt: new Date().toISOString(),
      frames: capturedFrames.map((f) => ({
        frameIndex: f.frameIndex,
        timestampMs: f.timestampMs,
        vector63: f.vector63,
        vector138: f.vector138,
      })),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gesturely-${selectedLetter}-50frames.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="min-h-[calc(100dvh-3.5rem)] bg-zinc-950 px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-7xl">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/75 px-4 py-3">
          <div>
            <h1 className="text-base font-semibold text-zinc-100">
              Alphabet Dataset Studio (A–Z)
            </h1>
            <p className="font-mono text-xs text-zinc-400">
              Pick a letter, press <kbd className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-cyan-300">Spacebar</kbd> for 3s countdown, capture 50 normalized frames
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ModeToggle
              mode={mode}
              status={status}
              onChange={(next) => {
                if (next === "demo" && cameraActive) stopCamera();
                setMode(next);
              }}
            />
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : startCamera("user"))}
              disabled={cameraStarting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:border-cyan-400/50 hover:text-cyan-300"
            >
              {cameraActive ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{cameraActive ? "Stop Cam" : cameraStarting ? "Starting..." : "Use Webcam"}</span>
            </button>
          </div>
        </div>

        {cameraError && (
          <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-xs text-amber-200">
            {cameraError}
          </div>
        )}

        {/* Alphabet Selector */}
        <section className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/65 p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="font-mono text-xs text-zinc-400">Target Sign Label</span>
            <span className="font-mono text-xs text-cyan-300">Selected: {selectedLetter}</span>
          </div>
          <div className="grid grid-cols-9 gap-1.5 sm:grid-cols-13 lg:grid-cols-26">
            {ALPHABET_LETTERS.map((letter) => (
              <button
                key={letter}
                type="button"
                onClick={() => setSelectedLetter(letter)}
                className={`rounded-lg py-2 font-mono text-xs font-bold transition-colors ${
                  selectedLetter === letter
                    ? "bg-cyan-400 text-zinc-950"
                    : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-cyan-400/40 hover:text-cyan-300"
                }`}
              >
                {letter}
              </button>
            ))}
          </div>
        </section>

        {/* Capture + Replay Split */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {/* Left: Live Capture Stage */}
          <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">
                Capture Stage · Sign &ldquo;{selectedLetter}&rdquo;
              </h2>
              <span className="font-mono text-xs text-zinc-400">
                {capturedFrames.length} / {TARGET_BURST_FRAMES} frames
              </span>
            </div>

            <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full scale-x-[-1] object-cover ${cameraActive ? "block" : "hidden"}`}
              />
              <canvas
                ref={canvasRef}
                width={640}
                height={480}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />

              {phase === "countdown" && (
                <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/65 backdrop-blur-xs">
                  <span className="font-mono text-7xl font-bold text-cyan-400">
                    {countdown > 0 ? countdown : "GO"}
                  </span>
                </div>
              )}

              {phase === "recording" && (
                <div className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full border border-rose-400/50 bg-rose-500/20 px-3 py-1 font-mono text-xs text-rose-200">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                  Capturing {capturedFrames.length}/{TARGET_BURST_FRAMES}
                </div>
              )}
            </div>

            <div className="h-2 overflow-hidden rounded-full bg-zinc-950">
              <div
                className="h-full bg-cyan-400 transition-all duration-75"
                style={{ width: `${(capturedFrames.length / TARGET_BURST_FRAMES) * 100}%` }}
              />
            </div>

            <button
              type="button"
              onClick={startCountdown}
              disabled={phase === "countdown" || phase === "recording"}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 py-3 text-sm font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-60"
            >
              <Timer className="h-4 w-4" />
              <span>
                {phase === "countdown"
                  ? `Countdown (${countdown}s)...`
                  : phase === "recording"
                    ? "Burst Capturing 50 Frames..."
                    : "Start 3s Countdown (or Press Spacebar)"}
              </span>
            </button>
          </section>

          {/* Right: Skeleton Replay & JSON Export */}
          <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">
                Captured Skeleton Replay
              </h2>
              <span className="font-mono text-xs text-emerald-300">
                {capturedFrames.length > 0
                  ? `Frame ${replayIndex + 1} / ${capturedFrames.length}`
                  : "No capture yet"}
              </span>
            </div>

            <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
              <canvas
                ref={replayCanvasRef}
                width={640}
                height={480}
                className="h-full w-full object-contain"
              />
              {capturedFrames.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-zinc-500">
                  Run a 50-frame burst capture on the left to inspect and replay the normalized skeleton.
                </div>
              )}
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(0, capturedFrames.length - 1)}
              value={replayIndex}
              disabled={capturedFrames.length === 0}
              onChange={(e) => {
                setIsReplaying(false);
                setReplayIndex(Number(e.target.value));
              }}
              aria-label="Replay frame scrubber"
              className="w-full accent-cyan-400"
            />

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={capturedFrames.length === 0}
                onClick={() => setIsReplaying((prev) => !prev)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-semibold text-zinc-100 hover:border-cyan-400/50 disabled:opacity-40"
              >
                {isReplaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                <span>{isReplaying ? "Pause" : "Replay"}</span>
              </button>

              <button
                type="button"
                disabled={capturedFrames.length === 0}
                onClick={() => {
                  setCapturedFrames([]);
                  setReplayIndex(0);
                  setIsReplaying(false);
                  setPhase("idle");
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Discard</span>
              </button>

              <button
                type="button"
                disabled={capturedFrames.length === 0}
                onClick={downloadJson}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-300 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                <span>Download JSON</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
