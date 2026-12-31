import type { Word } from "./composer";
import type { Language } from "./normalizeLandmarks";
import {
  offlineAnswer,
  translateRequestSchema,
  type TranslateRequest,
  type TranslateResponse,
} from "./translateContract";
import { onlineVocabulary, type GlossItem } from "./vocabulary";

type Mode = TranslateRequest["mode"];

/**
 * Builds the only thing that leaves the device: public glosses with confidences.
 * Everything else becomes a placeholder, and `restore` puts the real words back.
 */
export function maskRequest(words: Word[], language: Language, mode: Mode) {
  const allowed = onlineVocabulary(language);
  const hidden: string[] = [];
  const glossCandidates = words.map((word) => {
    const candidates = word.candidates.length ? word.candidates : [{ gloss: word.text, confidence: 1 }];
    if (!word.spelled && allowed.has(word.text)) {
      // The recognized sign goes first, so index 0 is always the offline answer.
      const ordered = [...candidates].sort((a, b) => Number(b.gloss === word.text) - Number(a.gloss === word.text));
      return ordered.filter(({ gloss }) => allowed.has(gloss)).slice(0, 3);
    }
    hidden.push(word.text);
    return [{ gloss: `CUSTOM-${hidden.length}`, confidence: 1 }];
  });
  const restore = (text: string) =>
    text.replace(/CUSTOM-(\d{1,2})/g, (match, n) => hidden[Number(n) - 1] ?? match);
  return { request: { language, mode, glossCandidates } satisfies TranslateRequest, restore };
}

/** True if every word is a common sign, so the sentence may be sent to the cloud voice. */
export function isPublic(words: Word[], language: Language): boolean {
  const allowed = onlineVocabulary(language);
  return words.length > 0 && words.every((word) => !word.spelled && allowed.has(word.text));
}

/** Asks the online model, and falls back to the plain word list on any problem. */
async function send(request: TranslateRequest): Promise<TranslateResponse> {
  if (!translateRequestSchema.safeParse(request).success) {
    return offlineAnswer(request, "This is too long to send");
  }
  try {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as TranslateResponse;
  } catch {
    return offlineAnswer(request, "The online service could not be reached");
  }
}

export async function polishSentence(words: Word[], language: Language): Promise<TranslateResponse> {
  const { request, restore } = maskRequest(words, language, "gloss-to-english");
  const answer = await send(request);
  return { ...answer, sentence: restore(answer.sentence) };
}

/** Reorders a sign list into signing order. Returns the same list if offline. */
export async function orderGlosses(items: GlossItem[], language: Language) {
  const words = items.map(({ text, spelled }) => ({ text, spelled, candidates: [] }));
  const { request } = maskRequest(words, language, "english-to-gloss");
  const answer = await send(request);
  return { items: answer.selectedIndices.map((i) => items[i]), source: answer.source, reason: answer.reason };
}
