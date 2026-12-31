import { z } from "zod";
import { lexiconUrls } from "./assets";
import { listTakes } from "./db";
import type { HandObservation, Language, LandmarkPoint } from "./normalizeLandmarks";
import type { Take } from "./take";

// The lexicon holds recordings of real signers, as landmarks. Nothing in it is generated.

const pointSchema = z.tuple([z.number(), z.number(), z.number()]);
const clipSchema = z.object({
  frames: z.array(
    z.object({
      timestampMs: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
      hands: z.array(
        z.object({ handedness: z.enum(["Left", "Right"]), landmarks: z.array(pointSchema).length(21) })
      ),
      pose: z.array(pointSchema).nullable(),
      face: z.array(pointSchema).nullable(),
    })
  ).min(1),
});

/** public/lexicon/manifest.json, written by scripts/build-lexicon.mjs */
const manifestSchema = z.object({
  clips: z.array(
    z.object({
      gloss: z.string(),
      language: z.enum(["asl", "ksl"]),
      dialect: z.string().nullable(),
      file: z.string().regex(/^[\w./-]+\.json$/),
    })
  ),
});

export interface ClipFrame {
  timestampMs: number;
  width: number;
  height: number;
  hands: HandObservation[];
  pose: LandmarkPoint[] | null;
  face: LandmarkPoint[] | null;
}
export interface Clip {
  frames: ClipFrame[];
  /** "yours" clips are recordings saved in this browser */
  origin: "lexicon" | "yours";
}

export interface Lexicon {
  has(gloss: string): boolean;
  load(gloss: string): Promise<Clip | null>;
  glosses: string[];
}

const toPoints = (points: number[][] | null): LandmarkPoint[] | null =>
  points && points.map(([x, y, z]) => ({ x, y, z }));

function toClip(data: z.infer<typeof clipSchema> | Take, origin: Clip["origin"]): Clip {
  return {
    origin,
    frames: data.frames.map((frame) => ({
      timestampMs: frame.timestampMs,
      width: frame.width,
      height: frame.height,
      hands: frame.hands.map((hand) => ({
        handedness: hand.handedness,
        landmarks: toPoints(hand.landmarks)!,
        score: 1,
      })),
      pose: toPoints(frame.pose),
      face: toPoints(frame.face),
    })),
  };
}

/** Published clips plus this browser's own recordings, which win when both exist. */
export async function openLexicon(language: Language): Promise<Lexicon> {
  const files = new Map<string, string>();
  // Later entries win, so clips on the mirror replace the ones shipped with the site.
  for (const url of lexiconUrls("manifest.json").reverse()) {
    try {
      const response = await fetch(url);
      const { clips } = manifestSchema.parse(await response.json());
      for (const clip of clips) {
        if (clip.language === language) files.set(clip.gloss, url.replace(/manifest\.json$/, clip.file));
      }
    } catch {
      // No published clips here. Local recordings still work.
    }
  }
  const own = new Map<string, Take>();
  for (const take of await listTakes().catch(() => [])) {
    if (take.language === language) own.set(take.label, take);
  }
  return {
    glosses: [...new Set([...files.keys(), ...own.keys()])].sort(),
    has: (gloss) => own.has(gloss) || files.has(gloss),
    async load(gloss) {
      const take = own.get(gloss);
      if (take) return toClip(take, "yours");
      const file = files.get(gloss);
      if (!file) return null;
      try {
        const response = await fetch(file);
        return toClip(clipSchema.parse(await response.json()), "lexicon");
      } catch {
        return null;
      }
    },
  };
}
