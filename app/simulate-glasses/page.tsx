"use client";

import { useCallback, useEffect, useState } from "react";
import { Camera, FlipHorizontal2, Square } from "lucide-react";
import { GLASSES } from "@/components/glasses";
import { HEADERS } from "@/components/headers";
import { ModelNotice, ProblemHelp, StartSteps, StatusBadge } from "@/components/Status";
import { Badge } from "@/components/ui/Badge";
import { PAGE, PageHeader, Section } from "@/components/ui/Layout";
import { Segmented } from "@/components/ui/Segmented";
import { onCaption } from "@/lib/captionChannel";
import { addToken, toText, type Token } from "@/lib/composer";
import { percent } from "@/lib/format";
import { useGestureTracker } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export default function SimulateGlassesPage() {
  const [view, setView] = useState<"scene" | "combiner">("scene");
  const [flipped, setFlipped] = useState(true);
  const [tokens, setTokens] = useState<Token[]>([]);
  const [fromLive, setFromLive] = useState("");
  const onToken = useCallback((token: Token) => setTokens((t) => addToken(t, token, 18)), []);
  const recognizer = useRecognizer({ stage: "letters", onToken });
  const tracker = useGestureTracker({ onPacket: recognizer.push });
  const { cameraActive, cameraStarting, packet, phase, problem } = tracker;
  useEffect(() => onCaption(setFromLive), []);

  const own = toText(tokens);
  const caption = own || fromLive;
  const [top] = recognizer.result.candidates;
  const combiner = view === "combiner";

  // The caption floats above the hand. The camera picture is mirrored, so x is too.
  const palm = packet?.frame.hands[0]?.landmarks[9];
  const x = clamp(1 - (palm?.x ?? 0.5), 0.35, 0.65);
  const y = clamp((palm?.y ?? 0.6) - 0.16, 0.34, 0.75);

  return (
    <main className={PAGE}>
      <PageHeader {...HEADERS.glasses}>
        <Segmented
          label="View"
          hideLabel
          value={view}
          onChange={setView}
          options={[
            { value: "scene", label: "Wearer’s view" },
            { value: "combiner", label: "45° combiner" },
          ]}
        />
      </PageHeader>

      <div className={GLASSES.grid}>
        <section aria-label="Simulated lens">
          <p className="mb-4"><Badge tone="caution" icon="simulated">Hardware Concept Simulation</Badge></p>
          <div className={GLASSES.lens}>
            {/* A beam splitter shows a mirror image, so the screen is flipped to read correctly. */}
            <div className={`absolute inset-0 ${combiner && flipped ? "scale-x-[-1]" : ""}`}>
              <video
                ref={tracker.videoRef}
                playsInline
                muted
                aria-label="Camera picture"
                className={`h-full w-full scale-x-[-1] object-cover ${cameraActive && !combiner ? "" : "invisible"}`}
              />
              <canvas
                ref={tracker.canvasRef}
                width={640}
                height={480}
                aria-hidden
                className={`pointer-events-none absolute inset-0 h-full w-full scale-x-[-1] object-cover ${combiner ? "invisible" : ""}`}
              />
              {(caption || phase === "ready") && (
                <div
                  className="pointer-events-none absolute w-max max-w-[66%] -translate-x-1/2 -translate-y-full rounded-[6px] bg-black px-4 py-2 text-center"
                  style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                >
                  <p aria-live="polite" className={`caption !text-[clamp(1.25rem,1rem+1.6vw,2.25rem)] ${caption ? "" : "!font-normal !text-soft"}`}>
                    {caption || "No caption yet"}
                  </p>
                  {top && <p className="font-mono text-xs text-soft">{top.gloss} {percent(top.confidence)}</p>}
                </div>
              )}
            </div>
            {phase !== "ready" && !caption && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-[16%] pt-10 text-center">
                {problem ? (
                  <div className="text-left"><ProblemHelp problem={problem} /></div>
                ) : phase === "off" ? (
                  <p className="max-w-sm text-lg">Start the camera, or translate on the Live page in another tab of this browser.</p>
                ) : (
                  <div className="text-left"><StartSteps phase={phase} telemetry={tracker.telemetry} /></div>
                )}
              </div>
            )}
            <div className="absolute inset-x-0 top-4 flex justify-center"><StatusBadge phase={phase} model={recognizer.model} /></div>
          </div>

          <div className={GLASSES.keys}>
            {cameraActive || cameraStarting ? (
              <button type="button" className="key" onClick={tracker.stopCamera}><Square aria-hidden /> Stop camera</button>
            ) : (
              <button type="button" className="key key-go" onClick={() => void tracker.startCamera("user")}><Camera aria-hidden /> Start camera</button>
            )}
            <button type="button" className="key" disabled={!caption} onClick={() => { setTokens([]); setFromLive(""); }}>Clear caption</button>
            {combiner && (
              <button type="button" className="key" aria-pressed={flipped} onClick={() => setFlipped((on) => !on)}>
                <FlipHorizontal2 aria-hidden /> Flip for the mirror
              </button>
            )}
          </div>
          {cameraActive && <div className="mt-4"><ModelNotice model={recognizer.model} /></div>}
        </section>

        <div className="space-y-9">
          <Section title="Where the caption comes from">
            <p>
              {own ? "This camera." : fromLive ? "The Live page in another tab." : "Nothing yet. It can come from this camera or the Live page."}
            </p>
            <p className="mt-2 text-sm text-soft">Only real translations appear here. Nothing is scripted.</p>
          </Section>
          <Section title="The idea">
            <p>
              A phone tracks the hands and reads the signs. Light glasses only show the caption, reflected into view by a
              half-mirror at 45°.
            </p>
            <p className="mt-2 text-sm text-soft">The combiner view is what the tiny screen would show. Black areas look transparent.</p>
          </Section>
          <Section title="Hardware is on hold">
            <p>
              No glasses or motion glove exist, and nothing here reads a sensor. Hardware waits until the software has been
              tested with signers.
            </p>
          </Section>
        </div>
      </div>
    </main>
  );
}
