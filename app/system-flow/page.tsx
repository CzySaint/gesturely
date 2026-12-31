"use client";

import "@xyflow/react/dist/style.css";
import { useCallback, useMemo, useState } from "react";
import { Background, Controls, Handle, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { Camera, CameraOff } from "lucide-react";
import { CameraView } from "@/components/CameraView";
import { ModeToggle } from "@/components/ModeToggle";
import { ErrorNote, formatFps, formatMs, StatusBadge } from "@/components/Status";
import { CARD, PRIMARY } from "@/components/ui";
import { toText, type Token } from "@/lib/composer";
import { useHealth } from "@/lib/health";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

type Tag = "Live" | "Simulated" | "Idle" | "Not trained yet" | "Ready" | "Offline word list";
interface StepData extends Record<string, unknown> {
  title: string;
  metric: string;
  detail: string;
  tag: Tag;
}
const GOOD: Tag[] = ["Live", "Ready"];

function StepNode({ data }: NodeProps<Node<StepData>>) {
  const live = GOOD.includes(data.tag);
  return (
    <div className={`w-56 rounded-xl border bg-zinc-950 p-3.5 ${live ? "border-emerald-400/50" : "border-zinc-700"}`}>
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-cyan-400" />
      <span className={`font-mono text-[10px] ${live ? "text-emerald-300" : "text-amber-300"}`}>{data.tag}</span>
      <h3 className="mt-1 text-sm font-semibold text-zinc-100">{data.title}</h3>
      <p className="mt-1 font-mono text-xs font-bold text-cyan-300">{data.metric}</p>
      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{data.detail}</p>
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-cyan-400" />
    </div>
  );
}
const NODE_TYPES = { step: StepNode };
const STEP_IDS = ["camera", "worker", "normalize", "recognize", "commit", "translate", "voice"];

export default function SystemFlowPage() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const onToken = useCallback((token: Token) => setTokens((t) => [...t, token].slice(-24)), []);
  const recognizer = useRecognizer({ stage: "letters", onToken });
  const tracker = useGestureTracker({ initialMode: "demo", onPacket: recognizer.push });
  const { trackingState, cameraActive, telemetry, packet } = tracker;
  const { model, result, commit, signs } = recognizer;
  const health = useHealth();
  const demo = trackingState === "demo";
  const tracking = trackingState === "tracking";
  const modelReady = model.status === "ready";
  const text = toText(tokens);

  const nodes = useMemo<Node<StepData>[]>(() => {
    const seen: Tag = demo ? "Simulated" : tracking ? "Live" : "Idle";
    const recognizing: Tag = demo ? "Simulated" : !modelReady ? "Not trained yet" : tracking ? "Live" : "Idle";
    const steps: StepData[] = [
      {
        title: "Browser camera",
        metric: tracking && telemetry.cameraFps !== null ? `${telemetry.cameraFps.toFixed(0)} FPS` : demo ? "Not used in demo" : "—",
        detail: "Video stays in this browser. It is never saved or uploaded.",
        tag: seen,
      },
      {
        title: "MediaPipe worker",
        metric: tracking ? `${formatFps(telemetry)} · ${formatMs(telemetry.detectMs)}` : demo ? "Scripted frames" : "—",
        detail: "Finds hand points off the main thread, on the GPU or, if that fails, the CPU",
        tag: seen,
      },
      {
        title: "Normalizer",
        metric: packet ? `${packet.normalized.vector126.length} values · hands: ${packet.normalized.handCount}` : "—",
        detail: "Corrects for the frame's shape, moves the wrist to zero and scales by palm size",
        tag: seen,
      },
      {
        title: "Recognizer",
        metric: demo ? "Skipped in demo" : modelReady ? `${result.candidates[0]?.gloss ?? "—"} · ${formatMs(result.latencyMs || null)}` : `${signs.length} taught signs`,
        detail: "ONNX Runtime Web runs the letter and sign models. Signs you taught are compared with saved examples.",
        tag: recognizing,
      },
      {
        title: "Commit",
        metric: demo ? "Skipped in demo" : modelReady ? `${commit.state} ${(commit.progress * 100).toFixed(0)}%` : "—",
        detail: "Types a letter once it is held still, handles double letters, and splits signs at pauses",
        tag: recognizing,
      },
      {
        title: "/api/translate",
        metric: health?.translate.model ?? "No online model",
        detail: "Optional. Sends common sign names only, to Gemini's free tier. Without it, words are joined on the device.",
        tag: health?.translate.online ? "Ready" : "Offline word list",
      },
      {
        title: "Voice and text",
        metric: text || "—",
        detail: `Device voice by default. Kokoro runs on the device; ${health?.tts.model ?? "Gemini speech"} is optional.`,
        tag: text ? seen : "Idle",
      },
    ];
    return steps.map((data, i) => ({ id: STEP_IDS[i], type: "step", position: { x: (i % 4) * 270, y: i < 4 ? 0 : 230 }, data }));
  }, [commit, demo, health, modelReady, packet, result, signs, telemetry, text, tracking]);

  const edges = useMemo<Edge[]>(
    () =>
      STEP_IDS.slice(1).map((target, i) => ({
        id: `${STEP_IDS[i]}-${target}`,
        source: STEP_IDS[i],
        target,
        animated: demo || (tracking && (i < 2 || modelReady)),
        style: { stroke: "#22d3ee", strokeWidth: 2 },
      })),
    [demo, modelReady, tracking]
  );

  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };

  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-zinc-100">System flow</h1>
          <p className="text-xs text-zinc-400">What each step is doing right now. Everything runs in this browser except the optional online step.</p>
        </div>
        <div className="flex items-center gap-2">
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
            {cameraActive ? "Stop webcam" : tracker.cameraStarting ? "Starting..." : "Use webcam"}
          </button>
        </div>
      </header>
      <ErrorNote message={tracker.cameraError} />
      <div className="grid gap-4 lg:grid-cols-[1fr_290px]">
        <div className="h-[460px] overflow-hidden rounded-2xl border border-zinc-800">
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} fitView fitViewOptions={{ padding: 0.1 }} minZoom={0.2} nodesConnectable={false}>
            <Background color="#27272a" gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <aside className={`${CARD} space-y-3 self-start`}>
          <StatusBadge tracking={trackingState} model={model} telemetry={telemetry} />
          <CameraView tracker={tracker} mirrored={cameraActive} className="aspect-[4/3]" />
          <p className="text-xs leading-relaxed text-zinc-400">
            There is no server database. Recordings and taught signs are kept in this browser
            (IndexedDB). A shared database is a possible later step.
          </p>
        </aside>
      </div>
    </main>
  );
}
