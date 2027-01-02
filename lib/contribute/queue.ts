import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { UploadRequest } from "./contract";
import type { RecordedClip } from "./useClipRecorder";

/** A kept clip that waits in this browser until the server has it. */
export interface QueuedClip {
  id: string;
  request: UploadRequest;
  video: Blob;
  landmarks: Blob;
  addedAt: number;
}

interface QueueDB extends DBSchema {
  clips: { key: string; value: QueuedClip };
}
let database: Promise<IDBPDatabase<QueueDB>> | null = null;
function db() {
  database ??= openDB<QueueDB>("gesturely-contribute", 1, {
    upgrade: (upgrading) => void upgrading.createObjectStore("clips", { keyPath: "id" }),
  }).catch((error) => {
    database = null;
    throw error;
  });
  return database;
}
export const queuedClips = async () => (await (await db()).getAll("clips")).sort((a, b) => a.addedAt - b.addedAt);
export const queueClip = async (clip: QueuedClip) => void (await (await db()).put("clips", clip));
export const unqueueClip = async (id: string) => (await db()).delete("clips", id);
export const clearQueue = async () => (await db()).clear("clips");

export function toQueued({ prompt, language, video, clip, durationMs, flags }: RecordedClip): QueuedClip {
  const landmarks = new Blob([JSON.stringify(clip)], { type: "application/json" });
  const id = crypto.randomUUID();
  return {
    id, video, landmarks, addedAt: Date.now(),
    request: {
      id, language, category: prompt.category, label: prompt.label, frameCount: clip.frameCount, durationMs, qualityFlags: flags,
      video: { type: video.type as UploadRequest["video"]["type"], bytes: video.size }, landmarks: { bytes: landmarks.size },
    },
  };
}

/** `retry`: worth trying again later. Otherwise this clip can never be accepted. */
export class UploadError extends Error {
  constructor(message: string, readonly retry: boolean, readonly status = 0) {
    super(message);
  }
}

const OFFLINE = "No connection. The clip is kept in this browser and sent later.";
/** Answers that are about this clip, not about the moment */
const FINAL = new Set([400, 404, 413, 422]);

async function post(url: string, data?: unknown) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST", body: data === undefined ? undefined : JSON.stringify(data),
      headers: data === undefined ? {} : { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new UploadError(OFFLINE, true);
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new UploadError(answer.error ?? "The server could not take the clip.", !FINAL.has(response.status), response.status);
  return answer;
}

/** XMLHttpRequest, because fetch cannot report how much was sent. */
function put(url: string, headers: Record<string, string>, file: Blob, onSent: (bytes: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.timeout = 5 * 60_000;
    request.upload.onprogress = ({ loaded }) => onSent(loaded);
    request.onerror = request.ontimeout = () => reject(new UploadError(OFFLINE, true));
    request.onload = () => {
      // 412: an earlier try already stored this very file, and its answer got lost.
      if (request.status < 300 || request.status === 412) return resolve();
      reject(new UploadError("The storage did not take the file. It will be tried again.", true, request.status));
    };
    request.send(file);
  });
}

/** Sends one clip: ask for addresses, send both files straight to the storage, then confirm. */
export async function sendClip({ id, request, video, landmarks }: QueuedClip, onProgress: (share: number) => void): Promise<void> {
  const start = await post("/api/contribute/uploads", request);
  if (!start.done) {
    const total = video.size + landmarks.size;
    const sent = { video: 0, landmarks: 0 };
    const report = () => onProgress(Math.min(1, (sent.video + sent.landmarks) / total));
    await Promise.all([
      put(start.video.url, start.video.headers, video, (bytes) => { sent.video = bytes; report(); }),
      put(start.landmarks.url, start.landmarks.headers, landmarks, (bytes) => { sent.landmarks = bytes; report(); }),
    ]);
    await post(`/api/contribute/uploads/${id}`);
  }
}
