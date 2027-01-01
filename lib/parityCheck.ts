import { normalizeFrame, stageAVector, type HandObservation, type LandmarkPoint } from "./normalizeLandmarks";

/** Largest difference allowed between the browser and the training code */
export const PARITY_LIMIT = 1e-5;

type RawPoint = number[];
interface FixtureFrame {
  timestampMs: number;
  width: number;
  height: number;
  hands: { handedness: string; score: number; landmarks: RawPoint[] }[];
  pose: RawPoint[] | null;
  face: RawPoint[] | null;
  vector126: number[];
  primary63: number[];
  stageA63: number[];
  holistic: number[] | null;
}

const points = (raw: RawPoint[]): LandmarkPoint[] => raw.map(([x, y, z]) => ({ x, y, z }));

/**
 * Normalizes the saved test frames in this browser and compares them with the vectors saved beside
 * them. ml/parity_test.py holds the Python code to the same vectors, so passing both means all agree.
 */
export async function checkParity(): Promise<{ frames: number; values: number; maxDiff: number; passed: boolean }> {
  const fixture = (await import("../ml/fixtures/sample_10_frames.json")).default;
  const frames = fixture.frames as unknown as FixtureFrame[];
  let maxDiff = 0;
  let values = 0;
  const compare = (actual: number[] | null, expected: number[] | null) => {
    if (actual?.length !== expected?.length) maxDiff = Infinity;
    actual?.forEach((value, i) => {
      const difference = Math.abs(value - expected![i]);
      // NaN compares false with everything, so it has to be caught here.
      maxDiff = Number.isNaN(difference) ? Infinity : Math.max(maxDiff, difference);
      values += 1;
    });
  };
  for (const saved of frames) {
    const result = normalizeFrame({
      width: saved.width,
      height: saved.height,
      timestampMs: saved.timestampMs,
      hands: saved.hands.map((hand) => ({ ...hand, landmarks: points(hand.landmarks) }) as HandObservation),
      pose: saved.pose && points(saved.pose),
      face: saved.face && points(saved.face),
    });
    compare(result.vector126, saved.vector126);
    compare(result.primary63, saved.primary63);
    compare(stageAVector(result), saved.stageA63);
    compare(result.holistic, saved.holistic);
  }
  return { frames: frames.length, values, maxDiff, passed: maxDiff < PARITY_LIMIT };
}
