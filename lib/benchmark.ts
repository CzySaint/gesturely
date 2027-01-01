import { assetCached, trackerModelUrls } from "./assets";
import { LandmarkerClient } from "./landmarkerClient";
import { loadOnnxPredictor } from "./onnxPredictor";
import type { Delegate, StageName } from "./tracking";

export const BENCHMARK_FORMAT = "gesturely-benchmark-1";
const FRAMES = 50;
const WARMUP_FRAMES = 3;
/** A frame can fail without a message, so waiting has to end somewhere */
const FRAME_LIMIT_MS = 12_000;

/** Everything here is measured on this device, now. */
export interface DeviceBenchmark {
  format: typeof BENCHMARK_FORMAT;
  measuredAt: string;
  device: { browser: string; platform: string; mobile: boolean; cores: number | null };
  stage: StageName;
  /** Without a camera, blank frames are used. The tracker then only searches for hands. */
  input: "camera" | "blank frames";
  /** Time from nothing to a tracker that is ready, first and second time */
  starts: { from: "download" | "browser cache"; ms: number }[];
  tracker: { delegate: Delegate; frames: number; medianMs: number; p95Ms: number; maxFps: number };
  /** null: no trained model is installed */
  recognizer: { modelVersion: string; medianMs: number } | null;
}

const round = (value: number) => Math.round(value * 100) / 100;
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
}

function describeDevice(): DeviceBenchmark["device"] {
  const agent = navigator.userAgent;
  const name = /(Edg|OPR|SamsungBrowser|Firefox|CriOS|Chrome|Version)\/(\d+)/.exec(agent);
  return {
    browser: name ? `${name[1] === "Version" ? "Safari" : name[1]} ${name[2]}` : "unknown",
    platform: /Android|iPhone|iPad|Mac OS X|Windows|Linux/.exec(agent)?.[0] ?? "unknown",
    mobile: /Mobi|Android/i.test(agent),
    cores: navigator.hardwareConcurrency ?? null,
  };
}

/** Starts a tracker and returns a function that processes one frame and says how long it took. */
async function startTracker(stage: StageName) {
  const from = (await assetCached(trackerModelUrls(stage))) ? ("browser cache" as const) : ("download" as const);
  const startedAt = performance.now();
  let frameDone: ((ms: number) => void) | null = null;
  let frameFailed: ((error: Error) => void) | null = null;
  let client: LandmarkerClient | null = null;
  const delegate = await new Promise<Delegate>((resolve, reject) => {
    client = new LandmarkerClient(stage, {
      onReady: resolve,
      onFrame: (_, ms) => frameDone?.(ms),
      onProgress: () => {},
      onRestart: () => frameFailed?.(new Error("The tracker restarted during the test. Try again.")),
      onFailed: (reason) => {
        const error = new Error(
          /fetch|network/i.test(reason)
            ? "The tracker files could not be downloaded. Check the connection and try again."
            : `Hand tracking could not run: ${reason}`
        );
        reject(error);
        frameFailed?.(error);
      },
    });
  });
  const tracker = client as unknown as LandmarkerClient;
  return {
    delegate,
    start: { from, ms: Math.round(performance.now() - startedAt) },
    process: (source: HTMLVideoElement | HTMLCanvasElement) =>
      new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("The tracker did not answer. Try again.")), FRAME_LIMIT_MS);
        frameDone = (ms) => {
          clearTimeout(timer);
          resolve(ms);
        };
        frameFailed = (error) => {
          clearTimeout(timer);
          reject(error);
        };
        void tracker.send(source);
      }),
    dispose: () => tracker.dispose(),
  };
}

async function openCamera(): Promise<{ source: HTMLVideoElement; stop: () => void } | null> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } });
    const source = document.createElement("video");
    source.muted = true;
    source.playsInline = true;
    source.srcObject = stream;
    await source.play();
    return { source, stop: () => stream.getTracks().forEach((track) => track.stop()) };
  } catch {
    return null;
  }
}

function blankCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  canvas.getContext("2d")!.fillRect(0, 0, 640, 480);
  return canvas;
}

async function measureRecognizer(stage: StageName): Promise<DeviceBenchmark["recognizer"]> {
  const load = await loadOnnxPredictor(stage);
  if (load.status !== "ready") return null;
  const { predictor, card } = load;
  const input = {
    frames: new Float32Array(card.inputShape.reduce((a, b) => a * b)),
    shape: card.inputShape,
    language: card.language,
  };
  const times: number[] = [];
  for (let i = 0; i < FRAMES + WARMUP_FRAMES; i += 1) times.push((await predictor.predict(input)).latencyMs);
  await predictor.dispose();
  return { modelVersion: card.modelVersion, medianMs: quantile(times.slice(WARMUP_FRAMES), 0.5) };
}

export async function runDeviceBenchmark(
  stage: StageName,
  onStep: (message: string) => void = () => {}
): Promise<DeviceBenchmark> {
  onStep("Opening the camera...");
  const camera = await openCamera();
  try {
    onStep("Starting the tracker...");
    const first = await startTracker(stage);
    first.dispose();
    onStep("Starting it again from the browser cache...");
    const tracker = await startTracker(stage);
    const source = camera?.source ?? blankCanvas();
    const times: number[] = [];
    try {
      for (let i = 0; i < WARMUP_FRAMES; i += 1) await tracker.process(source);
      const startedAt = performance.now();
      for (let i = 0; i < FRAMES; i += 1) {
        times.push(await tracker.process(source));
        if (i % 10 === 0) onStep(`Tracking frame ${i + 1} of ${FRAMES}...`);
      }
      const elapsed = performance.now() - startedAt;
      onStep("Timing the recognition model...");
      return {
        format: BENCHMARK_FORMAT,
        measuredAt: new Date().toISOString(),
        device: describeDevice(),
        stage,
        input: camera ? "camera" : "blank frames",
        starts: [first.start, tracker.start],
        tracker: {
          delegate: tracker.delegate,
          frames: FRAMES,
          medianMs: quantile(times, 0.5),
          p95Ms: quantile(times, 0.95),
          maxFps: round((FRAMES * 1000) / elapsed),
        },
        recognizer: await measureRecognizer(stage),
      };
    } finally {
      tracker.dispose();
    }
  } finally {
    camera?.stop();
  }
}
