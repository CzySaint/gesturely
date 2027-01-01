"use client";

import { useCallback, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { Composer } from "@/components/Composer";
import { DeviceCheck } from "@/components/DeviceCheck";
import { ModeToggle, Toggle } from "@/components/ModeToggle";
import { ResultCard } from "@/components/ResultCard";
import { SignReply } from "@/components/SignReply";
import { ErrorNote, formatFps, formatMs, ModelNotice, StatusBadge } from "@/components/Status";
import { CARD, megabytes, PRIMARY, SECONDARY } from "@/components/ui";
import type { Token } from "@/lib/composer";
import { useEventLog } from "@/lib/eventLog";
import type { Experiment } from "@/lib/experiments";
import { checkParity, PARITY_LIMIT } from "@/lib/parityCheck";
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

function ParityCheck() {
  const [text, setText] = useState<string | null>(null);
  const run = async () => {
    setText("Checking...");
    try {
      const { frames, values, maxDiff, passed } = await checkParity();
      setText(`${passed ? "Pass" : "FAIL"}: ${values} values in ${frames} frames, largest difference ${maxDiff.toExponential(2)} (limit ${PARITY_LIMIT})`);
    } catch {
      setText("The check could not run.");
    }
  };
  return (
    <section className={CARD}>
      <h2 className="text-sm font-semibold text-zinc-100">Browser and training code agree</h2>
      <p className="mt-1.5 text-xs text-zinc-400">Normalizes saved test frames here and compares them with the Python results.</p>
      <button type="button" className={`mt-3 ${SECONDARY}`} onClick={run}>Check parity</button>
      {text && <p role="status" className="mt-2 font-mono text-xs text-zinc-200">{text}</p>}
    </section>
  );
}

function EventLog() {
  const events = useEventLog();
  return (
    <section className={CARD}>
      <h2 className="text-sm font-semibold text-zinc-100">Errors and fallbacks</h2>
      <ol className="mt-2 max-h-48 space-y-1 overflow-y-auto font-mono text-xs text-zinc-300">
        {events.map(({ id, at, area, message }) => (
          <li key={id} className="break-words"><span className="text-zinc-500">{at} {area}</span> {message}</li>
        ))}
        {events.length === 0 && <li className="text-zinc-500">None since this page opened</li>}
      </ol>
    </section>
  );
}

function Experiments({ rows }: { rows: Experiment[] }) {
  const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
  return (
    <section className={CARD}>
      <h2 className="text-sm font-semibold text-zinc-100">Training runs</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-zinc-400">No Kaggle runs downloaded yet</p>
      ) : (
        <>
          <p className="mt-1.5 text-xs text-zinc-400">Scores on validation signers, used to choose a model. Final test results are on the Overview page.</p>
          <div className="mt-2 max-h-72 overflow-auto">
            <table className="w-full font-mono text-[11px] text-zinc-300">
              <thead className="text-left text-zinc-500">
                <tr>{["Stage", "Model", "Features", "Top-1", "Top-3", "Macro-F1", "Size", "CPU"].map((name) => <th key={name} className="pr-3">{name}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    {[
                      row.stage, row.model, row.features, percent(row.top1), percent(row.top3), percent(row.macroF1),
                      row.onnxBytes ? megabytes(row.onnxBytes) : NONE, row.cpuMs ? formatMs(row.cpuMs) : NONE,
                    ].map((value, column) => <td key={column} className="whitespace-nowrap pr-3">{value}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

const SIZES = { full: undefined, "480": 480, "320": 320 } as const;

export function Workbench({ experiments }: { experiments: Experiment[] }) {
  const [stage, setStage] = useState<StageName>("letters");
  const [webgpu, setWebgpu] = useState(false);
  const [size, setSize] = useState<keyof typeof SIZES>("full");
  const [tokens, setTokens] = useState<Token[]>([]);
  const onToken = useCallback((token: Token) => setTokens((t) => [...t, token].slice(-60)), []);
  const recognizer = useRecognizer({ stage, webgpu, onToken });
  const tracker = useGestureTracker({ stage, maxWidth: SIZES[size], onPacket: recognizer.push });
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
          <Toggle
            label="Picture width given to the tracker"
            value={size}
            onChange={setSize}
            options={[
              { value: "full", label: "Full size" },
              { value: "480", label: "480 px" },
              { value: "320", label: "320 px" },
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
              ["Picture size", telemetry.inputSize ?? NONE],
              ["Dropped frames", String(telemetry.droppedFrames)],
              ["Processed frames", String(telemetry.processedFrames)],
              ["Memory resets", String(telemetry.restarts)],
              ["Last reset reason", telemetry.lastRestartReason ?? NONE],
              ["Tracker download", telemetry.loadedBytes ? megabytes(telemetry.loadedBytes) : "From cache or not started"],
            ]}
          />
          <Facts
            title="Hands"
            rows={[
              ["Source", demo ? "Demo simulation" : (packet?.source ?? NONE)],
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
          <DeviceCheck stage={stage} title="Device benchmark" disabled={cameraActive} />
          <ParityCheck />
          <EventLog />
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
          <Experiments rows={experiments} />
        </div>
      </div>
    </main>
  );
}
