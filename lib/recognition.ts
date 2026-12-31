import config from "../config/landmark-config.json";
import {
  describeGeometry,
  GEOMETRIC_DESCRIPTOR,
  matchSign,
  type Match,
  type MatchSettings,
  type TaughtSign,
} from "./fewShot";
import { normalizeFrame, resampleIndices, type Language, type NormalizedFrame, type StageBSubset } from "./normalizeLandmarks";
import type { PredictionInput, PredictionResult } from "./predictor";
import type { TrackerPacket } from "./tracking";

/** Class name a model may use for "no sign / moving between letters" */
export const NO_SIGN = "_";

/** What a model was trained on. Without a model these are the defaults in the config. */
export interface Features {
  useZ: boolean;
  subset: StageBSubset | null;
}

/** A frame normalized the way the model expects, which can differ from the app's default. */
export function normalizeFor({ frame, normalized }: TrackerPacket, features?: Features): NormalizedFrame {
  const subset = features?.subset ?? (config.stageB.activeSubset as StageBSubset);
  const same = !features || (features.useZ === normalized.useZ && subset === config.stageB.activeSubset);
  return same ? normalized : normalizeFrame(frame, { useZ: features.useZ, subset });
}

/** Word-model input: the segment resampled to the fixed length the model was trained on. */
export function wordInput(packets: TrackerPacket[], language: Language, features?: Features): PredictionInput {
  const length = config.stageB.frames;
  const { keypoints } = config.stageB.subsets[features?.subset ?? (config.stageB.activeSubset as StageBSubset)];
  return {
    frames: resampleIndices(packets.length, length).map((i) => {
      const { holistic, vector126 } = normalizeFor(packets[i], features);
      // If the body was lost, only the hands are filled in.
      return holistic ?? [...vector126, ...new Array(keypoints * 3 - 126).fill(0)];
    }),
    shape: [length, keypoints, 3],
    language,
  };
}

export interface SignDescription {
  descriptor: string;
  vector: number[];
}

/** Every way this recording can be compared with taught signs, best first. */
export function describeSign(packets: TrackerPacket[], model: PredictionResult | null): SignDescription[] {
  const geometric = { descriptor: GEOMETRIC_DESCRIPTOR, vector: describeGeometry(packets) };
  return model?.embedding
    ? [{ descriptor: `embedding/${model.modelVersion}`, vector: model.embedding }, geometric]
    : [geometric];
}

/** Tries each description in turn and returns the first accepted match, or the closest miss. */
export function matchDescriptions(
  descriptions: SignDescription[],
  signs: TaughtSign[],
  language: Language,
  settings?: MatchSettings
): { match: Match; vector: number[] } {
  const attempts = descriptions.map(({ descriptor, vector }) => ({
    match: matchSign(vector, descriptor, signs, language, settings),
    vector,
  }));
  return (
    attempts.find(({ match }) => match.gloss !== null) ??
    attempts.find(({ match }) => match.scores.length > 0) ??
    attempts[0]
  );
}
