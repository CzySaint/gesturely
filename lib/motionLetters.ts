import config from "../config/landmark-config.json";
import type { LandmarkPoint, TrackedFrame } from "./normalizeLandmarks";

/**
 * J and Z are drawn in the air, so the letter model, which sees one still frame, cannot read them.
 * These are hand-written rules about the path of one fingertip. They were never tested on real
 * signers, so the page must always label them as a preview. They give no confidence, because there
 * is none to give.
 */
export type MotionLetter = "J" | "Z";
/** The still letter each one starts from, which may have been typed already. */
export const STARTS_AS: Record<MotionLetter, string> = { J: "I", Z: "D" };

type Point = [x: number, y: number];

/** Tip and middle joint of each finger after the thumb */
const FINGERS = { index: [8, 6], middle: [12, 10], ring: [16, 14], pinky: [20, 18] } as const;
type Finger = keyof typeof FINGERS;
const TIP: Record<MotionLetter, number> = { J: FINGERS.pinky[0], Z: FINGERS.index[0] };
const POINTING: Record<MotionLetter, Finger> = { J: "pinky", Z: "index" };

const START_SPEED = 1.5; // palms per second
const STOP_SPEED = 0.8;
const STOP_MS = 120;
const MAX_MS = 2500;
const MAX_GAP_MS = 250;
const MIN_FRAMES = 6;
/** Share of the stroke in which the handshape must be right. A turning hand hides fingers for a while. */
const SHAPE_SHARE = 0.6;

interface Sample {
  points: Point[];
  timestampMs: number;
  shape: MotionLetter | null;
}

/** Which letter a hand could be drawing: only the little finger up is J, only the index finger is Z. */
export function pointingShape(points: Point[]): MotionLetter | null {
  const wrist = points[config.hand.wristIndex];
  const reach = (i: number) => Math.hypot(points[i][0] - wrist[0], points[i][1] - wrist[1]);
  const out = (finger: Finger) => reach(FINGERS[finger][0]) > reach(FINGERS[finger][1]) * 1.15;
  const up = (Object.keys(FINGERS) as Finger[]).filter(out);
  if (up.length !== 1) return null;
  return up[0] === POINTING.J ? "J" : up[0] === POINTING.Z ? "Z" : null;
}

/** Sideways strokes, as signed lengths. Reversals shorter than `least` are jitter. */
export function sidewaysStrokes(path: Point[], least: number): { dx: number; dy: number }[] {
  const strokes: { dx: number; dy: number }[] = [];
  let [start, far] = [path[0], path[0]];
  let direction = 0;
  for (const point of path) {
    const moved = point[0] - far[0];
    if (direction === 0) {
      if (Math.abs(point[0] - start[0]) >= least) {
        direction = Math.sign(point[0] - start[0]);
        far = point;
      }
    } else if (Math.sign(moved) === direction || moved === 0) far = point;
    else if (Math.abs(moved) >= least) {
      strokes.push({ dx: far[0] - start[0], dy: far[1] - start[1] });
      [start, far, direction] = [far, point, -direction];
    }
  }
  if (direction) strokes.push({ dx: far[0] - start[0], dy: far[1] - start[1] });
  return strokes;
}

/** Down, then a hook to one side, ending no lower than the hook's bottom. Lengths are in palms. */
export function looksLikeJ(path: Point[]): boolean {
  const bottom = path.reduce((low, point, i) => (point[1] > path[low][1] ? i : low), 0);
  const down = path[bottom][1] - path[0][1];
  const end = path[path.length - 1];
  const before = Math.abs(path[bottom][0] - path[0][0]);
  const across = Math.abs(end[0] - path[0][0]);
  const turnedUp = path[bottom][1] - end[1];
  return down >= 0.5 && before <= down && across >= 0.3 && turnedUp >= 0.08 && turnedUp < down;
}

