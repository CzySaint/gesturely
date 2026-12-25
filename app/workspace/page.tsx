"use client";

import { useState } from "react";
import { Camera, CameraOff, Delete, LayoutPanelLeft, Space, Trash2, Volume2 } from "lucide-react";
import { ModeToggle } from "@/components/ModeToggle";
import { SpeechToSignReply } from "@/components/SpeechToSignReply";
import { speakText } from "@/lib/useSpeech";
import { useGestureTracker } from "@/lib/useGestureTracker";

export default function WorkspacePage() {
  const [wordBuffer, setWordBuffer] = useState("KSL ");

  const {
    videoRef,
    canvasRef,
    mode,
    status,
    cameraActive,
    cameraStarting,
    cameraError,
    packet,
    fps,
    setMode,
    startCamera,
    stopCamera,
    resetGate,
  } = useGestureTracker({
    facingMode: "user",
    mirrored: true,
    initialMode: "demo",
    onPacket: (pkt) => {
      if (pkt.committedLetter) {
        setWordBuffer((prev) => `${prev}${pkt.committedLetter}`.slice(-40));
      }
    },
  });

  const vector63 = packet?.normalized.primary63 ?? [];
  const top3 = packet?.top3 ?? [];
  const stability = packet?.stabilityFrames ?? 0;
  const stabilityTarget = packet?.stabilityTarget ?? 10;

  return (
    <main className="min-h-[calc(100dvh-3.5rem)] bg-zinc-950 px-4 py-5 sm:px-6">
      <div className="mx-auto max-w-7xl">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/75 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <LayoutPanelLeft className="h-4 w-4 text-cyan-400" />
            <div>
              <h1 className="text-sm font-semibold text-zinc-100">
                Split-Screen Telemetry Workbench
              </h1>
              <p className="font-mono text-[11px] text-zinc-400">
                63-float wrist-normalized vector inspector · Top-3 logits · Bidirectional Speech
              </p>
            </div>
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-60"
            >
              {cameraActive ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{cameraActive ? "Stop Webcam" : cameraStarting ? "Starting..." : "Start Webcam"}</span>
            </button>
          </div>
        </div>

        {cameraError && (
          <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-xs text-amber-200">
            {cameraError}
          </div>
        )}

        {/* Split-Screen Grid */}
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {/* Left Pane: Webcam + Skeleton + FPS / Packet Rate */}
          <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-semibold text-zinc-200">Optical Capture + 21-Pt Skeleton</span>
              <div className="flex items-center gap-2">
                <span className="rounded bg-zinc-950 px-2 py-0.5 text-cyan-300">{fps} FPS</span>
                <span className="rounded bg-zinc-950 px-2 py-0.5 text-emerald-300">
                  {fps} pkt/s
                </span>
              </div>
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
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-xs">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <span className="text-[11px] text-zinc-400">Packet Latency</span>
                <p className="mt-1 text-base font-bold text-zinc-100">
                  {packet?.latencyMs ?? 20} ms
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <span className="text-[11px] text-zinc-400">Palm Scale [0→9]</span>
                <p className="mt-1 text-base font-bold text-cyan-300">
                  {(packet?.normalized.palmLengths[0] ?? 0).toFixed(3)}
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <span className="text-[11px] text-zinc-400">Gate Streak</span>
                <p className="mt-1 text-base font-bold text-emerald-300">
                  {stability} / {stabilityTarget}
                </p>
              </div>
            </div>

            <SpeechToSignReply />
          </section>

          {/* Right Pane: 63-Float Normalized Vector + Top-3 + Word Builder */}
          <section className="flex flex-col gap-4">
            {/* Top-3 Probability Bars */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">Top-3 Sign Probabilities</h2>
                <span className="font-mono text-xs text-cyan-300">
                  Primary: {packet?.detectedLetter ?? "—"}
                </span>
              </div>

              <div className="mt-3 space-y-2.5">
                {(top3.length > 0
                  ? top3
                  : [
                      { label: "—", confidence: 0 },
                      { label: "—", confidence: 0 },
                      { label: "—", confidence: 0 },
                    ]
                ).map((item, idx) => {
                  const pct = Math.round(item.confidence * 100);
                  return (
                    <div key={`${item.label}-${idx}`}>
                      <div className="flex justify-between font-mono text-xs">
                        <span className="font-semibold text-zinc-100">
                          #{idx + 1} · {item.label}
                        </span>
                        <span className={idx === 0 ? "text-cyan-300" : "text-zinc-400"}>
                          {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-zinc-950">
                        <div
                          className={`h-full rounded-full transition-all duration-100 ${
                            idx === 0 ? "bg-cyan-400" : "bg-zinc-600"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Committed Word Builder */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">Committed Word Builder</h2>
                <span className="font-mono text-[11px] text-zinc-400">
                  10-frame stability gate
                </span>
              </div>

              <div className="mt-2.5 min-h-[58px] rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-lg font-semibold tracking-wider text-zinc-50">
                {wordBuffer || <span className="text-zinc-600">Waiting for stable sign...</span>}
              </div>

              <div className="mt-3 grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => setWordBuffer((prev) => `${prev} `)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 hover:border-cyan-400/50"
                >
                  <Space className="h-3.5 w-3.5" />
                  Space
                </button>
                <button
                  type="button"
                  onClick={() => setWordBuffer((prev) => prev.slice(0, -1))}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
                >
                  <Delete className="h-3.5 w-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWordBuffer("");
                    resetGate();
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-200 hover:border-rose-400/50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => speakText(wordBuffer || packet?.detectedLetter || "")}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-cyan-400 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Speak
                </button>
              </div>
            </div>

            {/* Live 63-Float Normalized Vector Readout */}
            <div className="flex-1 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">
                  63-Float Normalized Vector (Wrist-Origin / Palm Scale)
                </h2>
                <span className="font-mono text-[11px] text-zinc-400">
                  21 pts × [x, y, z]
                </span>
              </div>

              <div className="mt-3 max-h-60 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px]">
                <div className="grid grid-cols-4 border-b border-zinc-800 pb-1.5 text-zinc-500">
                  <span>Landmark</span>
                  <span>X</span>
                  <span>Y</span>
                  <span>Z</span>
                </div>
                {Array.from({ length: 21 }).map((_, idx) => {
                  const base = idx * 3;
                  const x = vector63[base] ?? 0;
                  const y = vector63[base + 1] ?? 0;
                  const z = vector63[base + 2] ?? 0;
                  return (
                    <div
                      key={idx}
                      className={`grid grid-cols-4 py-1 ${
                        idx === 0
                          ? "text-cyan-300"
                          : idx === 9
                            ? "text-emerald-300"
                            : "text-zinc-300"
                      }`}
                    >
                      <span className="text-zinc-500">
                        [{idx.toString().padStart(2, "0")}]
                      </span>
                      <span>{x.toFixed(3)}</span>
                      <span>{y.toFixed(3)}</span>
                      <span>{z.toFixed(3)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
