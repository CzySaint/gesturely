"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Camera, CameraOff, FlipHorizontal2, Lock, MessageSquare, SwitchCamera, WifiOff } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { Composer } from "@/components/Composer";
import { ModeToggle, Toggle } from "@/components/ModeToggle";
import { ResultCard } from "@/components/ResultCard";
import { SignReply } from "@/components/SignReply";
import { ErrorNote, formatFps, ModelNotice, StatusBadge } from "@/components/Status";
import { PRIMARY, SECONDARY } from "@/components/ui";
import { publishCaption } from "@/lib/captionChannel";
import { toText, type Token } from "@/lib/composer";
import { DEFAULT_MATCH, loadMatchSettings } from "@/lib/fewShot";
import { useOffline } from "@/lib/health";
import type { Language } from "@/lib/normalizeLandmarks";
import type { StageName } from "@/lib/tracking";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";
import { useWakeLock } from "@/lib/useWakeLock";

const MAX_TOKENS = 60;

export default function LivePage() {
  const [stage, setStage] = useState<StageName>("letters");
  const [tokens, setTokens] = useState<Token[]>([]);
  const [language, setLanguage] = useState<Language>("asl");
  const [mirror, setMirror] = useState<boolean | null>(null);
  const [matchTaught, setMatchTaught] = useState(true);
  const [showReply, setShowReply] = useState(false);
  const offline = useOffline();
  const [matchSettings, setMatchSettings] = useState(DEFAULT_MATCH);
  useEffect(() => setMatchSettings(loadMatchSettings()), []);

  const onToken = useCallback(
    (token: Token) => setTokens((previous) => [...previous, token].slice(-MAX_TOKENS)),
    []
  );
  const recognizer = useRecognizer({ stage, language, matchSettings, matchTaught, onToken });
  const tracker = useGestureTracker({ facingMode: "environment", stage, onPacket: recognizer.push });
  const { trackingState, cameraActive, cameraFacing, telemetry, packet } = tracker;
  const wakeLocked = useWakeLock(cameraActive);
  const demo = trackingState === "demo";
  // A front camera is mirrored like a mirror unless someone chooses otherwise.
  const mirrored = cameraActive && (mirror ?? cameraFacing === "user");
  const taught = recognizer.signs.filter((sign) => sign.language === language).length;

  // The glasses concept page can show this text. The scripted demo is not a translation.
  useEffect(() => {
    if (!demo) publishCaption(toText(tokens));
  }, [demo, tokens]);

  /** Signs from one language must never mix with another. KSL has no letter model. */
  const changeLanguage = (next: Language) => {
    setTokens([]);
    setLanguage(next);
    if (next === "ksl") setStage("words");
    if (demo) tracker.setMode("live");
  };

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
          {offline && (
            <span role="status" className="inline-flex items-center gap-1 rounded border border-amber-400/40 px-1.5 py-0.5 text-[11px] text-amber-300">
              <WifiOff className="h-3 w-3" /> Offline
            </span>
          )}
          {wakeLocked && <Lock className="h-3 w-3 text-emerald-300" aria-label="Screen stays on" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            label="Sign language"
            value={language}
            onChange={changeLanguage}
            options={[
              { value: "asl", label: "ASL" },
              { value: "ksl", label: "KSL (taught)" },
            ]}
          />
          <Toggle
            label="What to recognize"
            value={stage}
            onChange={setStage}
            options={[
              ...(language === "asl" ? [{ value: "letters" as const, label: "Letters" }] : []),
              { value: "words", label: "Signs" },
            ]}
          />
          {language === "asl" && <ModeToggle mode={tracker.mode} onChange={changeMode} />}
        </div>
      </header>

      <div className="grid flex-1 gap-3 p-3 md:grid-cols-[1.35fr_0.95fr] md:p-5">
        <CameraView tracker={tracker} mirrored={mirrored} className="min-h-[46dvh] md:min-h-[68vh]">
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
              {cameraActive && (
                <button type="button" aria-pressed={mirrored} aria-label="Mirror the picture" onClick={() => setMirror(!mirrored)} className={SECONDARY}>
                  <FlipHorizontal2 className="h-4 w-4" />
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
          {language === "ksl" ? (
            <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
              There is no Kenyan Sign Language model yet. Only KSL signs you taught in this browser
              are recognized. A pack made with fluent KSL signers is planned.
            </p>
          ) : (
            !demo && <ModelNotice model={recognizer.model} />
          )}
          <ResultCard result={recognizer.result} demoLetter={packet?.demoLetter ?? null} />
          {!demo && (
            <p className="px-1 text-xs text-zinc-400">
              {stage === "letters"
                ? "Hold each letter still. For double letters, bounce or slide your hand. J and Z are drawn in the air, so the letter reader cannot see them yet."
                : "Make one sign, then pause. Keep your head, shoulders and hands in view."}
            </p>
          )}
          {!demo && stage === "words" && (
            <label className="flex items-center gap-2 px-1 text-xs text-zinc-300">
              <input type="checkbox" checked={matchTaught} onChange={(event) => setMatchTaught(event.target.checked)} className="accent-cyan-400" />
              Recognize signs I taught ({taught})
              <Link href="/record?tab=teach" className="text-cyan-400 underline-offset-2 hover:underline">Teach a sign</Link>
            </label>
          )}
          <Composer tokens={tokens} setTokens={setTokens} language={language} demo={demo} onClear={recognizer.reset} />
          {showReply && <SignReply key={language} language={language} />}
        </section>
      </div>
    </main>
  );
}
