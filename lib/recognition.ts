import config from "../config/landmark-config.json";
import {
  describeGeometry,
  GEOMETRIC_DESCRIPTOR,
  matchSign,
  type Match,
  type MatchSettings,
  type TaughtSign,
} from "./fewShot";
import { resampleIndices, type Language, type NormalizedFrame } from "./normalizeLandmarks";
import type { PredictionInput, PredictionResult } from "./predictor";
import type { TrackerPacket } from "./tracking";

/** Class name a model may use for "no sign / moving between letters" */
export const NO_SIGN = "_";

const SUBSET = config.stageB.subsets[config.stageB.activeSubset as keyof typeof config.stageB.subsets];

/** Word-model input for one frame. If the body was lost, only the hands are filled in. */
function wordVector({ holistic, vector126 }: NormalizedFrame): number[] {
  return holistic ?? [...vector126, ...new Array(SUBSET.keypoints * 3 - 126).fill(0)];
}

/** Word-model input: the segment resampled to the fixed length the model was trained on. */
export function wordInput(packets: TrackerPacket[], language: Language): PredictionInput {
  const length = config.stageB.frames;
  return {
    frames: resampleIndices(packets.length, length).map((i) => wordVector(packets[i].normalized)),
    shape: [length, SUBSET.keypoints, 3],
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
