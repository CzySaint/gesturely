import type { PredictionCandidate } from "./predictor";

/** One thing the signer produced: a fingerspelled letter, a whole sign, or a word break. */
export type Token =
  | {
      kind: "letter" | "word";
      text: string;
      candidates: PredictionCandidate[];
      /** A still letter this one began as: an I that turned out to be the start of a J */
      replaces?: string;
    }
  | { kind: "space" };

export interface Word {
  text: string;
  spelled: boolean;
  /** Alternatives for a whole sign, best first. Spelled words have none. */
  candidates: PredictionCandidate[];
}

/** Adds a token, taking back a letter that was only the start of this one. Keeps the last `max`. */
export function addToken(tokens: Token[], token: Token, max: number): Token[] {
  const last = tokens.at(-1);
  const undo = token.kind === "letter" && token.replaces && last?.kind === "letter" && last.text === token.replaces;
  return [...(undo ? tokens.slice(0, -1) : tokens), token].slice(-max);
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
