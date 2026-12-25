export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface GloveTelemetry {
  /** Normalized 0..1 finger bend values: [thumb, index, middle, ring, pinky] */
  flex: [number, number, number, number, number];
  /** Wrist orientation in degrees */
  orientation: {
    pitch: number;
    roll: number;
    yaw: number;
  };
  connected: boolean;
  batteryPct?: number;
}

export interface NormalizedHandResult {
  /** 63 wrist-centered, palm-scale-normalized floats (21 * [x, y, z]) */
  vector63: number[];
  /** Euclidean distance from landmark[0] (wrist) to landmark[9] (middle MCP) */
  palmLength: number;
}

export interface NormalizedFramePayload {
  handCount: number;
  primary63: number[];
  secondary63: number[];
  /** 12 reserved slots for BLE motion-glove telemetry */
  glove12: number[];
  /** Full 138-float frame vector: 63 (hand 1) + 63 (hand 2) + 12 (glove) */
  vector138: number[];
  palmLengths: number[];
  timestampMs: number;
}

export const HAND_LANDMARK_COUNT = 21;
export const FLOATS_PER_HAND = 63;
export const TWO_HAND_FLOATS = 126;
export const GLOVE_RESERVED_SLOTS = 12;
export const TOTAL_FRAME_FLOATS = TWO_HAND_FLOATS + GLOVE_RESERVED_SLOTS; // 138

const ZERO_HAND_63: number[] = new Array(FLOATS_PER_HAND).fill(0);

export const DEFAULT_GLOVE_TELEMETRY: GloveTelemetry = {
  flex: [0.18, 0.12, 0.15, 0.22, 0.25],
  orientation: { pitch: 12, roll: -6, yaw: 4 },
  connected: false,
  batteryPct: 92,
};

/**
 * Translates all 21 landmarks to wrist origin (landmark[0]) and divides
 * by Euclidean palm length (landmark[0] -> landmark[9]) to achieve scale
 * and position invariance.
 */
export function normalizeSingleHand(landmarks: LandmarkPoint[]): NormalizedHandResult {
  if (!landmarks || landmarks.length < HAND_LANDMARK_COUNT) {
    return {
      vector63: ZERO_HAND_63.slice(),
      palmLength: 0,
    };
  }

  const wrist = landmarks[0];
  const middleMcp = landmarks[9];

  const dxPalm = middleMcp.x - wrist.x;
  const dyPalm = middleMcp.y - wrist.y;
  const dzPalm = (middleMcp.z ?? 0) - (wrist.z ?? 0);
  const rawPalmLength = Math.hypot(dxPalm, dyPalm, dzPalm);
  const palmLength = Math.max(rawPalmLength, 1e-6);

  const vector63 = new Array<number>(FLOATS_PER_HAND);
  for (let i = 0; i < HAND_LANDMARK_COUNT; i++) {
    const pt = landmarks[i];
    const base = i * 3;
    vector63[base] = Number(((pt.x - wrist.x) / palmLength).toFixed(5));
    vector63[base + 1] = Number(((pt.y - wrist.y) / palmLength).toFixed(5));
    vector63[base + 2] = Number((((pt.z ?? 0) - (wrist.z ?? 0)) / palmLength).toFixed(5));
  }

  return {
    vector63,
    palmLength: rawPalmLength,
  };
}

/**
 * Packs BLE motion-glove telemetry into the 12 reserved vector slots
 * (slots 126..137 of the 138-float frame packet).
 */
export function packGloveTelemetry(glove?: GloveTelemetry): number[] {
  if (!glove) {
    return new Array<number>(GLOVE_RESERVED_SLOTS).fill(0);
  }
  const [f0, f1, f2, f3, f4] = glove.flex;
  return [
    Number(f0.toFixed(4)),
    Number(f1.toFixed(4)),
    Number(f2.toFixed(4)),
    Number(f3.toFixed(4)),
    Number(f4.toFixed(4)),
    Number((glove.orientation.pitch / 180).toFixed(4)),
    Number((glove.orientation.roll / 180).toFixed(4)),
    Number((glove.orientation.yaw / 180).toFixed(4)),
    glove.connected ? 1 : 0,
    Number(((glove.batteryPct ?? 100) / 100).toFixed(2)),
    0,
    0,
  ];
}

/**
 * Normalizes up to 2 detected hands + 12 BLE glove slots into a fixed
 * 138-float feature vector ready for WebSocket streaming or dataset capture.
 */
export function normalizeHandsFrame(
  hands: LandmarkPoint[][],
  glove?: GloveTelemetry,
  timestampMs = Date.now()
): NormalizedFramePayload {
  const first = hands[0] ? normalizeSingleHand(hands[0]) : null;
  const second = hands[1] ? normalizeSingleHand(hands[1]) : null;

  const primary63 = first ? first.vector63 : ZERO_HAND_63.slice();
  const secondary63 = second ? second.vector63 : ZERO_HAND_63.slice();
  const glove12 = packGloveTelemetry(glove);

  const vector138 = [...primary63, ...secondary63, ...glove12];
  const palmLengths = [first?.palmLength ?? 0, second?.palmLength ?? 0].filter((v) => v > 0);

  return {
    handCount: Math.min(hands.length, 2),
    primary63,
    secondary63,
    glove12,
    vector138,
    palmLengths,
    timestampMs,
  };
}

/**
 * Computes approximate finger extension ratios (0 = curled, 1 = extended)
 * from a 63-float normalized hand vector. Useful for both local fallback
 * sign classification and motion-glove telemetry simulation.
 */
export function extractFingerExtensions(vector63: number[]): [number, number, number, number, number] {
  if (vector63.length < FLOATS_PER_HAND) {
    return [0.5, 0.5, 0.5, 0.5, 0.5];
  }

  const distFromWrist = (idx: number) => {
    const b = idx * 3;
    return Math.hypot(vector63[b], vector63[b + 1], vector63[b + 2]);
  };

  const thumbRatio = Math.min(1, Math.max(0, (distFromWrist(4) - 0.55) / 0.65));
  const indexRatio = Math.min(1, Math.max(0, (distFromWrist(8) - 0.75) / 1.05));
  const middleRatio = Math.min(1, Math.max(0, (distFromWrist(12) - 0.75) / 1.15));
  const ringRatio = Math.min(1, Math.max(0, (distFromWrist(16) - 0.7) / 1.05));
  const pinkyRatio = Math.min(1, Math.max(0, (distFromWrist(20) - 0.65) / 0.95));

  return [thumbRatio, indexRatio, middleRatio, ringRatio, pinkyRatio];
}
