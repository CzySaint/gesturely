import type { GloveTelemetry, LandmarkPoint } from "./normalizeLandmarks";
import { extractFingerExtensions } from "./normalizeLandmarks";

export interface SignPredictionCandidate {
  label: string;
  confidence: number;
}

export interface DemoSignSample {
  letter: string;
  wordHint: string;
  /** Target finger extensions: [thumb, index, middle, ring, pinky] in 0..1 */
  extensions: [number, number, number, number, number];
  /** Slight horizontal spread factor */
  spread: number;
  orientation: { pitch: number; roll: number; yaw: number };
}

export const ALPHABET_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

const DEMO_POSE_MAP: Record<string, DemoSignSample> = {
  A: { letter: "A", wordHint: "ABLE", extensions: [0.85, 0.1, 0.1, 0.1, 0.1], spread: 0.15, orientation: { pitch: 8, roll: -4, yaw: 2 } },
  B: { letter: "B", wordHint: "BOOK", extensions: [0.2, 0.95, 0.95, 0.95, 0.95], spread: 0.1, orientation: { pitch: 6, roll: 0, yaw: 0 } },
  C: { letter: "C", wordHint: "CARE", extensions: [0.55, 0.52, 0.52, 0.5, 0.48], spread: 0.2, orientation: { pitch: 12, roll: -18, yaw: 14 } },
  D: { letter: "D", wordHint: "DEAF", extensions: [0.35, 0.95, 0.25, 0.22, 0.2], spread: 0.18, orientation: { pitch: 10, roll: -5, yaw: 3 } },
  E: { letter: "E", wordHint: "EYES", extensions: [0.15, 0.22, 0.22, 0.22, 0.22], spread: 0.12, orientation: { pitch: 5, roll: -2, yaw: 0 } },
  F: { letter: "F", wordHint: "FRIEND", extensions: [0.35, 0.35, 0.92, 0.92, 0.92], spread: 0.32, orientation: { pitch: 14, roll: 6, yaw: -4 } },
  G: { letter: "G", wordHint: "GOOD", extensions: [0.75, 0.9, 0.15, 0.12, 0.12], spread: 0.28, orientation: { pitch: -10, roll: 24, yaw: 18 } },
  H: { letter: "H", wordHint: "HELLO", extensions: [0.5, 0.92, 0.9, 0.14, 0.12], spread: 0.12, orientation: { pitch: -8, roll: 22, yaw: 15 } },
  I: { letter: "I", wordHint: "IDEA", extensions: [0.22, 0.12, 0.12, 0.14, 0.95], spread: 0.18, orientation: { pitch: 10, roll: -6, yaw: 4 } },
  J: { letter: "J", wordHint: "JOY", extensions: [0.25, 0.14, 0.14, 0.16, 0.94], spread: 0.2, orientation: { pitch: -16, roll: -22, yaw: -12 } },
  K: { letter: "K", wordHint: "KSL", extensions: [0.65, 0.92, 0.85, 0.15, 0.12], spread: 0.34, orientation: { pitch: 14, roll: 4, yaw: 6 } },
  L: { letter: "L", wordHint: "LEARN", extensions: [0.95, 0.95, 0.12, 0.12, 0.12], spread: 0.4, orientation: { pitch: 8, roll: -4, yaw: 2 } },
  M: { letter: "M", wordHint: "MOTHER", extensions: [0.25, 0.32, 0.32, 0.32, 0.12], spread: 0.12, orientation: { pitch: -6, roll: 8, yaw: 0 } },
  N: { letter: "N", wordHint: "NAME", extensions: [0.25, 0.34, 0.34, 0.14, 0.12], spread: 0.12, orientation: { pitch: -4, roll: 6, yaw: 0 } },
  O: { letter: "O", wordHint: "OPEN", extensions: [0.42, 0.44, 0.42, 0.4, 0.38], spread: 0.1, orientation: { pitch: 10, roll: -12, yaw: 10 } },
  P: { letter: "P", wordHint: "PEACE", extensions: [0.62, 0.88, 0.8, 0.14, 0.12], spread: 0.3, orientation: { pitch: -32, roll: 12, yaw: 8 } },
  Q: { letter: "Q", wordHint: "QUIET", extensions: [0.78, 0.86, 0.14, 0.12, 0.12], spread: 0.24, orientation: { pitch: -36, roll: 10, yaw: 6 } },
  R: { letter: "R", wordHint: "READ", extensions: [0.3, 0.92, 0.88, 0.14, 0.12], spread: 0.04, orientation: { pitch: 10, roll: 0, yaw: 2 } },
  S: { letter: "S", wordHint: "SIGN", extensions: [0.3, 0.1, 0.1, 0.1, 0.1], spread: 0.1, orientation: { pitch: 6, roll: 0, yaw: 0 } },
  T: { letter: "T", wordHint: "THANK", extensions: [0.55, 0.3, 0.12, 0.12, 0.12], spread: 0.12, orientation: { pitch: 8, roll: -4, yaw: 0 } },
  U: { letter: "U", wordHint: "UNITY", extensions: [0.28, 0.94, 0.94, 0.14, 0.12], spread: 0.06, orientation: { pitch: 10, roll: 0, yaw: 0 } },
  V: { letter: "V", wordHint: "VOICE", extensions: [0.3, 0.95, 0.95, 0.14, 0.12], spread: 0.36, orientation: { pitch: 12, roll: 2, yaw: 4 } },
  W: { letter: "W", wordHint: "WATER", extensions: [0.28, 0.94, 0.95, 0.92, 0.14], spread: 0.34, orientation: { pitch: 10, roll: 2, yaw: 2 } },
  X: { letter: "X", wordHint: "XRAY", extensions: [0.3, 0.55, 0.12, 0.12, 0.12], spread: 0.14, orientation: { pitch: 8, roll: -10, yaw: 8 } },
  Y: { letter: "Y", wordHint: "YES", extensions: [0.95, 0.14, 0.12, 0.14, 0.95], spread: 0.42, orientation: { pitch: 10, roll: -8, yaw: 4 } },
  Z: { letter: "Z", wordHint: "ZERO", extensions: [0.3, 0.94, 0.14, 0.12, 0.12], spread: 0.18, orientation: { pitch: 6, roll: 12, yaw: -10 } },
};

