"use client";

import { useCallback, useEffect, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { Toggle } from "@/components/ModeToggle";
import { ErrorNote, ModelNotice, StatusBadge } from "@/components/Status";
import { CARD, PRIMARY, SECONDARY } from "@/components/ui";
import { onCaption } from "@/lib/captionChannel";
import { toText, type Token } from "@/lib/composer";
import { useGestureTracker } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

type View = "scene" | "combiner";

export default function SimulateGlassesPage() {
  const [view, setView] = useState<View>("scene");
  const [flipped, setFlipped] = useState(true);
  const [tokens, setTokens] = useState<Token[]>([]);
  const [fromLive, setFromLive] = useState("");
  const onToken = useCallback((token: Token) => setTokens((t) => [...t, token].slice(-18)), []);
  const recognizer = useRecognizer({ stage: "letters", onToken });
  const tracker = useGestureTracker({ onPacket: recognizer.push });
  const { cameraActive, cameraStarting, packet, trackingState } = tracker;
  useEffect(() => onCaption(setFromLive), []);

  const own = toText(tokens);
  const caption = own || fromLive;
  const source = own ? "This camera" : fromLive ? "From the Live page" : null;
  const [top] = recognizer.result.candidates;

  // The caption floats above the hand. The webcam view is mirrored, so x is too.
  const palm = packet?.frame.hands[0]?.landmarks[9];
  const x = palm ? Math.max(0.2, Math.min(0.8, 1 - palm.x)) : 0.5;
  const y = Math.max(0.16, Math.min(0.75, (palm?.y ?? 0.5) - 0.16));
  const combiner = view === "combiner";

  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="rounded border border-amber-400/50 bg-amber-400/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
            HARDWARE CONCEPT SIMULATION
          </span>
          <h1 className="mt-2 text-lg font-semibold text-zinc-100">Captions through glasses</h1>
          <p className="text-xs text-zinc-400">How captions could look. No glasses have been built.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: "scene", label: "Wearer's view" },
              { value: "combiner", label: "45° combiner" },
            ]}
          />
          {combiner && (
            <button type="button" aria-pressed={flipped} className={SECONDARY} onClick={() => setFlipped((on) => !on)}>
              {flipped ? "Flipped for the mirror" : "Not flipped"}
            </button>
          )}
          <button
            type="button"
            className={PRIMARY}
            disabled={cameraStarting}
            onClick={() => (cameraActive ? tracker.stopCamera() : void tracker.startCamera("user"))}
          >
            {cameraActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            {cameraActive ? "Stop webcam" : cameraStarting ? "Starting..." : "Use webcam"}
          </button>
        </div>
      </header>
      <ErrorNote message={tracker.cameraError} />
      {cameraActive && <ModelNotice model={recognizer.model} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className={`relative h-[60vh] min-h-[360px] overflow-hidden rounded-3xl border border-zinc-800 ${combiner ? "bg-black" : "bg-zinc-950"}`}>
          {/* A beam splitter shows a mirror image, so the screen is flipped to read correctly. */}
          <div className={`absolute inset-0 ${combiner && flipped ? "scale-x-[-1]" : ""}`}>
            <video ref={tracker.videoRef} playsInline muted className={`h-full w-full scale-x-[-1] object-cover ${cameraActive && !combiner ? "opacity-85" : "invisible"}`} />
            <canvas ref={tracker.canvasRef} width={640} height={480} className={`pointer-events-none absolute inset-0 h-full w-full scale-x-[-1] object-cover ${combiner ? "invisible" : ""}`} />
            <div
              className="pointer-events-none absolute w-max max-w-[85%] -translate-x-1/2 -translate-y-full rounded-2xl border border-cyan-400/60 bg-black/85 px-4 py-2 text-center transition-[left,top] duration-75"
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            >
              <p className="break-words font-mono text-base font-medium text-zinc-50">{caption || "No caption yet"}</p>
              <p className="font-mono text-[11px] text-cyan-300">
                {top ? `${top.gloss} ${(top.confidence * 100).toFixed(0)}%` : (source ?? "Start the webcam, or translate on the Live page in another tab")}
              </p>
            </div>
          </div>
          <div className="absolute bottom-3 left-3">
            <StatusBadge tracking={trackingState} model={recognizer.model} telemetry={tracker.telemetry} />
          </div>
        </div>

        <aside className="space-y-4">
          <section className={CARD}>
            <h2 className="text-sm font-semibold text-zinc-100">Where the caption comes from</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              From the real translator: this webcam, or the Live page open in another tab of this
              browser. Nothing is scripted.
            </p>
            <button type="button" className={`mt-3 ${SECONDARY}`} disabled={!caption} onClick={() => { setTokens([]); setFromLive(""); }}>
              Clear caption
            </button>
          </section>
          <section className={CARD}>
            <h2 className="text-sm font-semibold text-zinc-100">The idea</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              A phone would do the tracking and recognition. Light glasses would only show the
              caption, reflected into view by a half-mirror at 45°. The combiner view is what the
              tiny screen would display: black areas look transparent.
            </p>
          </section>
          <section className={`${CARD} border-amber-400/30`}>
            <h2 className="text-sm font-semibold text-amber-200">Hardware Parked — Software-First MVP</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              No glasses or motion glove exist, and nothing here reads a sensor. Hardware waits
              until the software has been tested with signers.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}
