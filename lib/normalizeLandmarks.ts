import config from "../config/landmark-config.json";

export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export type Handedness = "Left" | "Right";
export type Language = "asl" | "ksl";
/** Where a frame came from. Only "mediapipe-live" may ever be used for training. */
export type FrameSource = "mediapipe-live" | "demo-synthetic" | "test-fixture";
export type StageBSubset = keyof typeof config.stageB.subsets;

/** One detected hand, exactly as the tracker reported it (unmirrored image coordinates). */
export interface HandObservation {
  landmarks: LandmarkPoint[];
  /** The signer's own hand, not the viewer's side of the image. */
  handedness: Handedness;
  score: number;
}

/** Raw tracker output for one camera frame. Pose and face exist only in word mode. */
export interface TrackedFrame {
  width: number;
  height: number;
  timestampMs: number;
  hands: HandObservation[];
  pose?: LandmarkPoint[] | null;
  face?: LandmarkPoint[] | null;
}

export interface NormalizedFrame {
  handCount: number;
  width: number;
  height: number;
  timestampMs: number;
  useZ: boolean;
  /** [left hand 63, right hand 63]. Slots follow handedness, never detection order. */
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
  /** True only when mirrorToRightHand was on and primary63 is a flipped left hand */
  primaryMirrored: boolean;
  /** Wrist-to-middle-knuckle lengths in units of frame height, active hand first */
  palmLengths: number[];
  /** Word-mode features, flattened [keypoints * 3], or null without pose tracking */
  holistic: number[] | null;
  /** No glove hardware exists yet, so these never carry data. */
  hasGlove: false;
  glove: null;
}

export const HAND_LANDMARK_COUNT = config.hand.landmarkCount;
export const CHANNELS = config.hand.channels;
export const FLOATS_PER_HAND = HAND_LANDMARK_COUNT * CHANNELS; // 63
export const LANGUAGE = config.language as Language;
/** Regional variant within a language (e.g. a KSL dialect), or null when unspecified */
export const DIALECT = config.dialect as string | null;
export const PACK_ID = config.packId;

const SLOT_ORDER = config.slots.order as [Handedness, Handedness];

type Raw = [number, number, number];
const toRaw = (pt: LandmarkPoint | undefined): Raw => [
  pt?.x ?? NaN,
  pt?.y ?? NaN,
  Number.isFinite(pt?.z) ? pt!.z : 0,
];
/** A group with any broken point counts as missing, so NaN can never reach a model. */
const usable = (points: Raw[]) => points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
const scoreOf = ({ score }: HandObservation) => (Number.isFinite(score) ? score : 0);
const zeros = (count: number) => new Array<number>(count).fill(0);

/**
 * Centers points on `origin` and divides by `scale`, in units that do not depend on
 * the frame's shape.
 *
 * MediaPipe divides x by frame width and y by frame height, with z on x's scale.
 * Multiplying x and z by width / height restores equal units, so the same pose gives
 * the same numbers in portrait and landscape. With useZ off, z is always 0.
 */
function centerAndScale(points: Raw[], origin: Raw, scale: number, aspect: number, useZ: boolean) {
  return points.flatMap(([x, y, z]) => [
    ((x - origin[0]) * aspect) / scale,
    (y - origin[1]) / scale,
    useZ ? ((z - origin[2]) * aspect) / scale : 0,
  ]);
}

function distance(a: Raw, b: Raw, aspect: number, useZ: boolean): number {
  return Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1], useZ ? (a[2] - b[2]) * aspect : 0);
}

function aspectOf(width: number, height: number): number {
  if (!(width > 0 && height > 0)) {
    throw new Error(`Normalizing needs real frame dimensions, got ${width}x${height}`);
  }
  return width / height;
}

/** Wrist-origin, palm-scaled hand. Must match normalize_hand() in ml/normalize.py. */
export function normalizeSingleHand(
  landmarks: LandmarkPoint[],
  width: number,
  height: number,
  useZ: boolean = config.useZ
): { vector63: number[]; palmLength: number } {
  const aspect = aspectOf(width, height);
  const points = landmarks.slice(0, HAND_LANDMARK_COUNT).map(toRaw);
  const wrist = points[config.hand.wristIndex];
  const palmLength = distance(points[config.hand.palmIndex], wrist, aspect, useZ);
  const scale = Math.max(palmLength, config.hand.minScale);
  return { vector63: centerAndScale(points, wrist, scale, aspect, useZ), palmLength };
}

/**
 * Flips a hand vector left-to-right.
 *
 * WARNING: only for the single-hand alphabet or signs that are truly symmetric.
 * Mirroring other signs can change their direction or location, and so their meaning.
 */
export function mirrorHand63(vector63: number[]): number[] {
  return vector63.map((value, i) => (i % CHANNELS === 0 ? -value : value));
}

/**
 * Puts hands into fixed [Left, Right] slots. If the tracker gives both hands the same
 * label, the wrist further left in the unmirrored image is taken as the right hand (a
 * signer facing the camera). Scores jitter, so ranking by them would make the hands
 * trade slots between frames. slotConflict records that this guess was needed.
 */
