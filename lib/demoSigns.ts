import {
  normalizeFrame,
  type HandObservation,
  type LandmarkPoint,
  type TrackedFrame,
} from "./normalizeLandmarks";
import type { TrackerPacket } from "./tracking";

// Everything in this file is made up for demo mode. The hand poses are rough cartoons,
// NOT correct handshapes: never present them as signs, and never train on them.

interface DemoPose {
  /** Finger extensions, 0..1: [thumb, index, middle, ring, pinky] */
  extensions: [number, number, number, number, number];
  spread: number;
  orientation: { pitch: number; roll: number; yaw: number };
}

/** Pretend glove readings for the glasses concept page. No glove hardware exists. */
export interface SimulatedGlove {
  flex: number[];
  orientation: { pitch: number; roll: number; yaw: number };
}

const DEMO_POSE_MAP: Record<string, DemoPose> = {
  A: { extensions: [0.85, 0.1, 0.1, 0.1, 0.1], spread: 0.15, orientation: { pitch: 8, roll: -4, yaw: 2 } },
  B: { extensions: [0.2, 0.95, 0.95, 0.95, 0.95], spread: 0.1, orientation: { pitch: 6, roll: 0, yaw: 0 } },
  C: { extensions: [0.55, 0.52, 0.52, 0.5, 0.48], spread: 0.2, orientation: { pitch: 12, roll: -18, yaw: 14 } },
  D: { extensions: [0.35, 0.95, 0.25, 0.22, 0.2], spread: 0.18, orientation: { pitch: 10, roll: -5, yaw: 3 } },
  E: { extensions: [0.15, 0.22, 0.22, 0.22, 0.22], spread: 0.12, orientation: { pitch: 5, roll: -2, yaw: 0 } },
  F: { extensions: [0.35, 0.35, 0.92, 0.92, 0.92], spread: 0.32, orientation: { pitch: 14, roll: 6, yaw: -4 } },
  G: { extensions: [0.75, 0.9, 0.15, 0.12, 0.12], spread: 0.28, orientation: { pitch: -10, roll: 24, yaw: 18 } },
  H: { extensions: [0.5, 0.92, 0.9, 0.14, 0.12], spread: 0.12, orientation: { pitch: -8, roll: 22, yaw: 15 } },
  I: { extensions: [0.22, 0.12, 0.12, 0.14, 0.95], spread: 0.18, orientation: { pitch: 10, roll: -6, yaw: 4 } },
  J: { extensions: [0.25, 0.14, 0.14, 0.16, 0.94], spread: 0.2, orientation: { pitch: -16, roll: -22, yaw: -12 } },
  K: { extensions: [0.65, 0.92, 0.85, 0.15, 0.12], spread: 0.34, orientation: { pitch: 14, roll: 4, yaw: 6 } },
  L: { extensions: [0.95, 0.95, 0.12, 0.12, 0.12], spread: 0.4, orientation: { pitch: 8, roll: -4, yaw: 2 } },
  M: { extensions: [0.25, 0.32, 0.32, 0.32, 0.12], spread: 0.12, orientation: { pitch: -6, roll: 8, yaw: 0 } },
  N: { extensions: [0.25, 0.34, 0.34, 0.14, 0.12], spread: 0.12, orientation: { pitch: -4, roll: 6, yaw: 0 } },
  O: { extensions: [0.42, 0.44, 0.42, 0.4, 0.38], spread: 0.1, orientation: { pitch: 10, roll: -12, yaw: 10 } },
  P: { extensions: [0.62, 0.88, 0.8, 0.14, 0.12], spread: 0.3, orientation: { pitch: -32, roll: 12, yaw: 8 } },
  Q: { extensions: [0.78, 0.86, 0.14, 0.12, 0.12], spread: 0.24, orientation: { pitch: -36, roll: 10, yaw: 6 } },
  R: { extensions: [0.3, 0.92, 0.88, 0.14, 0.12], spread: 0.04, orientation: { pitch: 10, roll: 0, yaw: 2 } },
  S: { extensions: [0.3, 0.1, 0.1, 0.1, 0.1], spread: 0.1, orientation: { pitch: 6, roll: 0, yaw: 0 } },
  T: { extensions: [0.55, 0.3, 0.12, 0.12, 0.12], spread: 0.12, orientation: { pitch: 8, roll: -4, yaw: 0 } },
  U: { extensions: [0.28, 0.94, 0.94, 0.14, 0.12], spread: 0.06, orientation: { pitch: 10, roll: 0, yaw: 0 } },
  V: { extensions: [0.3, 0.95, 0.95, 0.14, 0.12], spread: 0.36, orientation: { pitch: 12, roll: 2, yaw: 4 } },
  W: { extensions: [0.28, 0.94, 0.95, 0.92, 0.14], spread: 0.34, orientation: { pitch: 10, roll: 2, yaw: 2 } },
  X: { extensions: [0.3, 0.55, 0.12, 0.12, 0.12], spread: 0.14, orientation: { pitch: 8, roll: -10, yaw: 8 } },
  Y: { extensions: [0.95, 0.14, 0.12, 0.14, 0.95], spread: 0.42, orientation: { pitch: 10, roll: -8, yaw: 4 } },
  Z: { extensions: [0.3, 0.94, 0.14, 0.12, 0.12], spread: 0.18, orientation: { pitch: 6, roll: 12, yaw: -10 } },
};

