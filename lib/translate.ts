import type { Word } from "./composer";
import { logEvent } from "./eventLog";
import { startOutbound } from "./outbound";
import type { Language } from "./normalizeLandmarks";
import {
  offlineAnswer,
  translateRequestSchema,
  type TranslateRequest,
  type TranslateResponse,
} from "./translateContract";
import { isPublicSentence, onlineVocabulary, type GlossItem } from "./vocabulary";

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
    // Typed text marks unknown signs as spelled, but a common word such as MY is not private.
    const isName = word.spelled && mode === "gloss-to-english";
    if (!isName && allowed.has(word.text)) {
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

/** True if a sentence may be sent to the cloud voice: common signs only, in everyday words. */
export function isPublic(words: Word[], sentence: string, language: Language): boolean {
  const allowed = onlineVocabulary(language);
  return words.every((word) => !word.spelled && allowed.has(word.text)) && isPublicSentence(sentence);
}

/** The plain word list is used after this long. */
export const TRANSLATE_LIMIT_MS = 15_000;

/** Asks the online model, and falls back to the plain word list on any problem. */
async function send(request: TranslateRequest): Promise<TranslateResponse> {
  if (!translateRequestSchema.safeParse(request).success) {
    return offlineAnswer(request, "This is too long to send");
  }
  const finish = startOutbound("/api/translate", request);
  const fall = (reason: string) => {
    finish("fallback", reason);
    logEvent("api", `Used the offline word list: ${reason}`, "error");
    return offlineAnswer(request, reason);
  };
  try {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TRANSLATE_LIMIT_MS),
    });
    if (response.status === 429) return fall("Too many requests, wait a minute");
    if (!response.ok) throw new Error(String(response.status));
    const answer = (await response.json()) as TranslateResponse;
    if (answer.source === "offline-fallback") {
      const reason = answer.reason ?? "The online model gave no answer";
      fall(reason);
      return { ...answer, reason };
    }
    finish("online");
    logEvent("api", "The online model answered");
    return answer;
  } catch {
    return fall("The online service could not be reached");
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
