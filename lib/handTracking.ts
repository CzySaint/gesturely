import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import type { LandmarkPoint } from "./normalizeLandmarks";

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17],            // Palm bridge
];

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const HAND_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let landmarkerPromise: Promise<HandLandmarker> | null = null;

/**
 * Lazily initializes and caches MediaPipe HandLandmarker (float16, VIDEO mode,
 * up to 2 hands). Automatically falls back from GPU delegate to CPU if needed.
 */
export async function getHandLandmarker(): Promise<HandLandmarker> {
  if (landmarkerPromise) return landmarkerPromise;

  landmarkerPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    try {
      return await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
    } catch {
      return await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5,
      });
    }
  })().catch((err) => {
    landmarkerPromise = null;
    throw err;
  });

  return landmarkerPromise;
}

export interface SkeletonDrawOptions {
  mirrored?: boolean;
  lineColor?: string;
  jointColor?: string;
  wristColor?: string;
  lineWidth?: number;
  jointRadius?: number;
  clear?: boolean;
}

/**
 * Draws 21-point hand skeletons onto an HTML5 Canvas in high-contrast sci-fi style.
 */
export function drawHandSkeleton(
  ctx: CanvasRenderingContext2D,
  hands: LandmarkPoint[][],
  width: number,
  height: number,
  options: SkeletonDrawOptions = {}
): void {
  const {
    mirrored = false,
    lineColor = "rgba(34, 211, 238, 0.85)", // cyan-400
    jointColor = "#f4f4f5",
    wristColor = "#22d3ee",
    lineWidth = 2.25,
    jointRadius = 3.5,
    clear = true,
  } = options;

  if (clear) {
    ctx.clearRect(0, 0, width, height);
  }

  for (let h = 0; h < hands.length; h++) {
    const landmarks = hands[h];
    if (!landmarks || landmarks.length < 21) continue;

    const toPx = (pt: LandmarkPoint) => ({
      x: (mirrored ? 1 - pt.x : pt.x) * width,
      y: pt.y * height,
    });

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = h === 0 ? lineColor : "rgba(52, 211, 153, 0.85)";
    ctx.lineWidth = lineWidth;

    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const a = toPx(landmarks[startIdx]);
      const b = toPx(landmarks[endIdx]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    for (let i = 0; i < landmarks.length; i++) {
      const p = toPx(landmarks[i]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, i === 0 ? jointRadius + 2 : jointRadius, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? wristColor : jointColor;
      ctx.fill();

      if (i === 0 || i === 4 || i === 8 || i === 12 || i === 16 || i === 20) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, jointRadius + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = i === 0 ? "rgba(34, 211, 238, 0.55)" : "rgba(34, 211, 238, 0.35)";
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}
