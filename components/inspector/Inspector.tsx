"use client";

import { memo, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Pause, Play, RefreshCw } from "lucide-react";
import { formatBytes, formatFps, formatMs, NONE, percent } from "@/lib/format";
import { useHealth } from "@/lib/health";
import {
  HISTORY,
  landmarkSample,
  outboundPreview,
  SAMPLE_MS,
  takeSnapshot,
  type InspectorSource,
  type Signals,
  type Snapshot,
} from "@/lib/inspector";
import { useOutbound, type Outbound } from "@/lib/outbound";
import { readStorage, readyOffline, type StorageReport } from "@/lib/storageReport";
import { CandidateBars } from "../Reading";
import { Badge } from "../ui/Badge";
import { CopyButton } from "../ui/CopyButton";
import { DataRows, type Row } from "../ui/Layout";
import { SkeletonGroup, SkeletonRows } from "../ui/Skeleton";
import { Signal } from "./Signal";

function Panel({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-1.5 flex min-h-7 flex-wrap items-center justify-between gap-x-3">
        <h3>{title}</h3>
        {badge}
      </div>
      {children}
    </section>
  );
}

const Json = ({ value, label }: { value: unknown; label: string }) => (
  <pre tabIndex={0} aria-label={label} className="mt-2 max-h-56 overflow-auto border border-hair bg-field p-3 font-mono text-xs leading-relaxed">
    {JSON.stringify(value, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, "[$1, $2, $3]")}
  </pre>
);

const STARTING = ["asking", "downloading", "warming"];

/** Scripted and missing data must be unmistakable on every panel that shows readings. */
function SourceBadge({ snapshot }: { snapshot: Snapshot }) {
  if (snapshot.source === "simulated") return <Badge tone="caution" icon="simulated">Simulated</Badge>;
  if (snapshot.phase === "ready") return <Badge tone="ready" icon="live">Live</Badge>;
  if (snapshot.phase === "failed") return <Badge tone="error" icon="warning">Stopped</Badge>;
  return STARTING.includes(snapshot.phase) ? <Badge tone="off" icon="busy">Starting</Badge> : <Badge tone="off" icon="off">Waiting for camera</Badge>;
}

function InputPanel({ snapshot }: { snapshot: Snapshot }) {
  const { telemetry: t, aspect, stage, source } = snapshot;
  const on = t.camera !== null;
  const rows: Row[] = [
    ["Camera picture", t.camera ? `${t.camera.width} × ${t.camera.height}, ${aspect}` : NONE],
    ["Given to the tracker", t.inputSize?.replace("x", " × ") ?? NONE],
    ["Tracking", stage === "words" ? "Holistic: hands, body, face" : "Hand: up to two hands"],
    ["Runs on", t.delegate ?? NONE],
    ["Processed", formatFps(t.fps)],
    ["Camera delivers", formatFps(t.cameraFps)],
    ["Time per frame", formatMs(t.detectMs)],
    ["Frames dropped", on ? `${t.droppedFrames} of ${t.droppedFrames + t.processedFrames}` : NONE],
    ["New frames noticed by", t.scheduler === "requestVideoFrameCallback" ? "rVFC, once per frame" : t.scheduler ? "rAF, screen refresh" : NONE],
    ["Repeated frames skipped", on ? (t.scheduler === "requestVideoFrameCallback" ? "0, rVFC never repeats" : String(t.repeatedFrames)) : NONE],
    ["Restarts", on ? `${t.restarts}${t.lastRestartReason ? `: ${t.lastRestartReason}` : ""}` : NONE],
  ];
  return (
    <Panel title="Camera input" badge={<SourceBadge snapshot={snapshot} />}>
      {STARTING.includes(snapshot.phase) ? (
        <SkeletonGroup label="camera readings"><SkeletonRows rows={rows.length} /></SkeletonGroup>
      ) : (
        <>
          {source === "simulated" && <p className="pb-2 text-sm text-caution">The demo plays scripted frames. No camera or tracker is running.</p>}
          <DataRows rows={rows} />
        </>
      )}
    </Panel>
  );
}

