import config from "../../config/landmark-config.json";
import packageJson from "../../package.json";
import type { Language, LandmarkPoint, TrackedFrame } from "../normalizeLandmarks";
import type { TrackerPacket } from "../tracking";
import type { Clip, QualityFlag } from "./contract";
import type { ContributePrompt } from "./prompts";

const POSE_POINTS = 33;
/** Five decimals are a hundredth of a pixel, and make the file a third of the size. */
const round = (value: number) => Math.round(value * 1e5) / 1e5;
const raw = (points: LandmarkPoint[]) => points.map(({ x, y, z }): [number, number, number] => [round(x), round(y), round(z)]);

/** The points of one clip. Times count from the start of its video. Nothing is mirrored or normalized. */
export function buildClip({ packets, prompt, language, cameraFacing, startedAtMs }: {
  packets: TrackerPacket[];
  prompt: Pick<ContributePrompt, "category" | "label">;
  language: Language;
  cameraFacing: "user" | "environment";
  startedAtMs: number;
}): Clip {
  if (!packets.length) throw new Error("Nothing was recorded");
  if (packets.some(({ source }) => source !== "mediapipe-live")) throw new Error("Only real camera tracking can be sent");
  return {
    format: "gesturely-clip-1",
    schemaVersion: config.schemaVersion,
    normalizerVersion: config.normalizerVersion,
    appVersion: packageJson.version,
    tracker: "words",
    language,
    category: prompt.category,
    label: prompt.label,
    source: "mediapipe-live",
    hasGlove: false,
    cameraFacing,
    frameCount: packets.length,
    frames: packets.map(({ frame }, frameIndex) => ({
      frameIndex,
      timestampMs: Math.max(0, Math.round(frame.timestampMs - startedAtMs)),
      source: "mediapipe-live" as const,
      width: frame.width,
      height: frame.height,
      hands: frame.hands.map(({ handedness, score, landmarks }) => ({ handedness, score: round(score), landmarks: raw(landmarks) })),
      pose: frame.pose?.length === POSE_POINTS ? raw(frame.pose) : null,
      face: frame.face?.length ? raw(frame.face) : null,
    })),
  };
}

/** What a reviewer should look at first. None of these stops a clip from being sent. */
export function qualityFlags(clip: Clip, mixedUp: boolean): QualityFlag[] {
  const { frames } = clip;
  const span = frames[frames.length - 1].timestampMs - frames[0].timestampMs;
  const share = (test: (frame: Clip["frames"][number]) => boolean) => frames.filter(test).length / frames.length;
  const checks: [QualityFlag, boolean][] = [
    ["few-frames", frames.length < 8],
    ["very-short", span < 300],
    ["slow-tracking", frames.length > 1 && (frames.length - 1) / (span / 1000) < 10],
    ["hand-often-missing", share(({ hands }) => hands.length > 0) < 0.7],
    ["body-not-seen", share(({ pose }) => pose !== null) < 0.5],
    ["hands-mixed-up", mixedUp],
  ];
  return checks.filter(([, found]) => found).map(([flag]) => flag);
}

export const FLAG_TEXT: Record<QualityFlag, string> = {
  "few-frames": "Very few frames",
  "very-short": "Very short",
  "slow-tracking": "Slow tracking",
  "hand-often-missing": "Hand often missing",
  "body-not-seen": "Body not seen",
  "hands-mixed-up": "Left and right hand unclear",
};

const points = (list: [number, number, number][]): LandmarkPoint[] => list.map(([x, y, z]) => ({ x, y, z }));
/** A stored frame in the form the drawing code takes */
export const toFrame = (frame: Clip["frames"][number]): TrackedFrame => ({
  ...frame,
  hands: frame.hands.map((hand) => ({ ...hand, landmarks: points(hand.landmarks) })),
  pose: frame.pose && points(frame.pose),
  face: frame.face && points(frame.face),
});

/** One line of approved_export.jsonl, as ml/data_prep.py reads it. */
export function exportLine(clip: Clip, about: {
  id: string;
  signerHash: string;
  category: string;
  label: string;
  isFingerspelling: boolean;
  handedness: string;
  openDataset: boolean;
}): string {
  return JSON.stringify({
    ...clip,
    id: about.id,
    // A reviewer may have corrected these two.
    label: about.label,
    category: about.category,
    isFingerspelling: about.isFingerspelling,
    metadata: { consentGiven: true, signerId: about.signerHash, dominantHand: about.handedness, openDataset: about.openDataset },
  });
}
