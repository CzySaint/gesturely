import config from "../config/landmark-config.json";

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

export type Handedness = "Right" | "Left";
export type Language = "asl" | "ksl";
/** Where a frame's landmarks came from. Demo frames must never enter training data. */
export type FrameSource = "mediapipe-live" | "demo-synthetic";

/** One detected hand, exactly as the tracker reported it (unmirrored image coordinates). */
export interface HandObservation {
  landmarks: LandmarkPoint[];
  /** The signer's own hand, not the viewer's side of the image. */
  handedness: Handedness;
  score: number;
}

export interface NormalizedHandResult {
  /** 63 wrist-centered, palm-scaled, aspect-corrected floats (21 * [x, y, z]) */
  vector63: number[];
  /** Wrist -> middle MCP distance, in units of frame height */
  palmLength: number;
}

export interface NormalizedFramePayload {
  handCount: number;
  width: number;
  height: number;
  /** [Right hand 63, Left hand 63]. Slots follow handedness, never detection order. */
  vector126: number[];
  /** Whether each slot holds a hand. An empty slot is zeros in vector126. */
  slotPresent: [boolean, boolean];
  /** Handedness the tracker reported for each slot */
  slotHandedness: [Handedness | null, Handedness | null];
  /** True when both hands got the same label, so slots were assigned by image position */
  slotConflict: boolean;
  /** The active hand: the preferred hand if visible, else the other one */
  primary63: number[];
  primaryHandedness: Handedness | null;
  /** True only when mirrorLeftToRight was on and primary63 is a flipped left hand */
  primaryMirrored: boolean;
  /** Real glove telemetry, or null when no glove hardware is connected */
  glove12: number[] | null;
  hasGlove: boolean;
  /** Palm lengths of the hands present, active hand first */
  palmLengths: number[];
  timestampMs: number;
}

export const HAND_LANDMARK_COUNT = config.hand.landmarkCount;
export const FLOATS_PER_HAND = HAND_LANDMARK_COUNT * config.hand.coordsPerLandmark; // 63
export const TWO_HAND_FLOATS = FLOATS_PER_HAND * 2; // 126
export const GLOVE_RESERVED_SLOTS = config.gloveSlots;
export const LANGUAGE = config.language as Language;
/** Regional variant within a language (e.g. a KSL dialect), or null when unspecified */
export const DIALECT = config.dialect as string | null;
export const PACK_ID = config.packId;

const SLOT_ORDER = config.slots.order as [Handedness, Handedness];
const DEFAULT_PRIMARY_HAND = config.slots.primaryHand as Handedness;

const zeroHand = () => new Array<number>(FLOATS_PER_HAND).fill(0);

/**
 * Wrist-origin, palm-scaled hand vector. Must stay identical to
 * normalize_hand() in ml/normalize.py (checked by ml/parity_test.py).
 *
 * MediaPipe divides x by frame width and y by frame height, with z on x's scale.
 * Multiplying x and z by width / height restores equal units, so the same hand
 * gives the same vector in portrait and landscape.
 */
export function normalizeSingleHand(
  landmarks: LandmarkPoint[],
  width: number,
  height: number
): NormalizedHandResult {
  if (landmarks.length < HAND_LANDMARK_COUNT) {
    return { vector63: zeroHand(), palmLength: 0 };
  }
  if (!(width > 0 && height > 0)) {
    throw new Error(`normalizeSingleHand needs real frame dimensions, got ${width}x${height}`);
  }

  const aspect = width / height;
  const wrist = landmarks[config.hand.wristIndex];
  const palm = landmarks[config.hand.palmIndex];
  const palmLength = Math.hypot(
    (palm.x - wrist.x) * aspect,
    palm.y - wrist.y,
    (palm.z - wrist.z) * aspect
  );
  const scale = Math.max(palmLength, config.hand.minPalmLength);

  const vector63: number[] = [];
  for (let i = 0; i < HAND_LANDMARK_COUNT; i++) {
    const pt = landmarks[i];
    vector63.push(
      ((pt.x - wrist.x) * aspect) / scale,
      (pt.y - wrist.y) / scale,
      ((pt.z - wrist.z) * aspect) / scale
    );
  }
  return { vector63, palmLength };
}

