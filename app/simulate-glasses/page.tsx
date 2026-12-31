"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Camera, CameraOff, Eye, FlipHorizontal2, Glasses, Radio } from "lucide-react";
import { ModeToggle } from "@/components/ModeToggle";
import { ErrorNote, ModelNotice, StatusBadge } from "@/components/Status";
import { toText, type Token } from "@/lib/composer";
import { simulateGlove } from "@/lib/demoSigns";
import { useGestureTracker, type TrackerMode } from "@/lib/useGestureTracker";
import { useRecognizer } from "@/lib/useRecognizer";

function WristOrientationCube({
  pitch,
  roll,
  yaw,
}: {
  pitch: number;
  roll: number;
  yaw: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rotationRef = useRef({ pitch, roll, yaw });
  rotationRef.current = { pitch, roll, yaw };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const width = el.clientWidth || 120;
    const height = el.clientHeight || 96;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0.4, 3.1);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.innerHTML = "";
    el.appendChild(renderer.domElement);

    const geometry = new THREE.BoxGeometry(1.3, 0.35, 1.7);
    const edges = new THREE.EdgesGeometry(geometry);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x22d3ee })
    );
    const fill = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: 0x083344,
        transparent: true,
        opacity: 0.45,
      })
    );

    const group = new THREE.Group();
    group.add(fill);
    group.add(line);
    scene.add(group);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const { pitch: p, roll: r, yaw: y } = rotationRef.current;
      group.rotation.x = THREE.MathUtils.degToRad(p);
      group.rotation.z = THREE.MathUtils.degToRad(r);
      group.rotation.y = THREE.MathUtils.degToRad(y);
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      geometry.dispose();
      edges.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="h-24 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950"
      aria-label="3D wrist orientation (simulated)"
    />
  );
}

const FINGER_NAMES = ["Thumb", "Index", "Middle", "Ring", "Pinky"];

