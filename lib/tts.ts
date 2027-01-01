import { logEvent } from "./eventLog";
import { startOutbound } from "./outbound";
import { KOKORO_MODEL, type VoiceReply, type VoiceRequest } from "./voiceProtocol";

export type VoiceEngine = "device" | "neural" | "cloud";

const KOKORO_WEIGHTS = `https://huggingface.co/${KOKORO_MODEL}/resolve/main/onnx/model_quantized.onnx`;

let voiceWorker: Worker | null = null;
/** Increases with every request to speak, so speech that is no longer wanted is dropped. */
let turn = 0;
let playing: HTMLAudioElement | null = null;

/** Size of the neural voice download in bytes, or null if it cannot be checked. */
export async function neuralVoiceSize(): Promise<number | null> {
  try {
    const response = await fetch(KOKORO_WEIGHTS, { method: "HEAD" });
    return Number(response.headers.get("content-length")) || null;
  } catch {
    return null;
  }
}

/** Downloads the neural voice and keeps it in a worker. The browser caches the download. */
export function enableNeuralVoice(onProgress: (loaded: number, total: number) => void): Promise<void> {
  if (voiceWorker) return Promise.resolve();
  const worker = new Worker(new URL("../workers/voice.worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    const fail = () => {
      worker.terminate();
      if (voiceWorker === worker) voiceWorker = null;
      reject(new Error("The neural voice could not be loaded"));
    };
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
      if (data.type === "progress") onProgress(data.loaded, data.total);
      else if (data.type === "failed") fail();
      else if (data.type === "ready") {
        voiceWorker = worker;
        resolve();
      }
    };
    send(worker, { type: "load" });
  });
}

const send = (worker: Worker, request: VoiceRequest) => worker.postMessage(request);

function neuralSpeech(worker: Worker, id: number, text: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const listen = ({ data }: MessageEvent<VoiceReply>) => {
      if ((data.type !== "audio" && data.type !== "failed") || data.id !== id) return;
      worker.removeEventListener("message", listen);
      if (data.type === "audio") resolve(data.audio);
      else reject(new Error("The neural voice failed"));
    };
    worker.addEventListener("message", listen);
    send(worker, { type: "speak", id, text });
  });
}

/** Speaks with the chosen engine, falling back to the device voice. Returns the engine used. */
export async function speak(text: string, engine: VoiceEngine = "device"): Promise<VoiceEngine | null> {
  const clean = text.trim();
  if (!clean) return null;
  stopSpeaking();
  const mine = turn;
  try {
    if (engine === "neural" && voiceWorker) {
      const audio = await neuralSpeech(voiceWorker, mine, clean);
      if (mine === turn) await play(audio);
      return "neural";
    }
    if (engine === "cloud") {
      const body = { text: clean };
      const finish = startOutbound("/api/tts", body);
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch((error) => {
        finish("fallback", "The cloud voice could not be reached");
        throw error;
      });
      if (!response.ok) {
        finish("fallback", response.status === 429 ? "Too many requests, wait a minute" : `The cloud voice answered ${response.status}`);
        throw new Error(String(response.status));
      }
      finish("online");
      const audio = await response.blob();
      if (mine === turn) await play(audio);
      return "cloud";
    }
  } catch {
    logEvent("api", `The ${engine} voice failed, so the device voice was used`, "error");
  }
  if (mine !== turn) return engine;
  if (!("speechSynthesis" in window)) return null;
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = "en-US";
  utterance.rate = 0.96;
  window.speechSynthesis.speak(utterance);
  return "device";
}

export function stopSpeaking(): void {
  turn += 1;
  playing?.pause();
  playing = null;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

async function play(audio: Blob): Promise<void> {
  const url = URL.createObjectURL(audio);
  playing = new Audio(url);
  playing.addEventListener("ended", () => URL.revokeObjectURL(url), { once: true });
  await playing.play();
}