function assignSlots(hands: HandObservation[]) {
  const ranked = hands
    .filter(({ landmarks }) => {
      const points = Array.from(landmarks.slice(0, HAND_LANDMARK_COUNT), toRaw);
      return points.length === HAND_LANDMARK_COUNT && usable(points);
    })
    .sort((a, b) => scoreOf(b) - scoreOf(a))
    .slice(0, 2);
  const conflict = ranked.length === 2 && ranked[0].handedness === ranked[1].handedness;
  const slots: [HandObservation | null, HandObservation | null] = [null, null];
  if (conflict) {
    const wristX = (hand: HandObservation) => hand.landmarks[config.hand.wristIndex].x;
    const [imageLeft, imageRight] = ranked.sort((a, b) => wristX(a) - wristX(b));
    slots[SLOT_ORDER.indexOf("Right")] = imageLeft;
    slots[SLOT_ORDER.indexOf("Left")] = imageRight;
  } else {
    for (const hand of ranked) slots[SLOT_ORDER.indexOf(hand.handedness)] = hand;
  }
  return { slots, conflict };
}

const FACE_AND_POSE = Object.fromEntries(
  Object.entries(config.stageB.subsets).map(([name, subset]) => {
    const { face, pose } = config.stageB.sourceLayouts.browser553;
    const indices = (segmentName: string, offset: number) => {
      const segment = subset.segments.find((s) => s.name === segmentName)!;
      return subset.browser553_to_subset
        .slice(segment.start, segment.start + segment.count)
        .map((index) => index - offset);
    };
    return [name, { pose: indices("pose", pose), face: indices("face", face) }];
  })
) as Record<StageBSubset, { pose: number[]; face: number[] }>;

/**
 * Word-mode features: each hand in its own wrist frame (handshape), then pose and face
 * centered between the shoulders and scaled by shoulder width (location and movement).
 * Must match normalize_subset() in ml/normalize.py. Missing groups are zeros.
 */
function normalizeHolistic(
  vector126: number[],
  pose: LandmarkPoint[],
  face: LandmarkPoint[] | null | undefined,
  aspect: number,
  useZ: boolean,
  subset: StageBSubset
): number[] {
  const picks = FACE_AND_POSE[subset];
  const left = toRaw(pose[config.body.leftShoulder]);
  const right = toRaw(pose[config.body.rightShoulder]);
  const origin = left.map((value, i) => (value + right[i]) / 2) as Raw;
  const scale = Math.max(distance(left, right, aspect, useZ), config.body.minScale);
  const body = (points: Raw[]) =>
    usable([left, right, ...points]) ? centerAndScale(points, origin, scale, aspect, useZ) : zeros(points.length * 3);
  return [
    ...vector126,
    ...body(picks.pose.map((i) => toRaw(pose[i]))),
    ...(face?.length ? body(picks.face.map((i) => toRaw(face[i]))) : zeros(picks.face.length * 3)),
  ];
}

export interface NormalizeOptions {
  primaryHand?: Handedness;
  /** Off by default. See the warning on mirrorHand63(). Only ever changes primary63. */
  mirrorToRightHand?: boolean;
  useZ?: boolean;
  subset?: StageBSubset;
}

/** Normalizes one tracked frame. Must match normalize_frame() in ml/normalize.py. */
export function normalizeFrame(
  frame: TrackedFrame,
  options: NormalizeOptions = {}
): NormalizedFrame {
  const { width, height, timestampMs } = frame;
  const useZ = options.useZ ?? config.useZ;
  const { slots, conflict } = assignSlots(frame.hands);
  const hands = slots.map((hand) =>
    hand ? normalizeSingleHand(hand.landmarks, width, height, useZ) : null
  );

  const preferred = SLOT_ORDER.indexOf(
    options.primaryHand ?? (config.slots.primaryHand as Handedness)
  );
  const active = slots[preferred] ? preferred : 1 - preferred;
  const active63 = hands[active]?.vector63 ?? zeros(FLOATS_PER_HAND);
  const primaryHandedness = slots[active]?.handedness ?? null;
  const primaryMirrored =
    (options.mirrorToRightHand ?? config.slots.mirrorToRightHand) && primaryHandedness === "Left";
  const vector126 = hands.flatMap((hand) => hand?.vector63 ?? zeros(FLOATS_PER_HAND));

  return {
    handCount: slots.filter(Boolean).length,
    width,
    height,
    timestampMs,
    useZ,
    vector126,
    slotPresent: [slots[0] !== null, slots[1] !== null],
    slotHandedness: [slots[0]?.handedness ?? null, slots[1]?.handedness ?? null],
    slotConflict: conflict,
    primary63: primaryMirrored ? mirrorHand63(active63) : active63,
    primaryHandedness,
    primaryMirrored,
    palmLengths: [hands[active], hands[1 - active]].flatMap((hand) =>
      hand ? [hand.palmLength] : []
    ),
    holistic: frame.pose?.length
      ? normalizeHolistic(
          vector126,
          frame.pose,
          frame.face,
          aspectOf(width, height),
          useZ,
          options.subset ?? (config.stageB.activeSubset as StageBSubset)
        )
      : null,
    hasGlove: false,
    glove: null,
  };
}

/**
 * Letter-model input. Letters use one hand, so this is the one place where a left hand
 * is mirrored by default (config.stageA.mirrorToRightHand).
 */
export function stageAVector(frame: NormalizedFrame): number[] {
  const flip =
    config.stageA.mirrorToRightHand &&
    frame.primaryHandedness === "Left" &&
    !frame.primaryMirrored;
  return flip ? mirrorHand63(frame.primary63) : frame.primary63;
}

/** Picks `length` evenly spaced frame indices. Must match resample_indices() in Python. */
export function resampleIndices(frameCount: number, length: number): number[] {
  if (frameCount < 1 || length < 1) return [];
  const step = length === 1 ? 0 : (frameCount - 1) / (length - 1);
  return Array.from({ length }, (_, i) => Math.floor(i * step + 0.5));
}
