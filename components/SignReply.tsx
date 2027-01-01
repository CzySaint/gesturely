"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Mic, MicOff, Play } from "lucide-react";
import { clearCanvas, drawFrame } from "@/lib/drawing";
import { openLexicon, type Clip, type Lexicon } from "@/lib/lexicon";
import type { Language } from "@/lib/normalizeLandmarks";
import { orderGlosses } from "@/lib/translate";
import { textToGlosses, type GlossItem } from "@/lib/vocabulary";
import { Badge } from "./ui/Badge";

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
  const [ordering, setOrdering] = useState(false);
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
      setNote(null);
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
    if (!Recognizer) return setNote("This browser has no voice input. Type instead.");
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
    setOrdering(true);
    const { items: ordered, source, reason } = await orderGlosses(items, language);
    setOrdering(false);
    setNote(source === "gemini" ? "Order suggested by an online model. No signer has checked it." : `${reason}. Order unchanged.`);
    await show(ordered);
  };

  const missing = steps.filter(({ clip }) => !clip).length;
  return (
    <div>
      <form
        className="flex gap-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void translate(text);
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={120}
          name="reply"
          autoComplete="off"
          placeholder="Thank you, see you tomorrow…"
          aria-label="Reply to show in sign"
          className="field min-w-0 flex-1"
        />
        <button type="button" onClick={listen} className="key" aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak a reply"}>
          {listening ? <MicOff aria-hidden /> : <Mic aria-hidden />}
        </button>
        <button type="submit" className="key" disabled={!text.trim()}><Play aria-hidden /> Sign</button>
      </form>
      <p className="mt-2 text-sm text-soft">
        Typing stays on this device. Voice input may use your browser’s cloud speech service.
      </p>

      <div className="optic relative mt-3 aspect-[4/3] overflow-hidden rounded-[6px]">
        <canvas ref={canvasRef} aria-hidden className={`h-full w-full object-contain ${step?.clip ? "" : "invisible"}`} />
        {!step?.clip && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            {step ? (
              <>
                <span className="text-7xl font-bold">{step.caption}</span>
                <Badge tone="caution" icon="untrained">No recording of this letter yet</Badge>
                <span className="text-sm text-soft">This shows which letter to spell, not how the hand looks</span>
              </>
            ) : (
              <span className="text-soft">{steps.length ? "Done" : "Plays real recordings of signers. Nothing is generated."}</span>
            )}
          </div>
        )}
        {step?.clip && (
          <span className="absolute inset-x-3 bottom-2 flex items-baseline justify-between gap-3 text-sm">
            <strong className="text-xl text-key">{step.caption}</strong>
            {step.clip.origin === "yours" ? "Recorded in this browser" : "Reference recording"}
          </span>
        )}
      </div>

      {steps.length > 0 && (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {steps.map(({ caption, clip }, i) => (
              <button
                key={i}
                type="button"
                aria-current={i === index ? "step" : undefined}
                aria-label={`Play ${caption}${clip ? "" : ", no recording"}`}
                onClick={() => setIndex(i)}
                className={`min-h-9 min-w-9 rounded-[4px] border-[1.5px] px-2 text-sm font-semibold ${
                  i === index ? "border-ink bg-ink text-canvas" : clip ? "border-line bg-field" : "border-dashed border-line text-soft"
                }`}
              >
                {caption}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setIndex(0)} className="key">Play again</button>
            {items.length > 1 && (
              <button type="button" onClick={reorder} disabled={ordering} className="key">
                {ordering ? "Asking Gemini…" : "Suggest sign order online"}
              </button>
            )}
          </div>
        </>
      )}
      {(note || missing > 0) && (
        <p role="status" className="mt-2 text-sm text-soft">
          {note ?? `${missing} of ${steps.length} have no recording yet. Record some under Record.`}
        </p>
      )}
    </div>
  );
}