function HandsPanel({ snapshot, history, source }: { snapshot: Snapshot; history: Signals[]; source: RefObject<InspectorSource> }) {
  const { hands, handPoints, body, stage, motionLimit } = snapshot;
  const [open, setOpen] = useState(false);
  const packet = source.current.tracker.packet;
  const series = (key: keyof Signals) => history.map((signals) => signals[key]);
  return (
    <Panel title="Points received" badge={<SourceBadge snapshot={snapshot} />}>
      <DataRows
        rows={[
          ["Hands", snapshot.source === "none" ? NONE : hands],
          ["Usable points", handPoints.length ? handPoints.map(({ hand, found, of }) => `${hand} ${found}/${of}`).join(", ") : NONE],
          ["Full-body set", stage === "letters" ? "Not used for letters" : body ? `${body.filled}/${body.of} (${body.name})` : NONE],
        ]}
      />
      <Signal name="Wrist height" unit="of the picture" values={series("wristHeight")} max={1} />
      <Signal name="Palm size" unit="of the picture" values={series("palm")} max={0.4} />
      <Signal name={stage === "letters" ? "Wrist speed" : "Motion energy"} unit="palms/s" values={series("motion")} max={motionLimit.value * 2} limit={motionLimit} />
      <details className="border-t border-hair pt-2" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="text-sm font-semibold">Raw and normalized points</summary>
        {open && (packet ? (
          <>
            <Json label="Raw and normalized points" value={landmarkSample(packet)} />
            <div className="mt-2"><CopyButton text={() => JSON.stringify(landmarkSample(packet), null, 2)} /></div>
          </>
        ) : (
          <p className="mt-2 text-sm text-soft">Waiting for camera. Points appear here once a hand is tracked.</p>
        ))}
      </details>
    </Panel>
  );
}

function ModelPanel({ snapshot }: { snapshot: Snapshot }) {
  const { model, candidates, candidateKind, embedding, commit, segment, stage, threshold, inferenceMs, votes } = snapshot;
  const badge = { unused: ["off", "untrained"], none: ["caution", "untrained"], locked: ["caution", "untrained"], loading: ["off", "busy"], error: ["error", "warning"], letters: ["ready", "ok"], signs: ["ready", "ok"], taught: ["caution", "warning"] } as const;
  const [tone, icon] = badge[model.kind];
  const rows: Row[] = [
    ["Time to answer", formatMs(inferenceMs)],
    ["Embedding", embedding ? `${embedding.size} values, L2 norm ${embedding.norm.toFixed(3)}` : NONE],
    ["Confidence needed", threshold === null ? NONE : percent(threshold, 1)],
    ...(stage === "letters"
      ? ([
          ["Letter state", commit ? `${commit.phase}${commit.phase === "Holding" ? ` ${percent(commit.progress)}` : ""}` : NONE],
          ["Double-letter guard", commit?.guard ?? NONE],
          ...(votes ? [["Recent votes", `${votes.cast.map((vote) => vote ?? "–").join(" ") || NONE} (${votes.needed} of ${votes.window} must agree)`] as Row] : []),
        ] as Row[])
      : ([["Sign buffer", segment ? `${segment.frames} frames, ${segment.recording ? "recording" : "waiting for movement"}` : NONE]] as Row[])),
  ];
  return (
    <Panel title="Recognition">
      <p className="pb-1.5"><Badge tone={tone} icon={icon}>{model.label}</Badge></p>
      {model.kind === "loading" ? <SkeletonGroup label="the model"><SkeletonRows rows={rows.length + 3} /></SkeletonGroup> : (
        <>
          <div className="border-t border-hair py-2">
            <CandidateBars result={{ candidates, source: candidateKind === "similarity" ? "few-shot-local" : "onnx-local" }} threshold={votes ? threshold ?? undefined : undefined} />
            {votes && <p className="mt-1 text-xs text-soft">The line marks the confidence a frame needs to vote. _ means no letter.</p>}
          </div>
          <DataRows rows={rows} />
        </>
      )}
    </Panel>
  );
}

const OUTCOME = {
  waiting: <Badge tone="off" icon="busy">Waiting</Badge>,
  online: <Badge tone="ready" icon="ok">Gemini free tier</Badge>,
  fallback: <Badge tone="caution" icon="warning">Fell back to this device</Badge>,
  blocked: <Badge tone="guard" icon="blocked">Blocked by privacy gate</Badge>,
} satisfies Record<Outbound["status"], ReactNode>;

