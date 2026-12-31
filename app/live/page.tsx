"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Camera, CameraOff, Lock, MessageSquare, SwitchCamera } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { Composer } from "@/components/Composer";
import { ModeToggle, Toggle } from "@/components/ModeToggle";
import { ResultCard } from "@/components/ResultCard";
import { SignReply } from "@/components/SignReply";
import { ErrorNote, formatFps, ModelNotice, StatusBadge } from "@/components/Status";
import { PRIMARY, SECONDARY } from "@/components/ui";
import type { Token } from "@/lib/composer";
import { DEFAULT_MATCH, loadMatchSettings } from "@/lib/fewShot";
import type { StageName } from "@/lib/tracking";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";
import { useWakeLock } from "@/lib/useWakeLock";

const MAX_TOKENS = 60;

export default function LivePage() {
  const [stage, setStage] = useState<StageName>("letters");
  const [tokens, setTokens] = useState<Token[]>([]);
  const [showReply, setShowReply] = useState(false);
  const [matchSettings, setMatchSettings] = useState(DEFAULT_MATCH);
  useEffect(() => setMatchSettings(loadMatchSettings()), []);

  const onToken = useCallback(
    (token: Token) => setTokens((previous) => [...previous, token].slice(-MAX_TOKENS)),
    []
  );
  const recognizer = useRecognizer({ stage, matchSettings, onToken });
  const tracker = useGestureTracker({ facingMode: "environment", stage, onPacket: recognizer.push });
  const { trackingState, cameraActive, cameraFacing, telemetry, packet } = tracker;
  const wakeLocked = useWakeLock(cameraActive);
  const demo = trackingState === "demo";

  /** Demo text must never stay on screen next to live results. */
  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };
  const startCamera = (facing: "environment" | "user") => {
    if (demo) changeMode("live");
    void tracker.startCamera(facing);
  };

  return (
    <main className="flex min-h-dvh flex-col bg-zinc-950 md:min-h-[calc(100dvh-3.5rem)]">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2 md:px-6">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-cyan-300 md:hidden"
            aria-label="Back to Gesturely home"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-sm font-semibold text-zinc-100">Gesturely Live</h1>
          <span title="A KSL pack is planned" className="rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
            ASL
          </span>
          {wakeLocked && <Lock className="h-3 w-3 text-emerald-300" aria-label="Screen stays on" />}
        </div>
        <div className="flex items-center gap-2">
          <Toggle
            label="What to recognize"
            value={stage}
            onChange={setStage}
            options={[
              { value: "letters", label: "Letters" },
              { value: "words", label: "Signs" },
            ]}
          />
          <ModeToggle mode={tracker.mode} onChange={changeMode} />
        </div>
      </header>

      <div className="grid flex-1 gap-3 p-3 md:grid-cols-[1.35fr_0.95fr] md:p-5">
        <CameraView tracker={tracker} mirrored={cameraActive && cameraFacing === "user"} className="min-h-[46dvh] md:min-h-[68vh]">
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
            <StatusBadge tracking={trackingState} model={recognizer.model} telemetry={telemetry} />
            {cameraActive && (
              <span className="rounded-lg border border-zinc-800 bg-zinc-950/85 px-2.5 py-1 font-mono text-[11px] text-cyan-300">
                Hands: {packet?.normalized.handCount ?? 0} · {formatFps(telemetry)}
              </span>
            )}
          </div>
          {demo && (
            <p className="absolute inset-x-3 top-12 text-center text-xs text-amber-200">
              Cartoon hand for demonstration. Not real handshapes.
            </p>
          )}
          <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {cameraActive ? (
                <button type="button" onClick={tracker.stopCamera} className={SECONDARY}>
                  <CameraOff className="h-4 w-4" /> Stop camera
                </button>
              ) : (
                <button type="button" onClick={() => startCamera("environment")} disabled={tracker.cameraStarting} className={PRIMARY}>
                  <Camera className="h-4 w-4" /> {tracker.cameraStarting ? "Starting..." : "Start camera"}
                </button>
              )}
              {cameraActive && (
                <button
                  type="button"
                  onClick={() => startCamera(cameraFacing === "user" ? "environment" : "user")}
                  className={SECONDARY}
                  aria-label="Switch between front and rear camera"
                >
                  <SwitchCamera className="h-4 w-4" />
                </button>
              )}
              {cameraActive && stage === "words" && (
                <button
                  type="button"
                  onClick={recognizer.segment.recording ? recognizer.stopSegment : recognizer.startSegment}
                  className={SECONDARY}
                >
                  {recognizer.segment.recording ? "End sign" : "Start sign"}
                </button>
              )}
            </div>
            <button type="button" aria-expanded={showReply} onClick={() => setShowReply((shown) => !shown)} className={SECONDARY}>
              <MessageSquare className="h-4 w-4" /> Reply in sign
            </button>
          </div>
        </CameraView>

        <section className="flex flex-col gap-3">
          <ErrorNote message={tracker.cameraError} />
          {!demo && <ModelNotice model={recognizer.model} />}
          <ResultCard result={recognizer.result} demoLetter={packet?.demoLetter ?? null} />
          {!demo && (
            <p className="px-1 text-xs text-zinc-400">
              {stage === "letters"
                ? "Hold each letter still. For double letters, bounce or slide your hand."
                : "Make one sign, then pause. Keep your head, shoulders and hands in view."}
            </p>
          )}
          <Composer tokens={tokens} setTokens={setTokens} language="asl" demo={demo} onClear={recognizer.reset} />
          {showReply && <SignReply language="asl" />}
        </section>
      </div>
    </main>
  );
}
