import config from "../config/landmark-config.json";
import packageJson from "../package.json";
import {
  PACK_ID,
  stageAVector,
  type FrameSource,
  type Language,
  type LandmarkPoint,
} from "./normalizeLandmarks";
import type { StageName, TrackerPacket } from "./tracking";

export const LIGHTING = ["bright", "normal", "dim", "backlit"] as const;
export const BACKGROUNDS = ["plain", "busy", "outdoor"] as const;

/** What the signer tells us. Nothing here is inferred from the video. */
export interface SignerMetadata {
  consentGiven: boolean;
  /** Pseudonym chosen by the team, never a real name */
  signerId: string;
  language: Language;
  dialect: string | null;
  dominantHand: "left" | "right" | "ambidextrous";
  lightingCondition: (typeof LIGHTING)[number];
  background: (typeof BACKGROUNDS)[number];
  /** Optional self-report for bias checks, e.g. a Monk Skin Tone number. Empty if declined. */
  skinToneSelfReport: string | null;
}

export type RawPoint = [number, number, number];

/** One recorded sign: raw landmarks, normalized features and metadata. No video. */
export interface Take {
  id: string;
  platform: "Gesturely";
  schemaVersion: string;
  normalizerVersion: string;
  landmarkConfigVersion: string;
  appVersion: string;
  tracker: StageName;
  language: Language;
  dialect: string | null;
  packId: string;
  label: string;
  source: FrameSource;
  hasGlove: false;
  capturedAt: string;
  skippedNoHandFrames: number;
  metadata: SignerMetadata & {
    cameraFacing: "user" | "environment";
    deviceOrientation: "portrait" | "landscape";
  };
  frameCount: number;
  frames: TakeFrame[];
}

export interface TakeFrame {
  frameIndex: number;
  timestampMs: number;
  source: FrameSource;
  width: number;
  height: number;
  /** Raw tracker output: unmirrored, 0..1 image coordinates */
  hands: { handedness: "Left" | "Right"; score: number; landmarks: RawPoint[] }[];
  pose: RawPoint[] | null;
  face: RawPoint[] | null;
  slotPresent: [boolean, boolean];
  slotHandedness: ["Left" | "Right" | null, "Left" | "Right" | null];
  slotConflict: boolean;
  primaryHandedness: "Left" | "Right" | null;
  primaryMirrored: boolean;
  vector126: number[];
  primary63: number[];
  stageA63: number[];
  holistic: number[] | null;
  hasGlove: false;
  glove: null;
}

const raw = (points: LandmarkPoint[]): RawPoint[] => points.map(({ x, y, z }) => [x, y, z]);

export function buildTake(input: {
  packets: TrackerPacket[];
  label: string;
  tracker: StageName;
  metadata: SignerMetadata;
  cameraFacing: "user" | "environment";
  skippedNoHandFrames: number;
}): Take {
  const { packets, metadata } = input;
  if (packets.length === 0) throw new Error("Nothing was recorded");
  if (packets.some(({ source }) => source !== "mediapipe-live")) {
    throw new Error("Only real camera tracking can be saved as a recording");
  }
  const { width, height } = packets[0].frame;
  return {
    id: crypto.randomUUID(),
    platform: "Gesturely",
    schemaVersion: config.schemaVersion,
    normalizerVersion: config.normalizerVersion,
    landmarkConfigVersion: config.schemaVersion,
    appVersion: packageJson.version,
    tracker: input.tracker,
    language: metadata.language,
    dialect: metadata.dialect,
    packId: PACK_ID,
    label: input.label,
    source: "mediapipe-live",
    hasGlove: false,
    capturedAt: new Date().toISOString(),
    skippedNoHandFrames: input.skippedNoHandFrames,
    metadata: {
      ...metadata,
      cameraFacing: input.cameraFacing,
      deviceOrientation: width >= height ? "landscape" : "portrait",
    },
    frameCount: packets.length,
    frames: packets.map(({ frame, normalized, source }, frameIndex) => ({
      frameIndex,
      timestampMs: frame.timestampMs,
      source,
      width: frame.width,
      height: frame.height,
      hands: frame.hands.map((hand) => ({ ...hand, landmarks: raw(hand.landmarks) })),
      pose: frame.pose ? raw(frame.pose) : null,
      face: frame.face ? raw(frame.face) : null,
      slotPresent: normalized.slotPresent,
      slotHandedness: normalized.slotHandedness,
      slotConflict: normalized.slotConflict,
      primaryHandedness: normalized.primaryHandedness,
      primaryMirrored: normalized.primaryMirrored,
      vector126: normalized.vector126,
      primary63: normalized.primary63,
      stageA63: stageAVector(normalized),
      holistic: normalized.holistic,
      hasGlove: false,
      glove: null,
    })),
  };
}

/** Consented takes as one file, ready for ml/data_prep.py. Refuses if any lacks consent. */
export function exportTakes(takes: Take[]): string {
  if (takes.some((take) => !take.metadata.consentGiven)) {
    throw new Error("Every recording needs the signer's consent before export");
  }
  return JSON.stringify({ format: "gesturely-takes-1", takes });
}