function getDemoPose(letter: string): DemoPose {
  return DEMO_POSE_MAP[letter.toUpperCase()] ?? DEMO_POSE_MAP.H;
}

function generateSyntheticHandLandmarks(
  letter: string,
  timeSec: number
): LandmarkPoint[] {
  const pose = getDemoPose(letter);
  const [extThumb, extIndex, extMiddle, extRing, extPinky] = pose.extensions;

  // Gentle organic breathing motion so the skeleton feels alive
  const bobX = Math.sin(timeSec * 1.4) * 0.018;
  const bobY = Math.cos(timeSec * 1.9) * 0.015;
  const wx = 0.5 + bobX;
  const wy = 0.58 + bobY + 0.16;

  const scale = 0.22;
  const pts: LandmarkPoint[] = new Array(21);
  pts[0] = { x: wx, y: wy, z: 0 };

  // Thumb chain (1..4)
  const thumbAngle = -0.95 - extThumb * 0.45;
  pts[1] = { x: wx - 0.18 * scale, y: wy - 0.14 * scale, z: -0.02 };
  pts[2] = { x: wx - 0.34 * scale, y: wy - 0.34 * scale, z: -0.03 };
  pts[3] = {
    x: pts[2].x + Math.cos(thumbAngle) * (0.14 + extThumb * 0.18) * scale,
    y: pts[2].y + Math.sin(thumbAngle) * (0.14 + extThumb * 0.18) * scale,
    z: -0.04,
  };
  pts[4] = {
    x: pts[3].x + Math.cos(thumbAngle - 0.15) * (0.1 + extThumb * 0.22) * scale,
    y: pts[3].y + Math.sin(thumbAngle - 0.15) * (0.1 + extThumb * 0.22) * scale,
    z: -0.05,
  };

  // Four main fingers: index(5..8), middle(9..12), ring(13..16), pinky(17..20)
  const fingerConfigs = [
    { baseIdx: 5, xOff: -0.22, mcpY: -0.58, ext: extIndex, fan: -pose.spread * 0.45, len: 1.0 },
    { baseIdx: 9, xOff: -0.04, mcpY: -0.63, ext: extMiddle, fan: -pose.spread * 0.12, len: 1.08 },
    { baseIdx: 13, xOff: 0.14, mcpY: -0.59, ext: extRing, fan: pose.spread * 0.2, len: 1.0 },
    { baseIdx: 17, xOff: 0.31, mcpY: -0.51, ext: extPinky, fan: pose.spread * 0.5, len: 0.84 },
  ];

  for (const cfg of fingerConfigs) {
    const mcpX = wx + cfg.xOff * scale;
    const mcpY = wy + cfg.mcpY * scale;
    pts[cfg.baseIdx] = { x: mcpX, y: mcpY, z: 0 };

    // Curled fingers fold forward & down toward the palm
    const reach = (0.15 + cfg.ext * 0.85) * cfg.len;
    const curlDrop = (1 - cfg.ext) * 0.34;
    const zCurl = -(1 - cfg.ext) * 0.11;

    pts[cfg.baseIdx + 1] = {
      x: mcpX + cfg.fan * 0.16 * scale,
      y: mcpY - (0.26 * reach - curlDrop * 0.25) * scale,
      z: zCurl * 0.4,
    };
    pts[cfg.baseIdx + 2] = {
      x: mcpX + cfg.fan * 0.32 * scale,
      y: mcpY - (0.48 * reach - curlDrop * 0.65) * scale,
      z: zCurl * 0.8,
    };
    pts[cfg.baseIdx + 3] = {
      x: mcpX + cfg.fan * 0.46 * scale,
      y: mcpY - (0.68 * reach - curlDrop * 1.15) * scale,
      z: zCurl,
    };
  }

  return pts;
}

export function simulateGlove(letter: string, timeSec: number): SimulatedGlove {
  const { extensions, orientation } = getDemoPose(letter);
  return {
    flex: extensions.map((ext) => Math.min(1, Math.max(0, 1 - ext + Math.sin(timeSec * 3.1) * 0.02))),
    orientation: {
      pitch: Math.round(orientation.pitch + Math.sin(timeSec * 1.6) * 2),
      roll: Math.round(orientation.roll + Math.cos(timeSec * 1.3) * 2),
      yaw: Math.round(orientation.yaw + Math.sin(timeSec * 0.9) * 3),
    },
  };
}

const DEMO_WORD = "HELLO";
export const DEMO_WORD_LENGTH = DEMO_WORD.length;
const DEMO_LETTER_MS = 1200;

/** Which scripted letter plays at a given time. `index` increases with every letter. */
export function demoLetterAt(elapsedMs: number): { letter: string; index: number } {
  const index = Math.floor(elapsedMs / DEMO_LETTER_MS);
  return { letter: DEMO_WORD[index % DEMO_WORD.length], index };
}

/** A synthetic frame for demo mode, tagged so it can never pass as real tracking. */
export function demoPacket(elapsedMs: number): TrackerPacket {
  const { letter } = demoLetterAt(elapsedMs);
  const hand: HandObservation = {
    landmarks: generateSyntheticHandLandmarks(letter, elapsedMs / 1000),
    handedness: "Right",
    score: 1,
  };
  const frame: TrackedFrame = { width: 640, height: 480, timestampMs: elapsedMs, hands: [hand] };
  return { source: "demo-synthetic", frame, normalized: normalizeFrame(frame), demoLetter: letter };
}
