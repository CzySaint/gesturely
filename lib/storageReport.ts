import config from "../config/landmark-config.json";
import { assetCached, trackerModelUrls } from "./assets";
import { listSigns, listTakes } from "./db";
import { comparable, GEOMETRIC_DESCRIPTOR, type TaughtSign } from "./fewShot";
import type { Take } from "./take";

/** Whether the background worker that makes pages open offline is running here. */
export type OfflineWorker = "active" | "starting" | "unsupported" | "not used in development" | "not installed";

export interface StorageReport {
  worker: OfflineWorker;
  /** Files saved by this site. null if the browser blocks Cache Storage. */
  files: { count: number; bytes: number } | null;
  offline: { name: string; saved: boolean }[];
  signs: { total: number; older: number; unusable: number } | null;
  takes: { total: number; older: number } | null;
}

/** `older`: still recognized. `unusable`: made by a version whose numbers cannot be compared. */
export function countSigns(signs: Pick<TaughtSign, "descriptor">[]) {
  const geometric = signs.filter(({ descriptor }) => !descriptor.startsWith("embedding/"));
  const old = geometric.filter(({ descriptor }) => descriptor !== GEOMETRIC_DESCRIPTOR);
  const unusable = old.filter(({ descriptor }) => !comparable(descriptor, GEOMETRIC_DESCRIPTOR)).length;
  return { total: signs.length, older: old.length - unusable, unusable };
}

export const countTakes = (takes: Pick<Take, "normalizerVersion">[]) => ({
  total: takes.length,
  older: takes.filter(({ normalizerVersion }) => normalizerVersion !== config.normalizerVersion).length,
});

async function readWorker(): Promise<OfflineWorker> {
  if (process.env.NODE_ENV !== "production") return "not used in development";
  if (!("serviceWorker" in navigator)) return "unsupported";
  const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (registration?.active) return "active";
  return registration?.installing || registration?.waiting ? "starting" : "not installed";
}

async function readFiles(): Promise<StorageReport["files"]> {
  if (typeof caches === "undefined") return null;
  try {
    const names = (await caches.keys()).filter((name) => name.startsWith("gesturely-"));
    const sizes = await Promise.all(
      names.map(async (name) => {
        const cache = await caches.open(name);
        return Promise.all((await cache.matchAll()).map(async (response) => (await response.blob()).size));
      })
    );
    const all = sizes.flat();
    return { count: all.length, bytes: all.reduce((sum, size) => sum + size, 0) };
  } catch {
    return null;
  }
}

const pageSaved = async () =>
  typeof caches !== "undefined" && Boolean(await caches.match("/live", { ignoreVary: true }).catch(() => undefined));
const runtimeSaved = () =>
  assetCached([new URL("/vendor/mediapipe/vision_wasm_internal.wasm", location.origin).href]);

export async function readStorage(): Promise<StorageReport> {
  const [worker, files, page, runtime, hand, body, signs, takes] = await Promise.all([
    readWorker(),
    readFiles(),
    pageSaved(),
    runtimeSaved(),
    assetCached(trackerModelUrls("letters")),
    assetCached(trackerModelUrls("words")),
    listSigns().then(countSigns, () => null),
    listTakes().then(countTakes, () => null),
  ]);
  return {
    worker,
    files,
    offline: [
      { name: "Live page", saved: page },
      { name: "Tracking engine", saved: runtime },
      { name: "Hand tracker", saved: hand },
      { name: "Full-body tracker", saved: body },
    ],
    signs,
    takes,
  };
}

/** True once the app can read signs with no connection, as far as its files go. */
export const readyOffline = ({ worker, offline }: StorageReport) =>
  worker === "active" && offline.slice(0, 3).every(({ saved }) => saved);