export default function SimulateGlassesPage() {
  const [fusionEnabled, setFusionEnabled] = useState(true);
  const [combinerMode, setCombinerMode] = useState(false);
  const [mirroredCombiner, setMirroredCombiner] = useState(true);
  const [tokens, setTokens] = useState<Token[]>([]);
  const onToken = useCallback((token: Token) => setTokens((t) => [...t, token].slice(-18)), []);
  const recognizer = useRecognizer({ stage: "letters", onToken });
  const tracker = useGestureTracker({ initialMode: "demo", onPacket: recognizer.push });
  const { mode, cameraActive, cameraStarting, cameraError, packet, trackingState } = tracker;
  const demo = trackingState === "demo";

  const changeMode = (next: TrackerMode) => {
    setTokens([]);
    recognizer.reset();
    tracker.setMode(next);
  };

  // The caption floats above the hand. The webcam view is mirrored; the demo is not.
  const palm = packet?.frame.hands[0]?.landmarks[9];
  const anchorX = palm ? (cameraActive ? 1 - palm.x : palm.x) : 0.5;
  const anchorY = Math.max(0.14, Math.min(0.75, (palm?.y ?? 0.45) - 0.16));

  // No glove hardware exists. Only the scripted demo shows pretend readings.
  const glove =
    fusionEnabled && packet?.demoLetter
      ? simulateGlove(packet.demoLetter, packet.frame.timestampMs / 1000)
      : null;
  const [top] = recognizer.result.candidates;

  return (
    <main
      className={`min-h-[calc(100dvh-3.5rem)] transition-colors ${
        combinerMode ? "bg-black" : "bg-zinc-950"
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
        {/* Top Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <Glasses className="h-4 w-4 text-cyan-400" />
            <div>
              <h1 className="text-sm font-semibold text-zinc-100">
                Glasses concept simulator
              </h1>
              <p className="font-mono text-[11px] text-zinc-400">
                How captions could look in glasses. No glasses hardware exists yet.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ModeToggle mode={mode} onChange={changeMode} />

            <button
              type="button"
              onClick={() => {
                if (cameraActive) return tracker.stopCamera();
                if (demo) changeMode("live");
                void tracker.startCamera("user");
              }}
              disabled={cameraStarting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:border-cyan-400/50 hover:text-cyan-300"
            >
              {cameraActive ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{cameraActive ? "Stop Cam" : cameraStarting ? "Starting..." : "Use Webcam"}</span>
            </button>

            <button
              type="button"
              onClick={() => setFusionEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                fusionEnabled
                  ? "border-amber-400/40 bg-amber-400/15 text-amber-200"
                  : "border-zinc-700 bg-zinc-950 text-zinc-300"
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{fusionEnabled ? "Glove concept on" : "Camera only"}</span>
            </button>

            <button
              type="button"
              onClick={() => setCombinerMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                combinerMode
                  ? "border-cyan-400 bg-cyan-400 text-zinc-950"
                  : "border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-cyan-400/40"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>45° Optical Combiner</span>
            </button>

            {combinerMode && (
              <button
                type="button"
                onClick={() => setMirroredCombiner((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                  mirroredCombiner
                    ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-200"
                    : "border-zinc-700 bg-zinc-950 text-zinc-400"
                }`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span>scaleX(-1)</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 space-y-2">
          <ErrorNote message={cameraError} />
          {!demo && <ModelNotice model={recognizer.model} />}
        </div>

        {/* Main Glasses POV Viewport + Side Fusion Telemetry */}
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
          {/* Eyewear FOV Container */}
          <div
            className={`relative h-[66vh] min-h-[420px] overflow-hidden rounded-3xl border ${
              combinerMode ? "border-zinc-900 bg-black" : "border-zinc-800 bg-zinc-950"
            }`}
            style={{
              transform: combinerMode && mirroredCombiner ? "scaleX(-1)" : undefined,
            }}
          >
            {/* Video Feed (hidden in 45° pure optical combiner mode) */}
            <video
              ref={tracker.videoRef}
              playsInline
              muted
              className={`h-full w-full scale-x-[-1] object-cover ${
                cameraActive && !combinerMode ? "opacity-85" : "invisible"
              }`}
            />

            {/* Subtle optical room backdrop in non-combiner demo mode */}
            {!combinerMode && !cameraActive && (
              <div className="bg-optical-grid absolute inset-0 opacity-60" />
            )}

            {/* 21-point Hand Skeleton Canvas */}
            <canvas
              ref={tracker.canvasRef}
              width={640}
              height={480}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />

            {/* Subtle Eyewear Frame Vignette */}
            {!combinerMode && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-3xl shadow-[inset_0_0_110px_rgba(0,0,0,0.92)] ring-1 ring-inset ring-cyan-400/15"
              />
            )}

            {/* Floating /hud Caption Pill anchored above detected hand via translate3d */}
            <div
              className="pointer-events-none absolute z-20 transition-all duration-75 will-change-transform"
              style={{
                left: `${(anchorX * 100).toFixed(1)}%`,
                top: `${(anchorY * 100).toFixed(1)}%`,
                transform: "translate3d(-50%, -100%, 0)",
              }}
            >
              <div className="flex items-center gap-2.5 rounded-full border border-cyan-400/60 bg-black/85 px-4 py-2 shadow-[0_0_24px_rgba(34,211,238,0.28)] backdrop-blur">
                <span className="font-mono text-lg font-bold text-cyan-300">{packet?.demoLetter ?? top?.gloss ?? "—"}</span>
                <span className="h-4 w-px bg-zinc-700" />
                <span className="font-mono text-sm font-medium text-zinc-50">
                  {toText(tokens) || "Ready"}
                </span>
                <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                  {demo ? "Demo" : top ? `${(top.confidence * 100).toFixed(0)}%` : "No result"}
                </span>
              </div>
            </div>

            {/* Bottom Corner Optical Reticle */}
            <div className="pointer-events-none absolute inset-x-5 bottom-4 flex items-center justify-between font-mono text-[11px] text-cyan-400/80">
              <StatusBadge tracking={trackingState} model={recognizer.model} telemetry={tracker.telemetry} />
              <span>
                {combinerMode ? "45° COMBINER (#000)" : "Glasses concept view"}
              </span>
            </div>
          </div>

          {/* Right Panel: Camera vs Motion Glove Fusion */}
          <aside className="flex flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">
                  {fusionEnabled ? "Motion glove concept" : "Camera only"}
                </h2>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                    fusionEnabled
                      ? "bg-amber-400/15 text-amber-300"
                      : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {glove ? "Hardware simulation" : fusionEnabled ? "No glove connected" : "Glove off"}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {fusionEnabled
                  ? "Concept only. No glove has been built, and these pretend readings are never used for recognition."
                  : "The camera alone tracks the hand."}
              </p>
            </div>

            {/* 5 Finger Flex Bars */}
            <div className="space-y-2.5">
              {FINGER_NAMES.map((finger, idx) => {
                const rawVal = glove?.flex[idx] ?? 0;
                const pct = Math.round(rawVal * 100);
                return (
                  <div key={finger}>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-zinc-300">{finger} Flex</span>
                      <span className="text-cyan-300">{glove ? `${pct}%` : "—"}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-zinc-950">
                      <div
                        className="h-full rounded-full bg-cyan-400 transition-all duration-100"
                        style={{ width: `${pct}%`, opacity: glove ? 1 : 0.2 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 3D Wrist Orientation Preview */}
            <div>
              <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-zinc-400">
                <span>Wrist Orientation (IMU)</span>
                <span className="text-zinc-200">
                  {glove
                    ? `${glove.orientation.pitch}° / ${glove.orientation.roll}° / ${glove.orientation.yaw}°`
                    : "—"}
                </span>
              </div>
              <WristOrientationCube
                pitch={glove?.orientation.pitch ?? 0}
                roll={glove?.orientation.roll ?? 0}
                yaw={glove?.orientation.yaw ?? 0}
              />
            </div>

            <button
              type="button"
              onClick={() => setTokens([])}
              className="rounded-xl border border-zinc-700 bg-zinc-950 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-600 hover:text-zinc-100"
            >
              Clear caption
            </button>
          </aside>
        </div>
      </div>
    </main>
  );
}
