import { z } from "zod";
import { isPublicSentence, onlineVocabulary } from "./vocabulary";

/**
 * What may be sent to /api/translate. Free-tier Gemini may use submitted text to improve
 * Google's products, so this accepts only sign names from our own word list. Spelled words,
 * taught signs and health words must be replaced with CUSTOM-1, CUSTOM-2... on the device.
 */
export const PLACEHOLDER = /^CUSTOM-\d{1,2}$/;
export const MAX_BODY_BYTES = 8_000;

const candidateSchema = z.strictObject({
  gloss: z.string().max(40),
  confidence: z.number().min(0).max(1),
});

export const translateRequestSchema = z
  .strictObject({
    language: z.enum(["asl", "ksl"]),
    mode: z.enum(["gloss-to-english", "english-to-gloss"]),
    glossCandidates: z.array(z.array(candidateSchema).min(1).max(3)).min(1).max(20),
  })
  .superRefine(({ language, glossCandidates }, ctx) => {
    const allowed = onlineVocabulary(language);
    if (glossCandidates.flat().some(({ gloss }) => !allowed.has(gloss) && !PLACEHOLDER.test(gloss))) {
      ctx.addIssue({ code: "custom", message: "Only glosses from the public word list are accepted" });
    }
  });
export type TranslateRequest = z.infer<typeof translateRequestSchema>;

/** What the language model must return. */
export const modelAnswerSchema = z.object({
  selectedIndices: z.array(z.number().int().min(0)),
  sentence: z.string().min(1).max(400),
  explanation: z.string().max(400).optional(),
  confidence: z.number().min(0).max(1),
});
export type ModelAnswer = z.infer<typeof modelAnswerSchema>;

export interface TranslateResponse extends ModelAnswer {
  source: "gemini" | "offline-fallback";
  /** Why the offline answer was used */
  reason?: string;
}

/** The most likely gloss at each position, in order. Always available. */
export function offlineAnswer({ glossCandidates, mode }: TranslateRequest, reason?: string): TranslateResponse {
  return {
    selectedIndices: glossCandidates.map((_, i) => (mode === "gloss-to-english" ? 0 : i)),
    sentence: glossCandidates.map(([top]) => top.gloss).join(" "),
    confidence: Math.min(...glossCandidates.map(([top]) => top.confidence)),
    source: "offline-fallback",
    reason,
  };
}

/**
 * Checks that the model stayed within the candidates it was given.
 * gloss-to-english: one candidate index per position, every placeholder kept, and only
 * everyday words, so text injected into the model cannot surface in the app.
 * english-to-gloss: an order of the given positions, from which the sentence is rebuilt.
 */
export function acceptAnswer(request: TranslateRequest, answer: ModelAnswer): TranslateResponse | null {
  const { glossCandidates, mode } = request;
  const { selectedIndices } = answer;
  if (mode === "english-to-gloss") {
    const inRange = selectedIndices.every((i) => i < glossCandidates.length);
    if (!inRange || selectedIndices.length === 0 || new Set(selectedIndices).size !== selectedIndices.length) {
      return null;
    }
    const sentence = selectedIndices.map((i) => glossCandidates[i][0].gloss).join(" ");
    return { ...answer, sentence, source: "gemini" };
  }
  if (
    selectedIndices.length !== glossCandidates.length ||
    selectedIndices.some((index, i) => index >= glossCandidates[i].length)
  ) {
    return null;
  }
  const expected = selectedIndices
    .map((index, i) => glossCandidates[i][index].gloss)
    .filter((gloss) => PLACEHOLDER.test(gloss));
  const kept: string[] = answer.sentence.match(/CUSTOM-\d{1,2}/g) ?? [];
  const same = expected.every((name) => kept.includes(name)) && kept.every((name) => expected.includes(name));
  const everyday = isPublicSentence(answer.sentence.replace(/CUSTOM-\d{1,2}('s)?/g, "it"));
  return same && everyday ? { ...answer, source: "gemini" } : null;
}
