"use client";

import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Camera, Square } from "lucide-react";
import { CaptionBand, CaptionExtras, CaptionKeys, SpeakKey, useCaption } from "@/components/Caption";
import { DeviceCheck } from "@/components/DeviceCheck";
import { EventLog } from "@/components/EventLog";
import { HEADERS } from "@/components/headers";
import { ParityCheck } from "@/components/ParityCheck";
import { Reading } from "@/components/Reading";
import { ResultsViewer } from "@/components/ResultsViewer";
import { InspectorSkeleton } from "@/components/skeletons";
import { PAGE, PageHeader, Section } from "@/components/ui/Layout";
import { Segmented } from "@/components/ui/Segmented";
import { Viewfinder } from "@/components/Viewfinder";
import { WORK } from "@/components/work";
import { addToken, type Token } from "@/lib/composer";
import type { Experiment } from "@/lib/experiments";
import type { InspectorSource } from "@/lib/inspector";
import type { StageName } from "@/lib/tracking";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

// It reads this browser's storage and worker, so there is nothing to draw on the server.
const Inspector = dynamic(() => import("@/components/inspector/Inspector").then(({ Inspector }) => Inspector), {
  ssr: false,
  loading: InspectorSkeleton,
});

const SIZES = { full: undefined, "480": 480, "320": 320 } as const;

export function Workspace({ experiments }: { experiments: Experiment[] }) {
  const [stage, setStage] = useState<StageName>("letters");
  const [webgpu, setWebgpu] = useState(false);
  const [size, setSize] = useState<keyof typeof SIZES>("full");
  const [tokens, setTokens] = useState<Token[]>([]);
  const onToken = useCallback((token: Token) => setTokens((t) => addToken(t, token, 60)), []);
  const recognizer = useRecognizer({ stage, webgpu, onToken });
  const tracker = useGestureTracker({ stage, maxWidth: SIZES[size], onPacket: recognizer.push });
  const { packet, trackingState, cameraActive } = tracker;
  const demo = trackingState === "demo";
  const caption = useCaption({ tokens, setTokens, language: "asl", demo, onClear: recognizer.reset });
  const inspected = useRef<InspectorSource>({ tracker, recognizer, motion: recognizer.motion, words: [], language: "asl" });
  inspected.current = { tracker, recognizer, motion: recognizer.motion, words: caption.words, language: "asl" };

  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };

  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.workspace} />
      <div className={WORK.page}>
        <section aria-label="Camera and settings">
          <div className={WORK.settings}>
            <Segmented
              label="Read"
              value={stage}
              onChange={setStage}
              options={[
                { value: "letters", label: "Letters" },
                { value: "words", label: "Signs" },
              ]}
            />
            <Segmented
              label="Recognizer runs on"
              value={webgpu ? "webgpu" : "wasm"}
              onChange={(next) => setWebgpu(next === "webgpu")}
              options={[
                { value: "wasm", label: "WASM" },
                { value: "webgpu", label: "WebGPU (trial)" },
              ]}
            />
            <Segmented
              label="Picture width for tracking"
              value={size}
              onChange={setSize}
              options={[
                { value: "full", label: "Full" },
                { value: "480", label: "480 px" },
                { value: "320", label: "320 px" },
              ]}
            />
          </div>
          <div className={WORK.top}>
            <Viewfinder tracker={tracker} model={recognizer.model} mirrored={cameraActive} className={WORK.picture} off="Start the camera to fill the readings below." />
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2">
                {cameraActive || tracker.cameraStarting ? (
                  <button type="button" className="key" onClick={tracker.stopCamera}><Square aria-hidden /> Stop camera</button>
                ) : (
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
                )}
                <button type="button" className="key" aria-pressed={demo} disabled={cameraActive} onClick={() => changeMode(demo ? "live" : "demo")}>Scripted demo</button>
              </div>
              <CaptionBand caption={caption} hold={recognizer.commit.progress} />
              <CaptionKeys caption={caption} />
              <SpeakKey caption={caption} className="w-full" />
              <Reading result={recognizer.result} model={recognizer.model} demoLetter={packet?.demoLetter ?? null} />
              <CaptionExtras caption={caption} />
            </div>
          </div>
        </section>

        <Section title="Live data"><Inspector source={inspected} /></Section>

        <div className={WORK.checks}>
          <EventLog />
          <div className="space-y-12">
            <ParityCheck />
            <DeviceCheck stage={stage} title="Device benchmark" disabled={cameraActive} />
          </div>
        </div>

        <ResultsViewer built={experiments} />
      </div>
    </main>
  );
}
