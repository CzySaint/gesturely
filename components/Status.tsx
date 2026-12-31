import type { ModelState } from "@/lib/useRecognizer";
import type { TrackingState } from "@/lib/useGestureTracker";
import type { TrackerTelemetry } from "@/lib/tracking";
import { megabytes } from "./ui";

type Tone = "good" | "busy" | "warn" | "bad" | "off";
const TONES: Record<Tone, string> = {
  good: "border-emerald-400/40 text-emerald-300",
  busy: "border-cyan-400/40 text-cyan-300",
  warn: "border-amber-400/40 text-amber-300",
  bad: "border-rose-400/40 text-rose-300",
  off: "border-zinc-700 text-zinc-300",
};

function describe(
  tracking: TrackingState,
  model: ModelState | null,
  telemetry: TrackerTelemetry
): [string, Tone] {
  const loading = (loaded: number, total: number) =>
    total > 0 && loaded < total
      ? `Loading Model · ${megabytes(loaded)} of ${megabytes(total)}`
      : "Loading Model";
  if (tracking === "demo") return ["Demo Simulation", "warn"];
  if (tracking === "failed") return ["Fallback / Error", "bad"];
  if (tracking === "idle") return ["Camera Off", "off"];
  if (tracking === "loading") return [loading(telemetry.loadedBytes, telemetry.totalBytes), "busy"];
  if (!model || model.status === "ready") return ["Live Camera", "good"];
  if (model.status === "loading") return [loading(model.loadedBytes, model.totalBytes), "busy"];
  return model.status === "missing" ? ["Live Camera (No Model Yet)", "warn"] : ["Fallback / Error", "bad"];
}

/** The one honest line about what is running. Pass model={null} where none is used. */
export function StatusBadge({
  tracking,
  model,
  telemetry,
}: {
  tracking: TrackingState;
  model: ModelState | null;
  telemetry: TrackerTelemetry;
}) {
  const [text, tone] = describe(tracking, model, telemetry);
  return (
    <span
      role="status"
      className={`rounded-lg border bg-zinc-950/85 px-2.5 py-1 font-mono text-[11px] backdrop-blur ${TONES[tone]}`}
    >
      {text}
    </span>
  );
}

/** Explains why no letters or signs are being recognized. */
export function ModelNotice({ model }: { model: ModelState }) {
  if (model.status === "missing") {
    return (
      <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
        <strong>Model weights not loaded</strong> — no model has been trained yet. Hand tracking
        works, but nothing is guessed. Signs you taught in Dataset → Teach a Sign are still
        recognized under Signs.
      </div>
    );
  }
  if (model.status === "error") {
    return (
      <div className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-3.5 py-2.5 text-xs text-rose-200">
        Recognition stopped: {model.message}
      </div>
    );
  }
  return null;
}

const number = (value: number | null, unit: string, digits = 0) =>
  value === null ? "—" : `${value.toFixed(digits)} ${unit}`;

export const formatFps = (telemetry: TrackerTelemetry) => number(telemetry.fps, "FPS");
export const formatMs = (value: number | null) => number(value, "ms", 1);

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200">
      {message}
    </div>
  );
}
