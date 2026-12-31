import { NextResponse } from "next/server";

export const LLM_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
export const TTS_MODEL = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";
export const hasGemini = () => Boolean(process.env.GEMINI_API_KEY);

const WINDOW_MS = 60_000;
const MAX_TRACKED = 5_000;
const hits = new Map<string, { count: number; resetAt: number }>();

/**
 * Counts requests per address in memory. Each serverless instance counts separately, so
 * this limits accidents and casual abuse; it is not a hard quota.
 */
export function rateLimited(request: Request, route: string, perMinute: number, now = Date.now()): boolean {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const key = `${route}:${address}`;
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.delete(key);
    // A Map keeps insertion order, so the first entry is the oldest.
    if (hits.size >= MAX_TRACKED) hits.delete(hits.keys().next().value as string);
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > perMinute;
}

export const trackedAddresses = () => hits.size;

/** Logs only the kind of failure. Error messages can repeat the request, so they are left out. */
export function logUpstream(route: string, error: unknown): void {
  const { name = "Error", status = "no status" } = (error ?? {}) as { name?: string; status?: number | string };
  console.error(`${route}: Gemini request failed (${name}, ${status})`);
}

export const problem = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Reads a small JSON body, or returns the error response to send. */
export async function readJson(request: Request, maxBytes: number): Promise<{ data: unknown } | { response: NextResponse }> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return { response: problem(415, "Send JSON") };
  }
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) {
    return { response: problem(413, "Request is too large") };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    return { response: problem(413, "Request is too large") };
  }
  try {
    return { data: JSON.parse(text) };
  } catch {
    return { response: problem(400, "Body is not valid JSON") };
  }
}
