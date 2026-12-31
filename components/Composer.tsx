"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Delete, Space, Sparkles, Trash2, Volume2 } from "lucide-react";
import { toText, toWords, type Token } from "@/lib/composer";
import type { Language } from "@/lib/normalizeLandmarks";
import { isPublic, polishSentence } from "@/lib/translate";
import type { TranslateResponse } from "@/lib/translateContract";
import { enableNeuralVoice, neuralVoiceSize, speak, type VoiceEngine } from "@/lib/tts";
import { CARD, DANGER, megabytes, PRIMARY, SECONDARY } from "./ui";

/** Whether the server has online services configured. Assumes not until it answers. */
function useOnline(): boolean {
  const [online, setOnline] = useState(false);
  useEffect(() => {
    fetch("/api/health")
      .then((response) => response.json())
      .then((health) => setOnline(Boolean(health.translate?.online)))
      .catch(() => {});
  }, []);
  return online;
}

export function Composer({
  tokens,
  setTokens,
  language,
  demo,
  onClear,
}: {
  tokens: Token[];
  setTokens: Dispatch<SetStateAction<Token[]>>;
  language: Language;
  /** Text comes from the scripted demo, not from signing */
  demo: boolean;
  onClear?: () => void;
}) {
  const online = useOnline();
  const [polished, setPolished] = useState<TranslateResponse | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [engine, setEngine] = useState<VoiceEngine>("device");
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [neuralReady, setNeuralReady] = useState(false);
  const [neuralSize, setNeuralSize] = useState<number | null>(null);
  const text = toText(tokens);
  const words = toWords(tokens);

  // A polished sentence only describes the signs it was made from.
  useEffect(() => setPolished(null), [text]);

  const polish = async () => {
    setPolishing(true);
    const answer = await polishSentence(words, language);
    setPolishing(false);
    setPolished(answer);
  };

  const say = async () => {
    // Spelled names, taught signs and health words must not reach the free tier.
    const keepLocal = engine === "cloud" && !isPublic(words, language);
    if (engine === "neural") setVoiceNote("Preparing speech...");
    const used = await speak(polished?.sentence ?? text, keepLocal ? "device" : engine);
    if (keepLocal && used) setVoiceNote("This sentence has private words, so the device voice was used.");
    else if (!used) setVoiceNote("This browser has no voice available.");
    else if (used !== engine) setVoiceNote("That voice was unavailable, so the device voice was used.");
    else setVoiceNote(null);
  };

  const enableNeural = async () => {
    if (neuralReady) return setEngine("neural");
    try {
      await enableNeuralVoice((loaded, total) =>
        setVoiceNote(`Downloading voice: ${megabytes(loaded)} of ${megabytes(total)}`)
      );
      setNeuralReady(true);
      setEngine("neural");
      setVoiceNote("Neural voice ready. Speech is made on this device.");
    } catch {
      setVoiceNote("The neural voice could not be loaded.");
    }
  };

  return (
    <section className={CARD}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-100">Sentence</h2>
        <span className="font-mono text-[11px] text-zinc-400">
          {demo
            ? "Scripted demo text"
            : polished?.source === "gemini"
              ? "Online LLM Polish (Free Tier — demo text only)"
              : "Offline Top-1 Join"}
        </span>
      </div>
      <p
        aria-live="polite"
        className="mt-2 min-h-[64px] break-words rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xl font-semibold text-zinc-50"
      >
        {polished?.sentence ?? text}
        {!text && <span className="text-zinc-600">Signs appear here</span>}
      </p>
      {polished?.source === "offline-fallback" && (
        <p className="mt-1.5 text-[11px] text-zinc-400">{polished.reason}. Showing the plain word list.</p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
        <button type="button" className={SECONDARY} onClick={() => setTokens((t) => [...t, { kind: "space" }])}>
          <Space className="h-4 w-4" /> Space
        </button>
        <button type="button" className={SECONDARY} onClick={() => setTokens((t) => t.slice(0, -1))}>
          <Delete className="h-4 w-4" /> Back
        </button>
        <button
          type="button"
          className={DANGER}
          onClick={() => {
            setTokens([]);
            onClear?.();
          }}
        >
          <Trash2 className="h-4 w-4" /> Clear
        </button>
        <button type="button" className={PRIMARY} onClick={say} disabled={!text.trim()}>
          <Volume2 className="h-4 w-4" /> Speak
        </button>
      </div>

      <details
        className="mt-3 text-xs text-zinc-400"
        onToggle={() => {
          if (neuralSize === null) void neuralVoiceSize().then(setNeuralSize);
        }}
      >
        <summary className="cursor-pointer text-zinc-300">Sentence polish and voice options</summary>
        <div className="mt-2 space-y-3">
          <div>
            <button type="button" className={SECONDARY} onClick={polish} disabled={!online || demo || polishing || !words.length}>
              <Sparkles className="h-4 w-4" />
              {polishing ? "Polishing..." : "Polish online"}
            </button>
            <p className="mt-1.5 leading-relaxed">
              {online
                ? "Sends only common sign names and confidences to Google's free tier, which may use them to improve its products. Spelled words, taught signs and health words stay on this device. Use it for demos, not private conversations."
                : "Not configured on this server (no GEMINI_API_KEY). The offline word list always works."}
            </p>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span>Voice:</span>
              <button type="button" className={engine === "device" ? PRIMARY : SECONDARY} onClick={() => setEngine("device")}>
                Device (default)
              </button>
              <button type="button" className={engine === "neural" ? PRIMARY : SECONDARY} onClick={enableNeural}>
                {neuralReady
                  ? "Neural (on this device)"
                  : `Enable Offline Neural Voice${neuralSize ? ` (${megabytes(neuralSize)} download)` : ""}`}
              </button>
              {online && (
                <button type="button" className={engine === "cloud" ? PRIMARY : SECONDARY} onClick={() => setEngine("cloud")}>
                  Cloud (Gemini free tier — demo text only)
                </button>
              )}
            </div>
            {voiceNote && <p role="status" className="mt-1.5">{voiceNote}</p>}
          </div>
        </div>
      </details>
    </section>
  );
}
