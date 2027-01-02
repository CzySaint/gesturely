"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Camera, Square } from "lucide-react";
import { FLOW } from "@/components/flow";
import type { Step } from "@/components/FlowChart";
import { HEADERS } from "@/components/headers";
import { PAGE, PageHeader } from "@/components/ui/Layout";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Viewfinder } from "@/components/Viewfinder";
import { addToken, toText, type Token } from "@/lib/composer";
import { formatFps, formatMs, NONE, percent } from "@/lib/format";
import { useHealth } from "@/lib/health";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

const ChartSkeleton = () => (
  <SkeletonGroup label="the pipeline" className="h-full"><Skeleton className="h-full w-full" /></SkeletonGroup>
);
const FlowChart = dynamic(() => import("@/components/FlowChart").then(({ FlowChart }) => FlowChart), {
  ssr: false,
  loading: ChartSkeleton,
});

/** null until the browser has said how wide it is */
function useNarrow() {
  const [narrow, setNarrow] = useState<boolean | null>(null);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

export default function SystemFlowPage() {
  const narrow = useNarrow();
  const [tokens, setTokens] = useState<Token[]>([]);
  const onToken = useCallback((token: Token) => setTokens((t) => addToken(t, token, 24)), []);
  const recognizer = useRecognizer({ stage: "letters", onToken });
  const tracker = useGestureTracker({ onPacket: recognizer.push });
  const { trackingState, cameraActive, telemetry, packet } = tracker;
  const { model, result, commit, signs } = recognizer;
  const { status, health } = useHealth();
  const demo = trackingState === "demo";
  const tracking = trackingState === "tracking";
  const modelReady = model.status === "ready";
  const text = toText(tokens);

  const steps = useMemo<Step[]>(() => {
    const seen: Step["tag"] = demo ? "Simulated" : tracking ? "Active" : "Idle";
    const recognizing: Step["tag"] = model.status === "locked" ? "Idle" : !modelReady ? "Untrained" : demo ? "Idle" : tracking ? "Active" : "Ready";
    return [
      {
        id: "camera",
        title: "Camera",
        metric: tracking ? formatFps(telemetry.cameraFps) : demo ? "Not used in the demo" : NONE,
        detail: "Video stays in this browser. It is never saved or uploaded.",
        tag: demo ? "Idle" : seen,
      },
      {
        id: "tracker",
        title: "Hand tracker",
        metric: tracking ? `${formatFps(telemetry.fps)}, ${formatMs(telemetry.detectMs)}` : demo ? "Scripted frames" : NONE,
        detail: "MediaPipe finds hand points in a worker, on the GPU or the CPU.",
        tag: seen,
      },
      {
        id: "normalize",
        title: "Normalizer",
        metric: packet ? `${packet.normalized.vector126.length} values, hands: ${packet.normalized.handCount}` : NONE,
        detail: "Puts the wrist at zero and scales by palm size.",
        tag: seen,
      },
      {
        id: "recognize",
        title: "Recognizer",
        metric: modelReady ? `${result.candidates[0]?.gloss ?? "No answer"}, ${formatMs(result.latencyMs || null)}` : model.status === "locked" ? "Experimental, switched off" : `${signs.length} taught signs`,
        detail: "Runs trained models here. Signs you taught are compared with examples.",
        tag: recognizing,
      },
      {
        id: "commit",
        title: "Commit",
        metric: modelReady && tracking ? `${commit.state} ${percent(commit.progress)}` : NONE,
        detail: "Adds a letter once it is held still, and handles double letters.",
        tag: recognizing,
      },
      {
        id: "translate",
        title: "Sentence polish",
        metric: status === "checking" ? "Checking" : (health?.translate.model ?? "Word list on this device"),
        detail: "Sends common sign names only, and only when you press the key.",
        tag: "Optional",
      },
      {
        id: "voice",
        title: "Caption and voice",
        metric: text || NONE,
        detail: "Speaks with this device’s voice unless you choose another.",
        tag: text ? seen : "Idle",
      },
    ];
  }, [commit, demo, health, model.status, modelReady, packet, result, signs, status, telemetry, text, tracking]);

  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };

  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.flow} />
      <div className={FLOW.grid}>
        <section aria-label="Steps" className={FLOW.chart}>
          {narrow === null ? <ChartSkeleton /> : <FlowChart key={String(narrow)} steps={steps} column={narrow} />}
        </section>
        <div className={FLOW.side}>
          <Viewfinder tracker={tracker} model={model} mirrored={cameraActive} className="aspect-[4/3]" off="Start the camera to see each step work." />
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {cameraActive || tracker.cameraStarting ? (
                <button type="button" className="key col-span-2" onClick={tracker.stopCamera}><Square aria-hidden /> Stop camera</button>
              ) : (
                <>
                  <button
                    type="button"
                    className="key key-go"
                    onClick={() => {
                      if (demo) changeMode("live");
                      void tracker.startCamera("user");
                    }}
                  >
                    <Camera aria-hidden /> Start camera
                  </button>
                  <button type="button" className="key" aria-pressed={demo} onClick={() => changeMode(demo ? "live" : "demo")}>Scripted demo</button>
                </>
              )}
            </div>
            <p className="text-sm text-soft">
              There is no server database. Recordings and taught signs are kept in this browser. A shared database is a
              possible later step.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
