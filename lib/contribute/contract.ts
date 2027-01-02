import { z } from "zod";

// What the browser and the server agree on for contributions. Both check the same limits.

export const MAX_CLIP_MS = 10_000;
export const MAX_VIDEO_BYTES = 15_000_000;
/** Points of a 10 second clip are about a third of this. */
export const MAX_LANDMARK_BYTES = 10_000_000;
export const MAX_CLIP_FRAMES = 1200;
export const VIDEO_TYPES = { "video/webm": "webm", "video/mp4": "mp4" } as const;
export type VideoType = keyof typeof VIDEO_TYPES;
/** The landmark contract a clip was recorded with, short for config.normalizerVersion */
export const CLIP_SCHEMA = "v4";

export const LANGUAGES = ["asl", "ksl"] as const;
export const CATEGORIES = ["letter", "word", "not_a_sign", "fingerspell_phrase"] as const;
export type Category = (typeof CATEGORIES)[number];
export const HANDEDNESS = ["right", "left", "ambidextrous"] as const;
export const PROFICIENCY = ["learning", "conversational", "fluent", "native"] as const;
export const STATUSES = ["pending", "approved", "relabelled", "rejected", "withdrawn"] as const;
export type Status = (typeof STATUSES)[number];

/** The three agreements without which nothing can be sent, and two that are free to refuse. */
export const REQUIRED_CONSENTS = ["review", "modelTraining", "crossBorderStorage"] as const;
export const OPTIONAL_CONSENTS = ["videoRetention", "openDataset"] as const;
export type ConsentKey = (typeof REQUIRED_CONSENTS)[number] | (typeof OPTIONAL_CONSENTS)[number];

const optionalText = z.string().trim().max(60).transform((text) => text || null).nullable().default(null);

export const consentSchema = z.object({
  adult: z.boolean(),
  consents: z.object({
    review: z.boolean(),
    modelTraining: z.boolean(),
    crossBorderStorage: z.boolean(),
    openDataset: z.boolean().default(false),
    videoRetention: z.boolean().default(false),
  }).strict(),
  termsVersion: z.string().max(40),
  termsSha256: z.string().regex(/^[0-9a-f]{64}$/),
  language: z.enum(LANGUAGES),
  handedness: z.enum(HANDEDNESS),
  region: optionalText,
  proficiency: z.enum(PROFICIENCY).nullable().default(null),
  inviteCode: optionalText,
}).strict();
export type ConsentRequest = z.input<typeof consentSchema>;

/** Things the tracker noticed that a reviewer should look at first. */
export const QUALITY_FLAGS = ["few-frames", "hand-often-missing", "body-not-seen", "slow-tracking", "hands-mixed-up", "very-short"] as const;
export type QualityFlag = (typeof QUALITY_FLAGS)[number];

export const uploadSchema = z.object({
  /** Made by the browser, so a repeated request after a lost answer does not store the clip twice */
  id: z.uuid(),
  language: z.enum(LANGUAGES),
  category: z.enum(CATEGORIES),
  label: z.string().min(1).max(40),
  frameCount: z.number().int().min(1).max(MAX_CLIP_FRAMES),
  // Half a second of slack, because the camera stops a little late
  durationMs: z.number().int().min(1).max(MAX_CLIP_MS + 500),
  qualityFlags: z.array(z.enum(QUALITY_FLAGS)).max(QUALITY_FLAGS.length),
  video: z.object({ type: z.enum(Object.keys(VIDEO_TYPES) as [VideoType, ...VideoType[]]), bytes: z.number().int().min(1).max(MAX_VIDEO_BYTES) }).strict(),
  landmarks: z.object({ bytes: z.number().int().min(1).max(MAX_LANDMARK_BYTES) }).strict(),
}).strict();
export type UploadRequest = z.infer<typeof uploadSchema>;

const point = z.tuple([z.number(), z.number(), z.number()]);
/** The points file of one clip. Strict, so nothing else, such as a name, can be slipped in. */
export const clipSchema = z.object({
  format: z.literal("gesturely-clip-1"),
  schemaVersion: z.string(),
  normalizerVersion: z.string(),
  appVersion: z.string().max(20),
  tracker: z.literal("words"),
  language: z.enum(LANGUAGES),
  category: z.enum(CATEGORIES),
  label: z.string().max(40),
  source: z.literal("mediapipe-live"),
  hasGlove: z.literal(false),
  cameraFacing: z.enum(["user", "environment"]),
  frameCount: z.number().int().min(1).max(MAX_CLIP_FRAMES),
  frames: z.array(z.object({
    frameIndex: z.number().int().min(0),
    timestampMs: z.number().min(0).max(MAX_CLIP_MS + 500),
    source: z.literal("mediapipe-live"),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
    hands: z.array(z.object({ handedness: z.enum(["Left", "Right"]), score: z.number(), landmarks: z.array(point).length(21) }).strict()).max(2),
    pose: z.array(point).length(33).nullable(),
    face: z.array(point).min(1).max(478).nullable(),
  }).strict()).min(1).max(MAX_CLIP_FRAMES),
}).strict().refine((clip) => clip.frames.length === clip.frameCount, "frameCount does not match the frames");
export type Clip = z.infer<typeof clipSchema>;

/** What the reviewer's page shows for each clip */
export interface ReviewItem {
  id: string;
  signerHash: string;
  language: (typeof LANGUAGES)[number];
  category: Category;
  label: string;
  promptedLabel: string;
  isFingerspelling: boolean;
  status: Status;
  frameCount: number;
  durationMs: number;
  qualityFlags: QualityFlag[];
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  hasVideo: boolean;
  /** Whether the raw video may be kept after the decision */
  keepVideo: boolean;
}

export const reviewActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), note: optionalText }).strict(),
  z.object({ action: z.literal("reject"), note: optionalText }).strict(),
  z.object({ action: z.literal("relabel"), label: z.string().min(1).max(40), category: z.enum(CATEGORIES), note: optionalText }).strict(),
  z.object({ action: z.literal("fingerspelling"), value: z.boolean() }).strict(),
]);
export type ReviewAction = z.input<typeof reviewActionSchema>;

export const reviewFilterSchema = z.object({
  status: z.enum([...STATUSES, "all"]).default("pending"),
  language: z.enum(LANGUAGES).optional(),
  label: z.string().max(40).optional(),
  warnings: z.stringbool().default(false),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export type StorageLevel = "ok" | "low" | "full";
export interface ContributeStatus {
  /** "local": everything stays on this computer. "off": not set up, so nothing can be sent. */
  mode: "cloud" | "local" | "off";
  open: boolean;
  inviteRequired: boolean;
  storage: StorageLevel;
  contributor: { language: (typeof LANGUAGES)[number]; sent: number; counts: Record<string, number> } | null;
}
