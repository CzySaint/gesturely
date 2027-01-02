import Link from "next/link";
import type { CameraProblem } from "@/lib/cameraProblem";
import { formatBytes } from "@/lib/format";
import type { TrackerTelemetry } from "@/lib/tracking";
import type { TrackerPhase } from "@/lib/useGestureTracker";
import type { ModelState } from "@/lib/useRecognizer";
import { Badge } from "./ui/Badge";
import { Notice } from "./ui/Notice";

/** The one honest line about what is running. Pass model={null} where none is used. */
export function StatusBadge({ phase, model }: { phase: TrackerPhase; model: ModelState | null }) {
  if (phase === "demo") return <Badge live solid tone="caution" icon="simulated">Simulated</Badge>;
  if (phase === "off") return <Badge live solid tone="off" icon="off">Camera off</Badge>;
  if (phase === "failed") return <Badge live solid tone="error" icon="warning">Tracking stopped</Badge>;
  if (phase !== "ready") return <Badge live solid tone="off" icon="busy">Starting</Badge>;
  if (model?.status === "missing") return <Badge live solid tone="caution" icon="untrained">Live, model untrained</Badge>;
  if (model?.status === "locked") return <Badge live solid tone="caution" icon="untrained">Live, letters switched off</Badge>;
  if (model?.status === "error") return <Badge live solid tone="error" icon="warning">Live, model error</Badge>;
  if (model?.status === "loading") return <Badge live solid tone="off" icon="busy">Live, loading model</Badge>;
  return <Badge live solid tone="ready" icon="live">Live</Badge>;
}

const STEPS: { phase: TrackerPhase; label: string }[] = [
  { phase: "asking", label: "Ask for the camera" },
  { phase: "downloading", label: "Load tracker files" },
  { phase: "warming", label: "Warm up the tracker" },
  { phase: "ready", label: "Ready" },
];

/** The step the start-up is really on, with bytes while something downloads. */
export function StartSteps({ phase, telemetry }: { phase: TrackerPhase; telemetry: TrackerTelemetry }) {
  const current = STEPS.findIndex((step) => step.phase === phase);
  const { loadedBytes, totalBytes } = telemetry;
  return (
    <div role="status" className="w-full max-w-xs">
      <ol className="space-y-1.5">
        {STEPS.map(({ label }, i) => (
          <li key={label} aria-current={i === current ? "step" : undefined} className={`flex items-center gap-3 ${i === current ? "text-lg font-bold" : "text-soft"}`}>
            <span aria-hidden className={`h-2.5 w-2.5 shrink-0 border-[1.5px] ${i < current ? "border-soft bg-soft" : i === current ? "border-ink bg-ink" : "border-line"}`} />
            {label}
            {i < current && <span className="sr-only">(done)</span>}
          </li>
        ))}
      </ol>
      {phase === "downloading" && <DownloadBar loaded={loadedBytes} total={totalBytes} />}
      {phase === "warming" && <p className="mt-3 text-sm text-soft">The first start can take several seconds.</p>}
      {phase === "asking" && <p className="mt-3 text-sm text-soft">Your browser may ask for permission.</p>}
    </div>
  );
}

/** Real bytes. Without a total, the amount alone is shown instead of a made-up share. */
export function DownloadBar({ loaded, total }: { loaded: number; total: number }) {
  const known = total > 0;
  const share = known ? Math.min(1, loaded / total) : 0;
  return (
    <div className="mt-3">
      {known ? (
        <div role="progressbar" aria-label="Download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="h-1.5 bg-hair">
          <div className="h-full origin-left bg-ink" style={{ transform: `scaleX(${share})` }} />
        </div>
      ) : (
        <div aria-hidden className="skeleton h-1.5" />
      )}
      <p className="mt-1.5 font-mono text-xs text-soft">
        {loaded === 0
          ? "Opening saved files"
          : known
            ? `${formatBytes(loaded)} of ${formatBytes(total)} (${Math.round(share * 100)}%)`
            : `${formatBytes(loaded)} so far`}
      </p>
    </div>
  );
}

/** What went wrong with the camera and how to get it back. */
export function ProblemHelp({ problem }: { problem: CameraProblem }) {
  return (
    <div role="alert" className="max-w-md">
      <Badge tone="error" icon="warning">{problem.title}</Badge>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
        {problem.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
    </div>
  );
}

/** Explains why no letters or signs are being recognized, and what can be done instead. */
export function ModelNotice({ model }: { model: ModelState }) {
  if (model.status === "missing") {
    return (
      <Notice
        kind="caution"
        title="Not trained yet"
        action={<Link href="/record?tab=teach" className="key">Teach it a sign</Link>}
      >
        <p>
          Hand tracking works, but there is no trained model to read letters or signs, so nothing is guessed. Signs you
          teach in this browser are recognized now.
        </p>
      </Notice>
    );
  }
  if (model.status === "locked") {
    return (
      <Notice kind="caution" title="Letters are switched off" action={<Link href="/live" className="key">Open Live</Link>}>
        <p>The letter model is trained but makes too many mistakes to run by default. You can switch it on in Live to test it.</p>
      </Notice>
    );
  }
  if (model.status === "error") {
    return (
      <Notice kind="error" title="The model could not run" action={<button type="button" className="key" onClick={() => location.reload()}>Reload the page</button>}>
        <p>{model.message}</p>
      </Notice>
    );
  }
  return null;
}
