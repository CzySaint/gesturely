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
  { mirrored = false, leftColor = "#34d399", rightColor = "#22d3ee" }: DrawOptions = {}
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
    const style = { color: "rgba(161, 161, 170, 0.8)", lineWidth: width / 2 };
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
      color: "rgba(250, 204, 21, 0.7)",
      lineWidth: width,
    });
  }
  for (const hand of frame.hands) {
    const points = place(hand.landmarks);
    const color = hand.handedness === "Left" ? leftColor : rightColor;
    draw.drawConnectors(points, HandLandmarker.HAND_CONNECTIONS, { color, lineWidth: width });
    draw.drawLandmarks(points, { color: "#f4f4f5", fillColor: color, lineWidth: 1, radius: width * 1.4 });
  }
}

export function clearCanvas(canvas: HTMLCanvasElement | null): void {
  canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}