/** Across, back and down, across again in the first direction. */
export function looksLikeZ(path: Point[]): boolean {
  const strokes = sidewaysStrokes(path, 0.2);
  if (strokes.length !== 3) return false;
  const [top, slant, base] = strokes;
  return (
    strokes.every(({ dx }) => Math.abs(dx) >= 0.35) &&
    slant.dy >= 0.35 &&
    Math.abs(top.dy) < slant.dy &&
    Math.abs(base.dy) < slant.dy
  );
}

/** Watches one hand and reports a J or Z when a fingertip has finished drawing one. */
export class MotionLetterDetector {
  private stroke: Sample[] = [];
  private previous: Sample | null = null;
  private slowSinceMs: number | null = null;
  private hand: string | null = null;

  reset(): void {
    this.stroke = [];
    this.previous = null;
    this.slowSinceMs = null;
    this.hand = null;
  }

  /** When the stroke being drawn began, or null while the finger is still */
  get startedMs(): number | null {
    return this.stroke[0]?.timestampMs ?? null;
  }

  push(frame: TrackedFrame, handedness: "Left" | "Right" | null): { letter: MotionLetter; startedMs: number } | null {
    const hand = frame.hands.find((seen) => seen.handedness === handedness);
    const points = hand && inPalms(hand.landmarks, frame.width / frame.height);
    const gap = this.previous ? frame.timestampMs - this.previous.timestampMs : 0;
    if (!points || hand.handedness !== this.hand || gap > MAX_GAP_MS) {
      this.reset();
      this.hand = hand?.handedness ?? null;
    }
    if (!points) return null;
    const sample: Sample = { points, timestampMs: frame.timestampMs, shape: pointingShape(points) };
    const before = this.previous;
    this.previous = sample;
    if (!before || gap <= 0) return null;

    const speedOf = (tip: number) => (Math.hypot(points[tip][0] - before.points[tip][0], points[tip][1] - before.points[tip][1]) * 1000) / gap;
    const speed = Math.max(speedOf(TIP.J), speedOf(TIP.Z));
    if (!this.stroke.length) {
      if (speed > START_SPEED && before.shape) this.stroke = [before, sample];
      return null;
    }
    this.stroke.push(sample);
    this.slowSinceMs = speed < STOP_SPEED ? (this.slowSinceMs ?? sample.timestampMs) : null;
    const { stroke } = this;
    if (sample.timestampMs - stroke[0].timestampMs > MAX_MS) {
      this.stroke = [];
      return null;
    }
    if (this.slowSinceMs === null || sample.timestampMs - this.slowSinceMs < STOP_MS) return null;
    this.stroke = [];
    this.slowSinceMs = null;
    const letter = readStroke(stroke);
    return letter && { letter, startedMs: stroke[0].timestampMs };
  }
}

function readStroke(stroke: Sample[]): MotionLetter | null {
  if (stroke.length < MIN_FRAMES) return null;
  for (const letter of ["J", "Z"] as const) {
    if (stroke.filter(({ shape }) => shape === letter).length < stroke.length * SHAPE_SHARE) continue;
    const path = stroke.map(({ points }) => points[TIP[letter]]);
    if (letter === "J" ? looksLikeJ(path) : looksLikeZ(path)) return letter;
  }
  return null;
}

/** Picture positions in palm lengths, so the rules fit any hand size and frame shape. */
function inPalms(landmarks: LandmarkPoint[], aspect: number): Point[] | null {
  const points = landmarks.map(({ x, y }): Point => [x * aspect, y]);
  const [wrist, knuckle] = [points[config.hand.wristIndex], points[config.hand.palmIndex]];
  const palm = Math.hypot(knuckle[0] - wrist[0], knuckle[1] - wrist[1]);
  if (!(palm > 0.01) || points.some(([x, y]) => !Number.isFinite(x + y))) return null;
  return points.map(([x, y]) => [x / palm, y / palm]);
}
