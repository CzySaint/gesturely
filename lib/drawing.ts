import type { DrawingUtils, HandLandmarker, HolisticLandmarker } from "@mediapipe/tasks-vision";
import type { LandmarkPoint, TrackedFrame } from "./normalizeLandmarks";

interface Vision {
  DrawingUtils: typeof DrawingUtils;
  HandLandmarker: typeof HandLandmarker;
  HolisticLandmarker: typeof HolisticLandmarker;
}

// Loaded on first use, so pages without a skeleton do not download it.
let vision: Vision | null = null;
let loading: Promise<unknown> | null = null;

/** Blue and white differ in lightness too, so they stay apart without color vision. */
export const HAND_COLORS = { Left: "#6EC6FF", Right: "#FFFFFF" } as const;
const OUTLINE = "rgba(0, 0, 0, 0.55)";

export interface DrawOptions {
  /** Flip horizontally to match a mirrored selfie view. Data is never mirrored. */
  mirrored?: boolean;
  leftColor?: string;
  rightColor?: string;
}

/** Draws tracked hands, and pose and face outlines when present, sized to the frame. */
export function drawFrame(
  canvas: HTMLCanvasElement,
  frame: Pick<TrackedFrame, "hands" | "pose" | "face" | "width" | "height">,
  { mirrored = false, leftColor = HAND_COLORS.Left, rightColor = HAND_COLORS.Right }: DrawOptions = {}
): void {
  if (!vision) {
    loading ??= import("@mediapipe/tasks-vision").then((loaded) => {
      vision = loaded;
    });
    return;
  }
  if (canvas.width !== frame.width || canvas.height !== frame.height) {
    canvas.width = frame.width;
    canvas.height = frame.height;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const draw = new vision.DrawingUtils(ctx);
  const { HandLandmarker, HolisticLandmarker } = vision;
  const width = Math.max(1.5, Math.min(frame.width, frame.height) / 220);
  const place = (points: LandmarkPoint[]) =>
    points.map((pt) => ({ ...pt, x: mirrored ? 1 - pt.x : pt.x, visibility: 1 }));

  if (frame.face?.length) {
    const face = place(frame.face);
    const style = { color: "rgba(185, 194, 197, 0.6)", lineWidth: width / 2 };
    for (const part of [
      HolisticLandmarker.FACE_LANDMARKS_FACE_OVAL,
      HolisticLandmarker.FACE_LANDMARKS_LIPS,
      HolisticLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
      HolisticLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
    ]) {
      draw.drawConnectors(face, part, style);
    }
  }
  if (frame.pose?.length) {
    draw.drawConnectors(place(frame.pose), HolisticLandmarker.POSE_CONNECTIONS, {
      color: "rgba(185, 194, 197, 0.8)",
      lineWidth: width,
    });
  }
  for (const hand of frame.hands) {
    const points = place(hand.landmarks);
    const color = hand.handedness === "Left" ? leftColor : rightColor;
    // A dark edge keeps the lines visible on skin and on bright walls.
    draw.drawConnectors(points, HandLandmarker.HAND_CONNECTIONS, { color: OUTLINE, lineWidth: width * 2.2 });
    draw.drawConnectors(points, HandLandmarker.HAND_CONNECTIONS, { color, lineWidth: width });
    draw.drawLandmarks(points, { color: "#000000", fillColor: color, lineWidth: 1, radius: width * 1.3 });
  }
}

export function clearCanvas(canvas: HTMLCanvasElement | null): void {
  canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}
