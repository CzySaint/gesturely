"use client";

import { useEffect, useRef, useState } from "react";
import { Hand, Mic, MicOff, Play, Send } from "lucide-react";
import { generateSyntheticHandLandmarks } from "@/lib/demoSigns";
import { drawHandSkeleton } from "@/lib/handTracking";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface SpeechToSignReplyProps {
  compact?: boolean;
  onReplyText?: (text: string) => void;
}

const PRESET_REPLIES = ["HELLO", "WATER", "THANK", "YES"];

export function SpeechToSignReply({ compact = false, onReplyText }: SpeechToSignReplyProps) {
  const [replyInput, setReplyInput] = useState("HELLO");
  const [activePhrase, setActivePhrase] = useState("HELLO");
  const [charIndex, setCharIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  const cleanLetters = activePhrase
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 18);
  const currentLetter = cleanLetters[charIndex] || "H";

  // Advance letter playback when playing
  useEffect(() => {
    if (!isPlaying || cleanLetters.length === 0) return;
    const timer = window.setInterval(() => {
      setCharIndex((prev) => {
        if (prev + 1 >= cleanLetters.length) {
          setIsPlaying(false);
          return 0;
        }
        return prev + 1;
      });
    }, 680);
    return () => window.clearInterval(timer);
  }, [isPlaying, cleanLetters]);

  // Animate synthetic sign skeleton for the active reply letter
  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const pts = generateSyntheticHandLandmarks(currentLetter, performance.now() / 1000, {
            x: 0.5,
            y: 0.58,
          });
          drawHandSkeleton(ctx, [pts], canvas.width, canvas.height, {
            lineColor: "rgba(34, 211, 238, 0.9)",
            wristColor: "#34d399",
          });
        }
      }
      rafId = window.requestAnimationFrame(render);
    };
    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [currentLetter]);

  const triggerSignPlayback = (text: string) => {
    const cleaned = text.trim().toUpperCase() || "HELLO";
    setReplyInput(cleaned);
    setActivePhrase(cleaned);
    setCharIndex(0);
    setIsPlaying(true);
    onReplyText?.(cleaned);
  };

  const toggleVoiceInput = () => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!Recognition) {
      setMicNote("SpeechRecognition unavailable in this browser — type a reply below.");
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    try {
      const recognition = new Recognition();
      recognition.lang = "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const spoken = event.results[0]?.[0]?.transcript ?? "";
        if (spoken) {
          setMicNote(null);
          triggerSignPlayback(spoken);
        }
      };
      recognition.onerror = () => {
        setIsListening(false);
        setMicNote("Microphone permission denied or unavailable — use text reply.");
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = recognition;
      setMicNote(null);
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setMicNote("Unable to start voice capture — use text reply.");
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Hand className="h-4 w-4 text-cyan-400" />
          <h3 className="text-xs font-semibold tracking-wide text-zinc-100">
            Speech-to-Sign Reply Demo
          </h3>
        </div>
        <button
          type="button"
          onClick={toggleVoiceInput}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
            isListening
              ? "border-rose-400/60 bg-rose-500/20 text-rose-200"
              : "border-cyan-400/40 bg-cyan-400/10 text-cyan-300 hover:bg-cyan-400/20"
          }`}
        >
          {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          <span>
            {isListening ? "Listening..." : speechSupported ? "Speak Reply" : "Voice / Text"}
          </span>
        </button>
      </div>

      {micNote && <p className="mt-1.5 text-[11px] text-amber-300">{micNote}</p>}

      <div className={`mt-3 grid gap-3 ${compact ? "grid-cols-[88px_1fr]" : "grid-cols-[112px_1fr]"}`}>
        <div className="relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
          <canvas
            ref={canvasRef}
            width={160}
            height={140}
            className="h-full w-full object-contain"
          />
          <span className="absolute bottom-1 right-1.5 rounded bg-zinc-900/90 px-1.5 py-0.5 font-mono text-xs font-bold text-cyan-300">
            {currentLetter}
          </span>
        </div>

        <div className="flex flex-col justify-between gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              triggerSignPlayback(replyInput);
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={replyInput}
              onChange={(e) => setReplyInput(e.target.value)}
              placeholder="Type reply to sign..."
              aria-label="Speech-to-Sign text reply"
              className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/60 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-400 px-2.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300"
              title="Play sign sequence"
            >
              {isPlaying ? <Play className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Sign</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_REPLIES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => triggerSignPlayback(preset)}
                className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-cyan-400/40 hover:text-cyan-300"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1 font-mono text-[11px]">
            {(cleanLetters || "HELLO").split("").map((ch, idx) => (
              <button
                key={`${ch}-${idx}`}
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCharIndex(idx);
                }}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  idx === charIndex
                    ? "bg-cyan-400 text-zinc-950 font-bold"
                    : "bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {ch}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
