/// <reference lib="webworker" />
// Makes neural speech off the main thread: it takes seconds on older computers and would
// otherwise freeze hand tracking. Kokoro (Apache-2.0) is loaded from a pinned CDN build only
// when someone turns it on, so it adds nothing to the app's own bundle.
import { KOKORO_MODEL, type VoiceReply, type VoiceRequest } from "../lib/voiceProtocol";

const KOKORO_MODULE = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";

interface KokoroVoice {
  generate(text: string, options: { voice: string }): Promise<{ toBlob(): Blob }>;
}
interface KokoroModule {
  KokoroTTS: {
    from_pretrained(
      model: string,
      options: {
        dtype: "q8";
        device: "wasm";
        progress_callback: (info: { status: string; loaded?: number; total?: number }) => void;
      }
    ): Promise<KokoroVoice>;
  };
}

const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (message: VoiceReply) => scope.postMessage(message);
let voice: KokoroVoice | null = null;

async function load(): Promise<void> {
  const { KokoroTTS } = (await import(/* webpackIgnore: true */ KOKORO_MODULE)) as KokoroModule;
  let largest = 0;
  voice = await KokoroTTS.from_pretrained(KOKORO_MODEL, {
    dtype: "q8",
    device: "wasm",
    progress_callback: ({ status, loaded = 0, total = 0 }) => {
      // Several small files download too. Only the weights matter for progress.
      if (status !== "progress" || total < largest) return;
      largest = total;
      reply({ type: "progress", loaded, total });
    },
  });
}

scope.onmessage = async ({ data }: MessageEvent<VoiceRequest>) => {
  try {
    if (data.type === "load") {
      await load();
      reply({ type: "ready" });
    } else if (voice) {
      reply({ type: "audio", id: data.id, audio: (await voice.generate(data.text, { voice: "af_heart" })).toBlob() });
    }
  } catch {
    reply({ type: "failed", id: data.type === "speak" ? data.id : null });
  }
};
