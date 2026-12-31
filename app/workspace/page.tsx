"use client";

import { useCallback, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { Composer } from "@/components/Composer";
import { ModeToggle, Toggle } from "@/components/ModeToggle";
import { ResultCard } from "@/components/ResultCard";
import { SignReply } from "@/components/SignReply";
import { ErrorNote, formatFps, formatMs, ModelNotice, StatusBadge } from "@/components/Status";
import { CARD, megabytes, PRIMARY } from "@/components/ui";
import type { Token } from "@/lib/composer";
import type { StageName } from "@/lib/tracking";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

function Facts({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className={CARD}>
      <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-xs sm:grid-cols-3">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt className="text-[11px] text-zinc-500">{name}</dt>
            <dd className="break-words text-zinc-100">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const NONE = "—";

export default function WorkspacePage() {
  const [stage, setStage] = useState<StageName>("letters");
  const [webgpu, setWebgpu] = useState(false);
  const [tokens, setTokens] = useState<Token[]>([]);
  const onToken = useCallback((token: Token) => setTokens((t) => [...t, token].slice(-60)), []);
  const recognizer = useRecognizer({ stage, webgpu, onToken });
  const tracker = useGestureTracker({ stage, onPacket: recognizer.push });
  const { telemetry, packet, trackingState, cameraActive } = tracker;
  const { model, result, commit, transitions, segment, motion } = recognizer;
  const demo = trackingState === "demo";
  const normalized = packet?.normalized;
  const active =
    packet?.frame.hands.find(({ handedness }) => handedness === normalized?.primaryHandedness) ?? null;

  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };

  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-100">Calibration and telemetry</h1>
          <p className="text-xs text-zinc-400">Every number here is measured now. A dash means not measured.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            label="Tracking stage"
            value={stage}
            onChange={setStage}
            options={[
              { value: "letters", label: "Letters (hands)" },
              { value: "words", label: "Signs (holistic)" },
            ]}
          />
          <Toggle
            label="Recognizer runtime"
            value={webgpu ? "webgpu" : "wasm"}
            onChange={(next) => setWebgpu(next === "webgpu")}
            options={[
              { value: "wasm", label: "WASM" },
              { value: "webgpu", label: "WebGPU (experimental)" },
            ]}
          />
          <ModeToggle mode={tracker.mode} onChange={changeMode} />
          <button
            type="button"
            className={PRIMARY}
            disabled={tracker.cameraStarting}
            onClick={() => {
              if (cameraActive) return tracker.stopCamera();
              if (demo) changeMode("live");
              void tracker.startCamera("user");
            }}
          >
            {cameraActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            {cameraActive ? "Stop webcam" : tracker.cameraStarting ? "Starting..." : "Start webcam"}
          </button>
        </div>
      </header>

      <ErrorNote message={tracker.cameraError} />
      {!demo && <ModelNotice model={model} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <CameraView tracker={tracker} mirrored={cameraActive} className="aspect-[4/3]">
            <div className="absolute left-3 top-3">
              <StatusBadge tracking={trackingState} model={model} telemetry={telemetry} />
            </div>
          </CameraView>
          <Facts
            title="Tracker"
            rows={[
              ["Processed", formatFps(telemetry)],
              ["Camera", telemetry.cameraFps === null ? NONE : `${telemetry.cameraFps.toFixed(0)} FPS`],
              ["MediaPipe time", formatMs(telemetry.detectMs)],
              ["Delegate", telemetry.delegate ?? NONE],
              ["Dropped frames", String(telemetry.droppedFrames)],
              ["Processed frames", String(telemetry.processedFrames)],
              ["Memory resets", String(telemetry.restarts)],
              ["Last reset reason", telemetry.lastRestartReason ?? NONE],
              ["Tracker download", telemetry.totalBytes ? megabytes(telemetry.loadedBytes) : "From cache or not started"],
            ]}
          />
          <Facts
            title="Hands"
            rows={[
              ["Source", demo ? "Hardware simulation" : (packet?.source ?? NONE)],
              ["Left slot", normalized?.slotPresent[0] ? "present" : NONE],
              ["Right slot", normalized?.slotPresent[1] ? "present" : NONE],
              ["Active hand", normalized?.primaryHandedness ?? NONE],
              ["Handedness score", active && !demo ? active.score.toFixed(3) : NONE],
              ["Same-label conflict", normalized ? (normalized.slotConflict ? "yes" : "no") : NONE],
              ["Palm length", normalized?.palmLengths[0]?.toFixed(3) ?? NONE],
              ["Wrist speed", cameraActive ? `${motion.wrist.toFixed(2)} palms/s` : NONE],
              ["Motion energy", cameraActive ? `${motion.energy.toFixed(2)} palms/s` : NONE],
            ]}
          />
          <SignReply language="asl" />
        </div>

        <div className="space-y-4">
          <ResultCard result={result} demoLetter={packet?.demoLetter ?? null} />
          <Facts
            title="Recognizer"
            rows={[
              ["Model", model.status === "ready" ? model.card.modelVersion : model.status === "missing" ? "Not trained yet" : model.status],
              ["Inference", result.latencyMs ? formatMs(result.latencyMs) : NONE],
              ["Embedding", result.embedding ? `${result.embedding.length}-d, norm ${Math.hypot(...result.embedding).toFixed(3)}` : NONE],
              ["Commit threshold", model.status === "ready" ? model.card.threshold.toFixed(2) : NONE],
              ["Commit state", stage === "letters" && model.status === "ready" ? `${commit.state} ${(commit.progress * 100).toFixed(0)}%` : NONE],
              ["Segment buffer", stage === "words" && cameraActive ? `${segment.frames} frames${segment.recording ? ", recording" : ""}` : NONE],
              ["Taught signs", String(recognizer.signs.length)],
            ]}
          />
          {transitions.length > 0 && (
            <section className={CARD}>
              <h2 className="text-sm font-semibold text-zinc-100">Commit transitions</h2>
              <ol className="mt-2 max-h-40 space-y-1 overflow-y-auto font-mono text-xs text-zinc-300">
                {transitions.map(({ timestampMs, state, label }) => (
                  <li key={timestampMs}>
                    {(timestampMs / 1000).toFixed(2)}s · {state} · {label ?? "no letter"}
                  </li>
                ))}
              </ol>
            </section>
          )}
          <Composer tokens={tokens} setTokens={setTokens} language="asl" demo={demo} onClear={recognizer.reset} />
          <section className={CARD}>
            <h2 className="text-sm font-semibold text-zinc-100">Active hand: raw and normalized</h2>
            <div className="mt-2 max-h-72 overflow-auto">
              <table className="w-full font-mono text-[11px] text-zinc-300">
                <thead className="text-left text-zinc-500">
                  <tr>
                    <th>Point</th><th>Raw x</th><th>Raw y</th><th>Raw z</th><th>Norm x</th><th>Norm y</th><th>Norm z</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 21 }, (_, i) => {
                    const point = active?.landmarks[i];
                    const values = point && normalized
                      ? [point.x, point.y, point.z, ...normalized.primary63.slice(i * 3, i * 3 + 3)]
                      : new Array<null>(6).fill(null);
                    return (
                      <tr key={i}>
                        <td className="text-zinc-500">{i}</td>
                        {values.map((value, column) => (
                          <td key={column}>{value === null ? NONE : value.toFixed(3)}</td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
