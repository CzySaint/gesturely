"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Hand, Mic, MicOff, Play, Shuffle } from "lucide-react";
import { clearCanvas, drawFrame } from "@/lib/drawing";
import { openLexicon, type Clip, type Lexicon } from "@/lib/lexicon";
import type { Language } from "@/lib/normalizeLandmarks";
import { orderGlosses } from "@/lib/translate";
import { textToGlosses, type GlossItem } from "@/lib/vocabulary";
import { CARD, FIELD, PRIMARY, SECONDARY } from "./ui";

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type RecognitionWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

interface Step {
  /** The sign, or one letter of a spelled word */
  caption: string;
  /** null means nobody has recorded this one yet */
  clip: Clip | null;
}

const CARD_MS = 800;
const GAP_MS = 150;

/** Signs with a recording play it. Everything else is fingerspelled A-Z, letter by letter. */
async function plan(items: GlossItem[], lexicon: Lexicon): Promise<Step[]> {
  const glosses = items.flatMap(({ text }) =>
    lexicon.has(text) ? [text] : [...text.replace(/[^A-Z0-9]/g, "")]
  );
  return Promise.all(glosses.map(async (caption) => ({ caption, clip: await lexicon.load(caption) })));
}

/** English to sign, played from real recordings only. */
export function SignReply({ language }: { language: Language }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<GlossItem[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [index, setIndex] = useState(-1);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recognitionRef = useRef<Recognition | null>(null);
  const step = steps[index];

  const show = useCallback(
    async (next: GlossItem[]) => {
      setItems(next);
      const planned = await plan(next, await openLexicon(language));
      setSteps(planned);
      setIndex(planned.length ? 0 : -1);
    },
    [language]
  );
  const translate = useCallback(
    async (sentence: string) => {
      const lexicon = await openLexicon(language);
      await show(textToGlosses(sentence, language, lexicon.glosses.filter((gloss) => gloss.length > 1)));
    },
    [language, show]
  );

  useEffect(() => {
    if (!step) return;
    const canvas = canvasRef.current;
    clearCanvas(canvas);
    const advance = () => setIndex((i) => (i + 1 < steps.length ? i + 1 : -1));
    if (!step.clip) {
      const timer = window.setTimeout(advance, CARD_MS);
      return () => window.clearTimeout(timer);
    }
    const { frames } = step.clip;
    const startedAt = performance.now();
    const lengthMs = frames[frames.length - 1].timestampMs - frames[0].timestampMs;
    let animation = 0;
    const draw = () => {
      const elapsed = performance.now() - startedAt;
      if (elapsed > lengthMs + GAP_MS) return advance();
      const frame = frames.findLast((f) => f.timestampMs - frames[0].timestampMs <= elapsed) ?? frames[0];
      if (canvas) drawFrame(canvas, frame);
      animation = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(animation);
  }, [step, steps.length]);

  useEffect(() => () => recognitionRef.current?.stop(), []);

  const listen = () => {
    if (listening) return recognitionRef.current?.stop();
    const { SpeechRecognition, webkitSpeechRecognition } = window as RecognitionWindow;
    const Recognizer = SpeechRecognition ?? webkitSpeechRecognition;
    if (!Recognizer) return setNote("Voice input is not available in this browser. Type instead.");
    const recognition = new Recognizer();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.onresult = ({ results }) => {
      const spoken = results[0]?.[0]?.transcript ?? "";
      setText(spoken);
      void translate(spoken);
    };
    recognition.onerror = () => setNote("Voice input failed. Type instead.");
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setNote(null);
    setListening(true);
    recognition.start();
  };

  const reorder = async () => {
    const { items: ordered, source, reason } = await orderGlosses(items, language);
    setNote(source === "gemini" ? "Order suggested by an online model. Not checked by a signer." : `${reason}. Order unchanged.`);
    await show(ordered);
  };

  const missing = steps.filter(({ clip }) => !clip).length;
  return (
    <section className={CARD}>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <Hand className="h-4 w-4 text-cyan-400" /> English to sign
      </h2>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void translate(text);
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={120}
          placeholder="Type a reply"
          aria-label="Reply to show in sign"
          className={FIELD}
        />
        <button type="button" onClick={listen} className={SECONDARY} aria-label={listening ? "Stop listening" : "Speak a reply"}>
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button type="submit" className={PRIMARY} disabled={!text.trim()}>
          <Play className="h-4 w-4" /> Sign
        </button>
      </form>
      <p className="mt-1.5 text-[11px] text-zinc-500">
        Voice input may use your browser&apos;s cloud speech service. Typing stays on this device.
      </p>

      <div className="relative mt-3 aspect-[4/3] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
        <canvas ref={canvasRef} className={`h-full w-full object-contain ${step?.clip ? "" : "invisible"}`} />
        {!step?.clip && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            <span className="font-mono text-6xl font-bold text-zinc-300">{step?.caption}</span>
            {step && (
              <span className="rounded border border-amber-400/40 px-2 py-0.5 text-[11px] text-amber-300">
                Reference clip missing — schematic preview
              </span>
            )}
            <span className="text-xs text-zinc-500">
              {step
                ? "This shows which letter to spell, not how the hand looks"
                : steps.length
                  ? "Done"
                  : "Plays real recordings of signers. Nothing is generated."}
            </span>
          </div>
        )}
        {step?.clip && (
          <span className="absolute inset-x-2 bottom-2 flex justify-between font-mono text-xs text-zinc-300">
            <strong className="text-cyan-300">{step.caption}</strong>
            {step.clip.origin === "yours" ? "Recorded in this browser" : "Reference recording"}
          </span>
        )}
      </div>

      {steps.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {steps.map(({ caption, clip }, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIndex(i)}
              className={`rounded-md border px-1.5 py-0.5 font-mono text-[11px] ${
                i === index ? "border-cyan-400 text-cyan-300" : clip ? "border-zinc-700 text-zinc-200" : "border-zinc-800 text-zinc-500"
              }`}
            >
              {caption}
            </button>
          ))}
          <button type="button" onClick={() => setIndex(0)} className="px-1.5 text-[11px] text-cyan-400">Replay</button>
          {items.length > 1 && (
            <button type="button" onClick={reorder} className="inline-flex items-center gap-1 px-1.5 text-[11px] text-cyan-400">
              <Shuffle className="h-3 w-3" /> Suggest sign order online (free tier — demo text only)
            </button>
          )}
        </div>
      )}
      {(note || missing > 0) && (
        <p role="status" className="mt-2 text-[11px] text-zinc-400">
          {note ?? `${missing} of ${steps.length} have no recording yet. Add some in Dataset.`}
        </p>
      )}
    </section>
  );
}
