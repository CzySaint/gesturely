import {
  FilesetResolver,
  HandLandmarker,
  HolisticLandmarker,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import { fetchAsset } from "../lib/assets";
import type { HandObservation, LandmarkPoint, TrackedFrame } from "../lib/normalizeLandmarks";
import type { WorkerRequest, WorkerResponse } from "../lib/tracking";

// One worker holds one landmarker. To change mode or delegate, the page terminates the
// worker and starts another, which is the only reliable way to free MediaPipe's memory.

// MediaPipe prints its notes to console.error. Real errors still go there.
const { error, info } = console;
console.error = (...args) => (String(args[0]).startsWith("INFO:") ? info : error).apply(console, args);

type Detect = (bitmap: ImageBitmap, timestampMs: number) => Omit<TrackedFrame, "width" | "height" | "timestampMs">;
let detect: Detect | null = null;

const reply = (message: WorkerResponse) => self.postMessage(message);
const points = (landmarks: NormalizedLandmark[]): LandmarkPoint[] =>
  landmarks.map(({ x, y, z }) => ({ x, y, z }));

async function init(request: Extract<WorkerRequest, { type: "init" }>): Promise<void> {
  const model = await fetchAsset(request.modelUrls, (loadedBytes, totalBytes) =>
    reply({ type: "progress", loadedBytes, totalBytes })
  );
  const vision = await FilesetResolver.forVisionTasks(request.wasmBase);
  // Downloaded here rather than by MediaPipe, which would be silent for the whole download.
  const wasm = await fetchAsset([vision.wasmBinaryPath.toString()], (loadedBytes, totalBytes) =>
    reply({ type: "progress", loadedBytes, totalBytes })
  );
  vision.wasmBinaryPath = URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }));
  reply({ type: "starting" });
  const baseOptions = { modelAssetBuffer: model, delegate: request.delegate };

  if (request.stage === "letters") {
    const landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions,
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.5,
    });
    detect = (bitmap, timestampMs) => {
      const result = landmarker.detectForVideo(bitmap, timestampMs);
      return {
        hands: result.landmarks.map((landmarks, i) => ({
          landmarks: points(landmarks),
          handedness: result.handedness[i][0].categoryName === "Left" ? "Left" : "Right",
          score: result.handedness[i][0].score,
        })),
        pose: null,
        face: null,
      };
    };
    return;
  }

  const landmarker = await HolisticLandmarker.createFromOptions(vision, {
    baseOptions,
    runningMode: "VIDEO",
  });
  detect = (bitmap, timestampMs) => {
    const result = landmarker.detectForVideo(bitmap, timestampMs);
    const hand = (found: NormalizedLandmark[][], handedness: "Left" | "Right"): HandObservation[] =>
      found[0]?.length ? [{ landmarks: points(found[0]), handedness, score: 1 }] : [];
    return {
      hands: [
        ...hand(result.leftHandLandmarks, "Left"),
        ...hand(result.rightHandLandmarks, "Right"),
      ],
      pose: result.poseLandmarks[0]?.length ? points(result.poseLandmarks[0]) : null,
      face: result.faceLandmarks[0]?.length ? points(result.faceLandmarks[0]) : null,
    };
  };
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === "init") {
    try {
      await init(data);
      // The first picture makes the GPU build its programs, which can take over 10 seconds.
      // Doing that here keeps "ready" honest and lets a broken GPU fail before it is needed.
      const blank = await createImageBitmap(new ImageData(640, 480));
      detect?.(blank, 0);
      blank.close();
      reply({ type: "ready" });
    } catch (error) {
      reply({ type: "error", phase: "init", message: String(error) });
    }
    return;
  }

  const { bitmap, timestampMs } = data;
  try {
    if (!detect) throw new Error("Landmarker is not ready");
    const startedAt = performance.now();
    const found = detect(bitmap, timestampMs);
    reply({
      type: "result",
      frame: { ...found, width: bitmap.width, height: bitmap.height, timestampMs },
      detectMs: performance.now() - startedAt,
    });
  } catch (error) {
    reply({ type: "error", phase: "detect", message: String(error) });
  } finally {
    bitmap.close();
  }
};
