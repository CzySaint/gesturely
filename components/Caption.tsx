"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Delete, Space, Trash2, Volume2 } from "lucide-react";
import { toText, toWords, type Token } from "@/lib/composer";
import { logEvent } from "@/lib/eventLog";
import { formatBytes } from "@/lib/format";
import { useHealth } from "@/lib/health";
import type { Language } from "@/lib/normalizeLandmarks";
import { blockOutbound } from "@/lib/outbound";
import { isPublic, polishSentence, TRANSLATE_LIMIT_MS } from "@/lib/translate";
import type { TranslateResponse } from "@/lib/translateContract";
import { enableNeuralVoice, neuralVoiceSize, speak, type VoiceEngine } from "@/lib/tts";
import { Badge } from "./ui/Badge";
import { Skeleton } from "./ui/Skeleton";

interface CaptionOptions {
  tokens: Token[];
  setTokens: Dispatch<SetStateAction<Token[]>>;
  language: Language;
  /** Text comes from the scripted demo, not from signing */
  demo: boolean;
  onClear?: () => void;
}

/** The sentence being signed, and everything that can be done with it. */
export function useCaption({ tokens, setTokens, language, demo, onClear }: CaptionOptions) {
  const check = useHealth();
  const [polished, setPolished] = useState<TranslateResponse | null>(null);
  const [waitedS, setWaitedS] = useState<number | null>(null);
  const [engine, setEngine] = useState<VoiceEngine>("device");
  const [note, setNote] = useState<string | null>(null);
  const [neural, setNeural] = useState<"off" | "loading" | "ready">("off");
  const text = toText(tokens);
  const words = toWords(tokens);
  /** Increases whenever the answer on its way is no longer wanted */
  const request = useRef(0);

  const stopWaiting = () => {
    request.current += 1;
    setWaitedS(null);
  };
  // A polished sentence only describes the signs it was made from.
  useEffect(() => {
    request.current += 1;
    setWaitedS(null);
    setPolished(null);
  }, [text]);
  const waiting = waitedS !== null;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setWaitedS((s) => (s === null ? null : s + 1)), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const polish = async () => {
    const mine = ++request.current;
    setWaitedS(0);
    const answer = await polishSentence(words, language);
    if (mine !== request.current) return;
    setWaitedS(null);
    setPolished(answer);
  };

  const sentence = polished?.sentence ?? text;
  const say = async () => {
    // Spelled names, taught signs and health words must not reach the free tier.
    const keepLocal = engine === "cloud" && !isPublic(words, sentence, language);
    if (keepLocal) {
      const reason = "Spelled, taught or health words stay on this device";
      blockOutbound("/api/tts", reason);
      logEvent("privacy", `Cloud voice blocked: ${reason}`);
    }
    if (engine === "neural") setNote("Making the speech…");
    const used = await speak(sentence, keepLocal ? "device" : engine);
    if (keepLocal && used) setNote("Blocked by the privacy gate: this sentence may hold private words, so the device voice was used.");
    else if (!used) setNote("This browser has no voice.");
    else if (used !== engine) setNote("That voice was unavailable, so the device voice was used.");
    else setNote(null);
  };

  const chooseNeural = async () => {
    if (neural === "ready") return setEngine("neural");
    setNeural("loading");
    try {
      await enableNeuralVoice((loaded, total) => setNote(`Downloading the voice: ${formatBytes(loaded)} of ${formatBytes(total)}`));
      setNeural("ready");
      setEngine("neural");
      setNote("Neural voice ready. Speech is made on this device.");
    } catch {
      setNeural("off");
      setNote("The neural voice could not be loaded. The device voice still works.");
    }
  };

  return {
    text, words, sentence, polished, demo, waitedS, stopWaiting, polish, say, check, engine, setEngine, neural, chooseNeural, note,
    count: tokens.length,
    addSpace: () => setTokens((t) => [...t, { kind: "space" }]),
    back: () => setTokens((t) => t.slice(0, -1)),
    clear: () => {
      setTokens([]);
      onClear?.();
    },
  };
}
export type CaptionState = ReturnType<typeof useCaption>;

function SourceBadge({ caption }: { caption: CaptionState }) {
  const { demo, polished, waitedS } = caption;
  if (demo) return <Badge tone="caution" icon="simulated">Simulated</Badge>;
  if (waitedS !== null) return <Badge tone="off" icon="busy">Asking Gemini</Badge>;
  if (polished?.source === "gemini") return <Badge tone="ready" icon="ok">Gemini, free tier</Badge>;
  return <Badge tone="off" icon="ok">Word list, on this device</Badge>;
}

/** Real progress of the letter being held, then one sweep when it is added. */
function CommitBar({ hold, count }: { hold: number; count: number }) {
  return (
    <div aria-hidden className="relative h-1 bg-hair">
      <div className="absolute inset-0 origin-left bg-white" style={{ transform: `scaleX(${hold})` }} />
      {count > 0 && <div key={count} className="commit-sweep absolute inset-0 bg-key" />}
    </div>
  );
}

