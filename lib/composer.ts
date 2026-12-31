import type { PredictionCandidate } from "./predictor";

/** One thing the signer produced: a fingerspelled letter, a whole sign, or a word break. */
export type Token =
  | { kind: "letter" | "word"; text: string; candidates: PredictionCandidate[] }
  | { kind: "space" };

export interface Word {
  text: string;
  spelled: boolean;
  /** Alternatives for a whole sign, best first. Spelled words have none. */
  candidates: PredictionCandidate[];
}

/** Joins runs of letters into words. */
export function toWords(tokens: Token[]): Word[] {
  const words: Word[] = [];
  let spelling: Word | null = null;
  for (const token of tokens) {
    if (token.kind === "letter") {
      if (!spelling) words.push((spelling = { text: "", spelled: true, candidates: [] }));
      spelling.text += token.text;
      continue;
    }
    spelling = null;
    if (token.kind === "word") {
      words.push({ text: token.text, spelled: false, candidates: token.candidates });
    }
  }
  return words;
}

export const toText = (tokens: Token[]) =>
  toWords(tokens).map(({ text }) => text).join(" ") + (tokens.at(-1)?.kind === "space" ? " " : "");
