"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Delete,
  Lock,
  MessageSquare,
  Space,
  Trash2,
  Volume2,
} from "lucide-react";
import { ModeToggle } from "@/components/ModeToggle";
import { SpeechToSignReply } from "@/components/SpeechToSignReply";
import { speakText, useWakeLock } from "@/lib/useSpeech";
import { useGestureTracker, type TrackingState } from "@/lib/useGestureTracker";
import type { InferencePacket } from "@/lib/wsClient";

const TRACKING_LABELS: Record<TrackingState, { header: string; hud: string }> = {
  demo: { header: "Demo Skeleton Active", hud: "DEMO STREAM · NOT REAL SIGNING" },
  idle: { header: "Camera Off", hud: "CAMERA OFF" },
  loading: { header: "Loading Hand Tracking", hud: "LOADING HAND TRACKING..." },
  tracking: { header: "Camera Tracking", hud: "LIVE MEDIAPIPE" },
  failed: { header: "Hand Tracking Failed", hud: "TRACKING FAILED · NO DETECTION" },
};

function LiveTranslatorContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session");

  const [wordBuffer, setWordBuffer] = useState("HELLO ");
  const [showReplyPanel, setShowReplyPanel] = useState(false);

  const handlePacket = (pkt: InferencePacket) => {
    if (pkt.committedLetter) {
      setWordBuffer((prev) => `${prev}${pkt.committedLetter}`.slice(-48));
    }
  };

  const {
    videoRef,
    canvasRef,
    mode,
    status,
    cameraActive,
    cameraStarting,
    cameraError,
    trackingState,
    packet,
    fps,
    setMode,
    startCamera,
    stopCamera,
    resetGate,
  } = useGestureTracker({
    facingMode: "environment",
    mirrored: false,
    initialMode: "demo",
    onPacket: handlePacket,
  });

  const wakeLocked = useWakeLock(cameraActive);

  useEffect(() => {
    if (sessionId === "judge-demo") {
      setWordBuffer("");
    }
  }, [sessionId]);

  // Demo letters must not stay in the buffer once the user switches to live.
  useEffect(() => {
    if (mode === "live") setWordBuffer("");
  }, [mode]);

  const detectedLetter = packet?.detectedLetter ?? "—";
  const confidencePct = Math.round((packet?.confidence ?? 0) * 100);
  const stability = packet?.stabilityFrames ?? 0;
  const stabilityTarget = packet?.stabilityTarget ?? 10;

  return (
    <main className="flex min-h-dvh flex-col bg-zinc-950 md:min-h-[calc(100dvh-3.5rem)]">
      {/* Compact Mobile Header (desktop shows global TopNav) */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950/95 px-3 py-2 md:px-6">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-cyan-300 md:hidden"
            aria-label="Back to Gesturely home"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-zinc-100">Gesturely Live</span>
              <span
                title="KSL pack and custom signs are planned"
                className="rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
              >
                ASL
              </span>
              {sessionId && (
                <span className="rounded bg-cyan-400/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                  {sessionId}
                </span>
              )}
            </div>
            <p className="font-mono text-[11px] text-zinc-400">
              {TRACKING_LABELS[trackingState].header} · {fps} FPS
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {wakeLocked && (
            <span
              title="Screen Wake Lock active"
              className="hidden items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-1 font-mono text-[10px] text-emerald-300 sm:inline-flex"
            >
              <Lock className="h-3 w-3" />
              Awake
            </span>
          )}
          <ModeToggle
            mode={mode}
            status={status}
            onChange={(nextMode) => {
              if (nextMode === "demo" && cameraActive) {
                stopCamera();
              }
              setMode(nextMode);
            }}
            compact
          />
        </div>
      </div>

      {/* Main Split: Viewfinder + Translation Controls */}
      <div className="grid flex-1 gap-3 p-3 md:grid-cols-[1.35fr_0.95fr] md:p-5">
        {/* Camera & Skeleton Viewfinder */}
        <section className="relative flex min-h-[46dvh] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/50 md:min-h-[68vh]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full object-cover ${cameraActive ? "block" : "hidden"}`}
          />

          <canvas
            ref={canvasRef}
            width={640}
            height={480}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          />

          {/* Top HUD Overlay */}
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
            <span className="rounded-lg border border-zinc-800 bg-zinc-950/85 px-2.5 py-1 font-mono text-[11px] text-zinc-200 backdrop-blur">
              {TRACKING_LABELS[trackingState].hud}
            </span>
            <span className="rounded-lg border border-zinc-800 bg-zinc-950/85 px-2.5 py-1 font-mono text-[11px] text-cyan-300 backdrop-blur">
              {packet?.normalized.handCount ?? 0} hand · {packet?.latencyMs ?? 0}ms
            </span>
          </div>

          {/* Single-Tap Camera Start / Stop Overlay */}
          <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => startCamera("environment")}
                disabled={cameraStarting}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-lg transition-colors hover:bg-cyan-300 disabled:opacity-60 sm:flex-none"
              >
                <Camera className="h-4 w-4" />
                <span>{cameraStarting ? "Starting Rear Camera..." : "Start Rear Camera"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode("demo");
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950/90 px-4 py-2.5 text-xs font-semibold text-zinc-100 backdrop-blur hover:border-rose-400/50 hover:text-rose-200"
              >
                <CameraOff className="h-4 w-4" />
                <span>Stop Camera (Use Demo)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowReplyPanel((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium backdrop-blur transition-colors ${
                showReplyPanel
                  ? "border-cyan-400/50 bg-cyan-400/20 text-cyan-200"
                  : "border-zinc-700 bg-zinc-950/85 text-zinc-200 hover:border-cyan-400/40"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Speech-to-Sign Reply</span>
            </button>
          </div>
        </section>

        {/* Responsive Translation Panel */}
        <section className="flex flex-col gap-3">
          {cameraError && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200">
              {cameraError}
            </div>
          )}

          {/* Detected Sign & Confidence */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-[11px] text-zinc-400">Detected Sign</p>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className="font-mono text-5xl font-bold tracking-tight text-cyan-400">
                    {detectedLetter}
                  </span>
                  <span className="font-mono text-lg font-semibold text-zinc-200">
                    {confidencePct}%
                  </span>
                </div>
              </div>

              <div className="min-w-[130px] text-right">
                <p className="font-mono text-[11px] text-zinc-400">
                  Stability Gate ({stability}/{stabilityTarget})
                </p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-100"
                    style={{ width: `${(stability / stabilityTarget) * 100}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
                  {stability >= stabilityTarget ? "Letter committed" : "Hold sign steady"}
                </p>
              </div>
            </div>
          </div>

          {/* Spelled Word Buffer & Actions */}
          <div className="flex flex-1 flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-zinc-400">Spelled Buffer</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {wordBuffer.length} chars
                </span>
              </div>
              <div className="mt-2 min-h-[76px] rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-xl font-semibold tracking-wider text-zinc-50">
                {wordBuffer || <span className="text-zinc-600">Hold a sign to spell...</span>}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setWordBuffer((prev) => `${prev} `)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-3 text-xs font-semibold text-zinc-200 hover:border-cyan-400/50 hover:text-cyan-300"
              >
                <Space className="h-4 w-4" />
                <span>Space</span>
              </button>

              <button
                type="button"
                onClick={() => setWordBuffer((prev) => prev.slice(0, -1))}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-3 text-xs font-semibold text-zinc-200 hover:border-zinc-500"
              >
                <Delete className="h-4 w-4" />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setWordBuffer("");
                  resetGate();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 py-3 text-xs font-semibold text-zinc-200 hover:border-rose-400/50 hover:text-rose-200"
              >
                <Trash2 className="h-4 w-4" />
                <span>Clear</span>
              </button>

              <button
                type="button"
                onClick={() => speakText(wordBuffer || detectedLetter)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-cyan-400 py-3 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
              >
                <Volume2 className="h-4 w-4" />
                <span>Speak</span>
              </button>
            </div>
          </div>

          {showReplyPanel && <SpeechToSignReply compact />}
        </section>
      </div>
    </main>
  );
}

export default function LivePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-zinc-950 font-mono text-sm text-zinc-400">
          Loading Gesturely Live...
        </main>
      }
    >
      <LiveTranslatorContent />
    </Suspense>
  );
}
