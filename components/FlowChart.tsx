"use client";

import "@xyflow/react/dist/style.css";
import { useEffect, useMemo } from "react";
import { Handle, Position, ReactFlow, useReactFlow, useStore, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { Badge } from "./ui/Badge";

const TAGS = {
  Active: { tone: "ready", icon: "live" },
  Ready: { tone: "ready", icon: "ok" },
  Simulated: { tone: "caution", icon: "simulated" },
  Untrained: { tone: "caution", icon: "untrained" },
  Optional: { tone: "guard", icon: "optional" },
  Idle: { tone: "off", icon: "untrained" },
} as const;

export interface Step {
  id: string;
  title: string;
  metric: string;
  detail: string;
  tag: keyof typeof TAGS;
}
type StepNode = Node<{ step: Step; from: Position; to: Position; column: boolean }>;

function StepCard({ data: { step, from, to, column } }: NodeProps<StepNode>) {
  const dot = "!h-2 !w-2 !rounded-none !border-0 !bg-ink";
  return (
    <div className={`${column ? "h-[8.75rem] w-80" : "h-44 w-56"} rounded-[6px] border-[1.5px] border-ink bg-field px-3.5 py-2.5`}>
      <Handle type="target" position={from} isConnectable={false} className={dot} />
      <Badge {...TAGS[step.tag]}>{step.tag}</Badge>
      <h3 className="text-lg">{step.title}</h3>
      <p className="truncate font-mono text-xs" title={step.metric}>{step.metric}</p>
      <p className="mt-1 text-[0.8125rem] leading-snug text-soft">{step.detail}</p>
      <Handle type="source" position={to} isConnectable={false} className={dot} />
    </div>
  );
}
const NODE_TYPES = { step: StepCard };

const FIT = { padding: 0.04, maxZoom: 1 };
/** Keeps all steps in view when the window changes size. */
function Refit() {
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const { fitView } = useReactFlow();
  useEffect(() => void fitView(FIT), [fitView, height, width]);
  return null;
}

/** Four across, then back along a second row, so each arrow is short. On a phone: one column. */
function place(i: number, column: boolean) {
  if (column) return { position: { x: 0, y: i * 178 }, from: Position.Top, to: Position.Bottom };
  const below = i > 3;
  return {
    position: { x: (below ? 7 - i : i) * 253, y: below ? 226 : 0 },
    from: i === 4 ? Position.Top : below ? Position.Right : Position.Left,
    to: i === 3 ? Position.Bottom : below ? Position.Left : Position.Right,
  };
}

export function FlowChart({ steps, column }: { steps: Step[]; column: boolean }) {
  const nodes = useMemo<StepNode[]>(
    () =>
      steps.map((step, i) => {
        const { position, from, to } = place(i, column);
        return { id: step.id, type: "step", position, data: { step, from, to, column } };
      }),
    [column, steps]
  );
  const edges = useMemo<Edge[]>(
    () =>
      steps.slice(1).map((step, i) => {
        const running = ["Active", "Simulated"].includes(step.tag) && ["Active", "Simulated"].includes(steps[i].tag);
        return {
          id: `${steps[i].id}-${step.id}`,
          source: steps[i].id,
          target: step.id,
          animated: running,
          style: { strokeWidth: 2, stroke: running ? "var(--ink)" : "var(--line)" },
        };
      }),
    [steps]
  );
  // The page scrolls normally over the chart. There is nothing to move or connect.
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      fitView
      fitViewOptions={FIT}
      minZoom={0.3}
      maxZoom={1}
      nodesDraggable={false}
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      elementsSelectable={false}
      panOnDrag={false}
      zoomOnScroll={false}
      zoomOnPinch={false}
      zoomOnDoubleClick={false}
      preventScrolling={false}
      aria-label="Steps from camera to voice"
    >
      <Refit />
    </ReactFlow>
  );
}
