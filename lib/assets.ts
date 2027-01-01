import type { StageName } from "./tracking";

/**
 * Files in this cache are never checked for a newer version, so the name carries the versions of
 * the two runtimes in public/vendor. Keep public/sw.js the same. A test compares both with package.json.
 */
export const ASSET_CACHE = "gesturely-assets-mediapipe-1.4.0-onnx-1.31.1";

/** Reference sign clips and their manifest: this site, plus the mirror if configured. */
export function lexiconUrls(file: string): string[] {
  return ASSET_BASE ? [`${ASSET_BASE}/lexicon/${file}`, `/lexicon/${file}`] : [`/lexicon/${file}`];
}

/** Optional mirror for large files, e.g. a public Cloudflare R2 bucket. */
const ASSET_BASE = (process.env.NEXT_PUBLIC_ASSET_BASE_URL ?? "").replace(/\/$/, "");

const MEDIAPIPE_MODELS =
  "https://storage.googleapis.com/mediapipe-models";
const TRACKER_MODELS: Record<StageName, { file: string; cdn: string }> = {
  letters: {
    file: "hand_landmarker.task",
    cdn: `${MEDIAPIPE_MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
  },
  words: {
    file: "holistic_landmarker.task",
    cdn: `${MEDIAPIPE_MODELS}/holistic_landmarker/holistic_landmarker/float16/1/holistic_landmarker.task`,
  },
};

/** URLs to try in order: the mirror if configured, then Google's CDN. */
export function trackerModelUrls(stage: StageName): string[] {
  const { file, cdn } = TRACKER_MODELS[stage];
  return ASSET_BASE ? [`${ASSET_BASE}/mediapipe/${file}`, cdn] : [cdn];
}

/** URLs for a trained Gesturely model file: the mirror if configured, then this site. */
export function recognizerUrls(file: string): string[] {
  return ASSET_BASE ? [`${ASSET_BASE}/models/${file}`, `/models/${file}`] : [`/models/${file}`];
}

export async function assetCached(urls: string[]): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  const cache = await caches.open(ASSET_CACHE).catch(() => null);
  const hits = await Promise.all(urls.map((url) => cache?.match(url)));
  return hits.some(Boolean);
}

export type ProgressCallback = (loadedBytes: number, totalBytes: number) => void;

/**
 * Downloads the first URL that works, reporting progress, and keeps it in Cache Storage
 * so later visits and offline use skip the network.
 */
export async function fetchAsset(
  urls: string[],
  onProgress?: ProgressCallback
): Promise<Uint8Array<ArrayBuffer>> {
  const cache = typeof caches === "undefined" ? null : await caches.open(ASSET_CACHE).catch(() => null);
  for (const url of urls) {
    const hit = await cache?.match(url);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
  }

  let lastError: unknown = new Error("No asset URL given");
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (!response.ok || !response.body) throw new Error(`${url} returned ${response.status}`);
      const bytes = await readWithProgress(response, onProgress);
      // Storage can be full or blocked; the download itself still succeeded.
      await cache?.put(url, new Response(bytes)).catch(() => {});
      return bytes;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function readWithProgress(response: Response, onProgress?: ProgressCallback) {
  // For a compressed file the header gives the smaller, compressed size.
  const total = response.headers.get("content-encoding") ? 0 : Number(response.headers.get("content-length") ?? 0);
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  const reader = response.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(loaded, total);
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