function OutboundPanel({ source }: { source: RefObject<InspectorSource> }) {
  const sent = useOutbound();
  const check = useHealth();
  const { words, language } = source.current;
  const preview = outboundPreview(words, language);
  const [last, ...earlier] = sent;
  return (
    <Panel
      title="Leaves this device"
      badge={last ? undefined : <Badge tone="guard" icon="ok">Nothing sent</Badge>}
    >
      <p className="pb-2 text-sm text-soft">
        Only when you press Polish online or use the cloud voice. Never video, points or names.
        {check.status === "ok" && !check.health.translate.online && " This server has no online model, so nothing can be sent."}
      </p>
      {last && (
        <div className="border-t border-hair pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs">{last.route}</span>
            {OUTCOME[last.status]}
          </div>
          <p className="mt-1 text-sm text-soft">
            {last.at}{last.latencyMs !== null && `, answered in ${formatMs(last.latencyMs)}`}{last.note && `. ${last.note}`}
          </p>
          {last.payload ? <Json label="What was sent" value={last.payload} /> : <p className="mt-1 text-sm">No request was made.</p>}
        </div>
      )}
      {earlier.length > 0 && (
        <details className="mt-2 border-t border-hair pt-2 text-sm">
          <summary className="font-semibold">Earlier ({earlier.length})</summary>
          <ul className="mt-1">
            {earlier.map((entry) => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-x-3 border-t border-hair py-1.5">
                <span className="font-mono text-xs">{entry.at} {entry.route}{entry.latencyMs !== null && ` ${formatMs(entry.latencyMs)}`}</span>
                {OUTCOME[entry.status]}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-2 border-t border-hair pt-2">
        <p className="text-sm font-semibold">Polish online would send now</p>
        {preview ? (
          <>
            {preview.hidden > 0 && <p className="mt-1"><Badge tone="guard" icon="blocked">{preview.hidden === 1 ? "1 private word hidden" : `${preview.hidden} private words hidden`}</Badge></p>}
            <Json label="What would be sent" value={preview.request} />
          </>
        ) : (
          <p className="mt-1 text-sm text-soft">Nothing. The caption is empty.</p>
        )}
      </div>
    </Panel>
  );
}

function StoragePanel() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let current = true;
    setReport(null);
    void readStorage().then((next) => current && setReport(next));
    return () => void (current = false);
  }, [turn]);
  const old = (report?.signs?.older ?? 0) + (report?.takes?.older ?? 0);
  return (
    <Panel
      title="Saved on this device"
      badge={report && (readyOffline(report) ? <Badge tone="ready" icon="ok">Ready offline</Badge> : <Badge tone="caution" icon="offline">Needs a connection</Badge>)}
    >
      {!report ? (
        <SkeletonGroup label="saved files"><SkeletonRows rows={8} /></SkeletonGroup>
      ) : (
        <>
          <DataRows
            rows={[
              ["Offline worker", report.worker],
              ["Saved files", report.files ? `${report.files.count}, ${formatBytes(report.files.bytes)}` : "Blocked by this browser"],
              ...report.offline.map(({ name, saved }): Row => [name, saved ? "Saved" : "Not saved"]),
              ["Signs you taught", report.signs ? String(report.signs.total) : "Blocked by this browser"],
              ["Recordings", report.takes ? String(report.takes.total) : "Blocked by this browser"],
            ]}
          />
          {old > 0 && <p className="mt-1.5"><Badge tone="caution" icon="warning">{old} made with an older version, still usable</Badge></p>}
          {Boolean(report.signs?.unusable) && <p className="mt-1.5"><Badge tone="error" icon="warning">{report.signs!.unusable} signs must be recorded again</Badge></p>}
        </>
      )}
      <button type="button" className="key mt-2" onClick={() => setTurn((n) => n + 1)} disabled={!report}><RefreshCw aria-hidden /> Read again</button>
    </Panel>
  );
}

/**
 * The real data going through the app. It reads the running objects five times a second instead of
 * re-rendering with every frame, so opening it does not slow tracking down.
 */
export const Inspector = memo(function Inspector({ source, className = "" }: { source: RefObject<InspectorSource>; className?: string }) {
  const [snapshot, setSnapshot] = useState(() => takeSnapshot(source.current));
  const [paused, setPaused] = useState(false);
  const history = useRef<Signals[]>([]);
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      const next = takeSnapshot(source.current);
      history.current = next.source === "camera" ? [...history.current, next.signals].slice(-HISTORY) : [];
      setSnapshot(next);
    }, SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [paused, source]);

  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-soft">Measured in this browser, read {1000 / SAMPLE_MS} times a second. A dash means there is no reading.</p>
        <button type="button" className="key" aria-pressed={paused} onClick={() => setPaused((on) => !on)}>
          {paused ? <Play aria-hidden /> : <Pause aria-hidden />} {paused ? "Resume" : "Pause"}
        </button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16.5rem),1fr))] gap-x-8 gap-y-7">
        <InputPanel snapshot={snapshot} />
        <HandsPanel snapshot={snapshot} history={history.current} source={source} />
        <ModelPanel snapshot={snapshot} />
        <div className="min-w-0 space-y-7">
          <OutboundPanel source={source} />
          <StoragePanel />
        </div>
      </div>
    </div>
  );
});
