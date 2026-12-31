import asl from "../config/prompts/asl-mvp.json";
import ksl from "../config/prompts/ksl-starter.json";
import type { Language } from "./normalizeLandmarks";

export interface Prompt {
  gloss: string;
  category: string;
  english: string[];
  /** The sign needs movement (J, Z and all words), so one still frame is not enough */
  motion: boolean;
}

export const PROMPTS: Record<Language, Prompt[]> = { asl: asl.prompts, ksl: ksl.prompts };

export const isLetter = (gloss: string) => /^[A-Z]$/.test(gloss);

/**
 * Words that may be sent to the online language model. Health words are left out:
 * a real conversation about symptoms must stay on the device.
 */
export function onlineVocabulary(language: Language): Set<string> {
  return new Set(
    PROMPTS[language]
      .filter(({ category }) => category !== "healthcare" && category !== "alphabet")
      .map(({ gloss }) => gloss)
  );
}

/** True if the text contains a health word from any language pack. */
export function mentionsHealth(text: string): boolean {
  return (Object.keys(PROMPTS) as Language[]).some((language) => {
    const health = new Set(PROMPTS[language].filter((p) => p.category === "healthcare").map((p) => p.gloss));
    return textToGlosses(text, language).some((item) => !item.spelled && health.has(item.text));
  });
}

const STOPWORDS = new Set(
  "a an the is are am was were be been being to of do does did it".split(" ")
);

export interface GlossItem {
  /** The gloss to sign, or the word to fingerspell */
  text: string;
  /** Not in the vocabulary, so it is spelled A-Z */
  spelled: boolean;
}

/**
 * Turns typed English into a rough sign list without any network: known words and
 * phrases become glosses, small function words are dropped, the rest is fingerspelled.
 * This is a word list, not ASL grammar.
 */
export function textToGlosses(text: string, language: Language, known: string[] = []): GlossItem[] {
  const phrases = new Map<string, string>();
  for (const { gloss, english } of PROMPTS[language]) {
    for (const phrase of english) phrases.set(phrase, gloss);
  }
  for (const gloss of known) phrases.set(gloss.toLowerCase(), gloss);
  const longest = Math.max(...[...phrases.keys()].map((phrase) => phrase.split(" ").length));

  const words = text.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) ?? [];
  const items: GlossItem[] = [];
  for (let i = 0; i < words.length; ) {
    let taken = 0;
    for (let size = Math.min(longest, words.length - i); size > 0 && !taken; size -= 1) {
      const phrase = words.slice(i, i + size).join(" ");
      const gloss = phrases.get(phrase) ?? (size === 1 ? stem(phrase, phrases) : undefined);
      if (gloss) {
        items.push({ text: gloss, spelled: false });
        taken = size;
      }
    }
    if (!taken && !STOPWORDS.has(words[i])) {
      items.push({ text: words[i].toUpperCase(), spelled: true });
    }
    i += taken || 1;
  }
  return items;
}

/** Matches simple endings (books, waiting, helped) when the base word is known. */
function stem(word: string, phrases: Map<string, string>): string | undefined {
  for (const ending of ["ing", "ed", "es", "s"]) {
    if (!word.endsWith(ending)) continue;
    const base = word.slice(0, -ending.length);
    const gloss = phrases.get(base) ?? phrases.get(`${base}e`);
    if (gloss) return gloss;
  }
  return undefined;
}