/** What was signed, in the largest text on the page. */
export function CaptionBand({ caption, hold = 0, className = "" }: { caption: CaptionState; hold?: number; className?: string }) {
  const { sentence, polished, waitedS, count, demo } = caption;
  const box = useRef<HTMLDivElement | null>(null);
  // The newest words matter most, so a long caption stays scrolled to its end.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [sentence]);
  const left = waitedS === null ? 0 : Math.max(0, TRANSLATE_LIMIT_MS / 1000 - waitedS);
  return (
    <section aria-label="Caption" className={`optic rounded-[6px] ${className}`}>
      <CommitBar hold={hold} count={demo ? 0 : count} />
      <div className="px-4 pb-4 pt-2.5 sm:px-6">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-4">
          <SourceBadge caption={caption} />
          {waitedS !== null && (
            <span className="flex items-center gap-3 text-sm text-soft">
              {waitedS >= 3 ? `Slow today. Word list in ${left} s` : `Waiting ${waitedS} s`}
              <button type="button" className="link text-ink" onClick={caption.stopWaiting}>Use the word list now</button>
            </span>
          )}
        </div>
        <div ref={box} className="mt-1 max-h-[3.6em] min-h-[1.25em] overflow-y-auto text-[clamp(1.75rem,1.1rem+2.6vw,3.25rem)]">
          <p aria-live="polite" className={`caption ${sentence ? "!text-[1em]" : "!text-[0.62em] !font-normal !leading-[1.9] !text-soft"}`}>
            {sentence || "Captions appear here"}
          </p>
        </div>
        {waitedS !== null && <Skeleton className="mt-2 h-2 w-2/3" />}
        {polished?.source === "offline-fallback" && (
          <p role="status" className="mt-1 text-sm text-caution">{polished.reason}. Showing the plain word list.</p>
        )}
      </div>
    </section>
  );
}

export function SpeakKey({ caption, className = "" }: { caption: CaptionState; className?: string }) {
  return (
    <button type="button" className={`key ${className}`} onClick={caption.say} disabled={!caption.text.trim()}>
      <Volume2 aria-hidden /> Speak
    </button>
  );
}

/** Corrections to the caption. */
export function CaptionKeys({ caption }: { caption: CaptionState }) {
  const empty = !caption.count;
  return (
    <div className="grid grid-cols-3 gap-2">
      <button type="button" className="key" onClick={caption.addSpace} disabled={empty}><Space aria-hidden /> Space</button>
      <button type="button" className="key" onClick={caption.back} disabled={empty}><Delete aria-hidden /> Back</button>
      <button type="button" className="key key-danger" onClick={caption.clear} disabled={empty}><Trash2 aria-hidden /> Clear</button>
    </div>
  );
}

/** Online polish and the choice of voice. Both are optional. */
export function CaptionExtras({ caption }: { caption: CaptionState }) {
  const { check, demo, waitedS, words, engine, neural, note } = caption;
  const [size, setSize] = useState<number | null>(null);
  const online = check.health?.translate.online ?? false;
  return (
    <details
      className="border-t border-hair pt-3"
      onToggle={() => {
        if (size === null) void neuralVoiceSize().then(setSize);
      }}
    >
      <summary className="min-h-8 font-semibold">Sentence polish and voices</summary>
      <div className="mt-3 space-y-5 text-sm">
        <div>
          <button type="button" className="key" onClick={caption.polish} disabled={!online || demo || waitedS !== null || !words.length}>
            Polish online
          </button>
          <p className="mt-2 leading-relaxed text-soft">
            {check.status === "checking"
              ? "Checking whether this server has an online model…"
              : check.status === "unreachable"
                ? "The server cannot be reached. The word list on this device always works. "
                : online
                  ? "Sends common sign names and confidences to Google’s free tier, which may use them to improve its products. Spelled words, taught signs and health words stay on this device. Use it for demos, not private conversations."
                  : "No online model is set up on this server. The word list on this device always works."}
            {check.status === "unreachable" && <button type="button" className="link text-ink" onClick={check.retry}>Check again</button>}
          </p>
        </div>
        <div>
          <p className="mb-2 font-semibold">Voice</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="key" aria-pressed={engine === "device"} onClick={() => caption.setEngine("device")}>Device voice</button>
            <button type="button" className="key" aria-pressed={engine === "neural"} disabled={neural === "loading"} onClick={caption.chooseNeural}>
              Neural voice, on this device{neural === "off" && size ? ` (${formatBytes(size)} download)` : ""}
            </button>
            {check.health?.tts.online && (
              <button type="button" className="key" aria-pressed={engine === "cloud"} onClick={() => caption.setEngine("cloud")}>Cloud voice, demo text only</button>
            )}
          </div>
        </div>
      </div>
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
    </details>
  );
}
