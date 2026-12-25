"use client";

import "@xyflow/react/dist/style.css";
import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Activity, Camera, CameraOff, Cpu, Database, ShieldCheck, Sparkles } from "lucide-react";
import { ModeToggle } from "@/components/ModeToggle";
import { useGestureTracker } from "@/lib/useGestureTracker";

interface PipelineNodeData extends Record<string, unknown> {
  step: string;
  title: string;
  metric: string;
  detail: string;
  accent: "cyan" | "emerald" | "amber";
  active: boolean;
}

function PipelineNode({ data }: NodeProps<Node<PipelineNodeData>>) {
  const accentStyles =
    data.accent === "emerald"
      ? "border-emerald-400/50 text-emerald-300"
      : data.accent === "amber"
        ? "border-amber-400/50 text-amber-300"
        : "border-cyan-400/50 text-cyan-300";

  return (
    <div
      className={`w-56 rounded-xl border bg-zinc-950/95 p-3.5 shadow-xl transition-colors ${
        data.active ? accentStyles : "border-zinc-800 text-zinc-300"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-cyan-400" />
      <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
        <span>{data.step}</span>
        <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-cyan-300">
          LIVE
        </span>
      </div>
      <h3 className="mt-1.5 text-sm font-semibold text-zinc-100">{data.title}</h3>
      <p className="mt-1 font-mono text-xs font-bold text-cyan-300">{data.metric}</p>
      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{data.detail}</p>
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-cyan-400" />
    </div>
  );
}

const NODE_TYPES = { pipeline: PipelineNode };

export default function SystemFlowPage() {
  const {
    videoRef,
    canvasRef,
    mode,
    status,
    cameraActive,
    cameraStarting,
    cameraError,
    packet,
    fps,
    setMode,
    startCamera,
    stopCamera,
  } = useGestureTracker({
    facingMode: "user",
    mirrored: true,
    initialMode: "demo",
  });

  const stability = packet?.stabilityFrames ?? 0;
  const target = packet?.stabilityTarget ?? 10;
  const palmLen = packet?.normalized.palmLengths[0] ?? 0.24;
  const detectedLetter = packet?.detectedLetter ?? "H";
  const confidencePct = Math.round((packet?.confidence ?? 0.92) * 100);

  const nodes: Node<PipelineNodeData>[] = useMemo(
    () => [
      {
        id: "capture",
        type: "pipeline",
        position: { x: 20, y: 120 },
        data: {
          step: "NODE 01",
          title: "Capture",
          metric: `${fps || 20} FPS · ${packet?.normalized.handCount ?? 1} Hand`,
          detail: cameraActive
            ? "MediaPipe HandLandmarker VIDEO mode"
            : "Simulated 21-point hand stream",
          accent: "cyan",
          active: true,
        },
      },
      {
        id: "normalize",
        type: "pipeline",
        position: { x: 290, y: 40 },
        data: {
          step: "NODE 02",
          title: "Normalization",
          metric: `138 Floats (Palm ${palmLen.toFixed(3)})`,
          detail: "Wrist [0] origin ÷ Euclidean [0→9] + 12 BLE glove slots",
          accent: "cyan",
          active: true,
        },
      },
      {
        id: "ml",
        type: "pipeline",
        position: { x: 560, y: 120 },
        data: {
          step: "NODE 03",
          title: "Cloud ML & PostgreSQL",
          metric: `${detectedLetter} (${confidencePct}%) · ${packet?.latencyMs ?? 21}ms`,
          detail:
            status === "connected"
              ? "Streaming to NEXT_PUBLIC_WS_URL"
              : "Local fallback classifier + sample schema",
          accent: status === "connected" ? "emerald" : "amber",
          active: true,
        },
      },
      {
        id: "gate",
        type: "pipeline",
        position: { x: 830, y: 40 },
        data: {
          step: "NODE 04",
          title: "10-Frame Stability Gate",
          metric: `${stability} / ${target} Frames`,
          detail: "Filters transition blur before committing character",
          accent: stability >= target ? "emerald" : "cyan",
          active: stability > 0,
        },
      },
      {
        id: "output",
        type: "pipeline",
        position: { x: 1100, y: 120 },
        data: {
          step: "NODE 05",
          title: "Dual Output",
          metric: `/hud + Speech-to-Sign`,
          detail: "Eye-level AR caption pill & bidirectional voice/sign reply",
          accent: "emerald",
          active: true,
        },
      },
    ],
    [cameraActive, confidencePct, detectedLetter, fps, packet?.latencyMs, packet?.normalized.handCount, palmLen, stability, status, target]
  );

  const edges: Edge[] = useMemo(
    () => [
      { id: "e1-2", source: "capture", target: "normalize", animated: true, style: { stroke: "#22d3ee", strokeWidth: 2 } },
      { id: "e2-3", source: "normalize", target: "ml", animated: true, style: { stroke: "#22d3ee", strokeWidth: 2 } },
      { id: "e3-4", source: "ml", target: "gate", animated: true, style: { stroke: "#34d399", strokeWidth: 2 } },
      { id: "e4-5", source: "gate", target: "output", animated: stability >= 3, style: { stroke: "#34d399", strokeWidth: 2 } },
    ],
    [stability]
  );

  return (
    <main className="min-h-[calc(100dvh-3.5rem)] bg-zinc-950 px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-7xl">
        {/* Header & Telemetry Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/75 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-cyan-400" />
            <div>
              <h1 className="text-sm font-semibold text-zinc-100">
                5-Node Live Pipeline X-Ray
              </h1>
              <p className="font-mono text-[11px] text-zinc-400">
                Switch between live webcam telemetry and simulated packet flow
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ModeToggle
              mode={mode}
              status={status}
              onChange={(next) => {
                if (next === "demo" && cameraActive) stopCamera();
                setMode(next);
              }}
            />

            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : startCamera("user"))}
              disabled={cameraStarting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-60"
            >
              {cameraActive ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{cameraActive ? "Stop Webcam" : cameraStarting ? "Starting..." : "Live Webcam Feed"}</span>
            </button>
          </div>
        </div>

        {cameraError && (
          <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-xs text-amber-200">
            {cameraError}
          </div>
        )}

        {/* React Flow Canvas + Live Packet Feed Strip */}
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_290px]">
          <div className="h-[520px] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="#27272a" gap={24} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>

          {/* Side Live Preview & Packet Inspector */}
          <aside className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-zinc-200">
                Source Sensor Feed
              </span>
              <span className="font-mono text-[11px] text-cyan-300">{fps} FPS</span>
            </div>

            <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full scale-x-[-1] object-cover ${cameraActive ? "block" : "hidden"}`}
              />
              <canvas
                ref={canvasRef}
                width={640}
                height={480}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
            </div>

            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px]">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                  Vector Length
                </span>
                <span className="text-zinc-100">{packet?.normalized.vector138.length ?? 138} floats</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Database className="h-3.5 w-3.5 text-amber-400" />
                  Glove Slots
                </span>
                <span className="text-zinc-100">12 reserved</span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Stability Gate
                </span>
                <span className="text-emerald-300">
                  {stability}/{target}
                </span>
              </div>
              <div className="flex items-center justify-between text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                  Top Output
                </span>
                <span className="text-cyan-300">
                  {detectedLetter} ({confidencePct}%)
                </span>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
