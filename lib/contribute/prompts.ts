import { PROMPTS } from "../vocabulary";
import type { Language } from "../normalizeLandmarks";
import type { Category } from "./contract";

export interface ContributePrompt {
  category: Category;
  /** Stored label. "_" is the recognizers' own name for "no sign". */
  label: string;
  title: string;
  /** What to do, in a few words */
  hint: string;
}

/** Letters the trained model knows least about: Q, X, J and Z had few or no usable examples. */
const RARE = ["Q", "X", "Z", "J"];
/** Words of the sign list that no dataset in use contains */
const MISSING = ["HELP", "DOCTOR", "MEDICINE", "TEACHER", "SCHOOL"];
const DRAWN = new Set(["J", "Z"]);
const NOT_SIGNS = [
  ["Rest your hands", "Let both hands rest in view, as you would between signs"],
  ["Scratch or touch your face", "An ordinary movement, not a sign"],
  ["Wave hello or goodbye", "A natural wave, as to a friend"],
  ["Pick something up", "Reach for a cup or a phone, then put it back"],
  ["Talk with your hands", "Move your hands as people do while speaking, without signing"],
  ["Fix your hair or clothes", "An ordinary movement, not a sign"],
] as const;
/** Short words that hold the rare letters */
const SPELLED = ["QUIZ", "JAZZ", "BOX", "ZEBRA", "JUMP", "QUICK", "NAIROBI", "KENYA"];

const letter = (label: string): ContributePrompt => ({
  category: "letter", label, title: label,
  hint: DRAWN.has(label) ? "Draw it in the air once, then lower your hand" : "Hold the shape still for about two seconds",
});
const word = (label: string): ContributePrompt => ({ category: "word", label, title: label, hint: "Make the sign once, then pause" });
const notSign = ([title, hint]: readonly [string, string]): ContributePrompt => ({ category: "not_a_sign", label: "_", title, hint });
const spelled = (label: string): ContributePrompt => ({ category: "fingerspell_phrase", label, title: label, hint: "Spell it at your normal speed, in one go" });

/** What is most needed comes first. KSL has its own list, because its words are not ASL words. */
export function contributePrompts(language: Language): ContributePrompt[] {
  const known = new Set(PROMPTS[language].map(({ gloss }) => gloss));
  const words = PROMPTS[language].filter(({ category }) => category !== "alphabet").map(({ gloss }) => gloss);
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].filter((name) => known.has(name));
  const first = MISSING.filter((name) => known.has(name));
  const ordinary = NOT_SIGNS.map(notSign);
  const rest = words.filter((name) => !first.includes(name));
  const common = letters.filter((name) => !RARE.includes(name));
  return language === "ksl"
    ? [...[...first, ...rest].map(word), ...ordinary, ...[...RARE, ...common].map(letter)]
    : [...RARE.map(letter), ...first.map(word), ...ordinary, ...common.map(letter), ...SPELLED.map(spelled), ...rest.map(word)];
}

/** Whether a label may be stored under a category. Keeps typed text, such as names, out of the data. */
export const validLabel = (language: Language, category: Category, label: string): boolean =>
  contributePrompts(language).some((prompt) => prompt.category === category && prompt.label === label);