export const DEMO_SEQUENCE_LETTERS = ["H", "E", "L", "L", "O", "K", "S", "L"];

export function getDemoPose(letter: string): DemoSignSample {
  return DEMO_POSE_MAP[letter.toUpperCase()] ?? DEMO_POSE_MAP.H;
}

/**
 * Synthesizes realistic 21-point hand landmarks in normalized [0..1] viewport
 * coordinates for Demo/Simulation mode and dataset replay.
 */
export function generateSyntheticHandLandmarks(
  letter: string,
  timeSec: number,
  centerOffset: { x: number; y: number } = { x: 0.5, y: 0.58 }
): LandmarkPoint[] {
  const pose = getDemoPose(letter);
  const [extThumb, extIndex, extMiddle, extRing, extPinky] = pose.extensions;

  // Gentle organic breathing motion so the skeleton feels alive
  const bobX = Math.sin(timeSec * 1.4) * 0.018;
  const bobY = Math.cos(timeSec * 1.9) * 0.015;
  const wx = centerOffset.x + bobX;
  const wy = centerOffset.y + bobY + 0.16;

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

export function generateSyntheticGlove(letter: string, timeSec: number): GloveTelemetry {
  const pose = getDemoPose(letter);
  const jitter = Math.sin(timeSec * 3.1) * 0.02;
  const flex = pose.extensions.map((ext) =>
    Number(Math.min(1, Math.max(0, 1 - ext + jitter)).toFixed(2))
  ) as [number, number, number, number, number];

  return {
    flex,
    orientation: {
      pitch: Math.round(pose.orientation.pitch + Math.sin(timeSec * 1.6) * 2),
      roll: Math.round(pose.orientation.roll + Math.cos(timeSec * 1.3) * 2),
      yaw: Math.round(pose.orientation.yaw + Math.sin(timeSec * 0.9) * 3),
    },
    connected: true,
    batteryPct: 91,
  };
}

/**
 * Lightweight local heuristic classifier from the 63-float normalized vector
 * so live webcam mode immediately produces responsive Top-3 predictions before
 * the backend ML classifier is connected.
 */
export function classifyNormalizedVectorLocally(vector63: number[]): SignPredictionCandidate[] {
  const ext = extractFingerExtensions(vector63);

  const scored: SignPredictionCandidate[] = Object.values(DEMO_POSE_MAP).map((pose) => {
    let diffSq = 0;
    for (let i = 0; i < 5; i++) {
      const d = ext[i] - pose.extensions[i];
      diffSq += d * d;
    }
    // Check horizontal index-middle spread to distinguish U/R vs V
    const indexTipX = vector63[8 * 3] ?? 0;
    const middleTipX = vector63[12 * 3] ?? 0;
    const tipSpread = Math.abs(indexTipX - middleTipX);
    if (pose.letter === "V" && tipSpread < 0.28) diffSq += 0.14;
    if (pose.letter === "U" && tipSpread > 0.35) diffSq += 0.14;

    const score = Math.exp(-diffSq * 2.4);
    return { label: pose.letter, confidence: score };
  });

  scored.sort((a, b) => b.confidence - a.confidence);
  const top3 = scored.slice(0, 3);
  const sum = top3.reduce((acc, item) => acc + item.confidence, 0) || 1;

  return top3.map((item, idx) => ({
    label: item.label,
    confidence: Number(
      Math.min(0.97, Math.max(0.03, (item.confidence / sum) * (idx === 0 ? 0.94 : 0.86))).toFixed(3)
    ),
  }));
}