/**
 * Flips a hand vector left-to-right.
 *
 * WARNING: only for the single-hand alphabet or signs that are truly symmetric.
 * Mirroring other signs can change their direction or location, and so their meaning.
 */
export function mirrorHand63(vector63: number[]): number[] {
  return vector63.map((value, i) => (i % 3 === 0 ? -value : value));
}

/** Packs real glove telemetry into 12 floats. Returns null when no glove is connected. */
export function packGloveTelemetry(glove?: GloveTelemetry | null): number[] | null {
  if (!glove?.connected) return null;
  const packed = [
    ...glove.flex,
    glove.orientation.pitch / 180,
    glove.orientation.roll / 180,
    glove.orientation.yaw / 180,
    1,
    (glove.batteryPct ?? 100) / 100,
  ];
  while (packed.length < GLOVE_RESERVED_SLOTS) packed.push(0);
  return packed;
}

/**
 * Puts hands into fixed [Right, Left] slots. If the tracker gives both hands the
 * same label, the wrist further left in the unmirrored image is taken as the right
 * hand (a signer facing the camera). Scores jitter, so ranking by them would make the
 * hands trade slots between frames. slotConflict records that this guess was needed.
 */
function assignSlots(hands: HandObservation[]): {
  slots: [HandObservation | null, HandObservation | null];
  conflict: boolean;
} {
  const ranked = hands
    .filter((hand) => hand.landmarks.length >= HAND_LANDMARK_COUNT)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  const wristX = (hand: HandObservation) => hand.landmarks[config.hand.wristIndex].x;
  const conflict = ranked.length === 2 && ranked[0].handedness === ranked[1].handedness;
  const slots: [HandObservation | null, HandObservation | null] = [null, null];
  if (conflict) {
    const [first, second] = ranked.sort((a, b) => wristX(a) - wristX(b));
    slots[SLOT_ORDER.indexOf("Right")] = first;
    slots[SLOT_ORDER.indexOf("Left")] = second;
  } else {
    for (const hand of ranked) slots[SLOT_ORDER.indexOf(hand.handedness)] = hand;
  }
  return { slots, conflict };
}

/**
 * Normalizes one tracked frame. Must match normalize_frame() in ml/normalize.py.
 *
 * mirrorLeftToRight (off by default) presents an active left hand as a right hand in
 * primary63, so left-handed signers can share a single-hand alphabet model. See the
 * warning on mirrorHand63(). It never touches vector126.
 */
export function normalizeHandsFrame(
  hands: HandObservation[],
  frame: { width: number; height: number; timestampMs?: number },
  options: {
    glove?: GloveTelemetry | null;
    primaryHand?: Handedness;
    mirrorLeftToRight?: boolean;
  } = {}
): NormalizedFramePayload {
  const { width, height, timestampMs = Date.now() } = frame;
  const { slots, conflict } = assignSlots(hands);
  const normalized = slots.map((hand) =>
    hand ? normalizeSingleHand(hand.landmarks, width, height) : null
  );

  const preferred = SLOT_ORDER.indexOf(options.primaryHand ?? DEFAULT_PRIMARY_HAND);
  const active = slots[preferred] ? preferred : 1 - preferred;
  const active63 = normalized[active]?.vector63 ?? zeroHand();
  const primaryHandedness = slots[active]?.handedness ?? null;
  const primaryMirrored =
    (options.mirrorLeftToRight ?? config.slots.mirrorLeftToRight) && primaryHandedness === "Left";
  const glove12 = packGloveTelemetry(options.glove);

  return {
    handCount: slots.filter(Boolean).length,
    width,
    height,
    vector126: normalized.flatMap((hand) => hand?.vector63 ?? zeroHand()),
    slotPresent: [slots[0] !== null, slots[1] !== null],
    slotHandedness: [slots[0]?.handedness ?? null, slots[1]?.handedness ?? null],
    slotConflict: conflict,
    primary63: primaryMirrored ? mirrorHand63(active63) : active63,
    primaryHandedness,
    primaryMirrored,
    glove12,
    hasGlove: glove12 !== null,
    palmLengths: [normalized[active], normalized[1 - active]].flatMap((hand) =>
      hand ? [hand.palmLength] : []
    ),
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
