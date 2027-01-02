import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { problem, rateLimited, readJson } from "@/lib/server";
import { Refusal } from "./service";

export const SESSION_COOKIE = "gesturely-contributor";

/** Private answers must not be kept by browsers, proxies or the offline cache. */
const PRIVATE = { "Cache-Control": "private, no-store" };
export const answer = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: PRIVATE });

/** Runs a route. Refusals become their message; anything else is logged by kind only and hidden. */
export async function guarded(route: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    const refusal = error instanceof Refusal ? error : null;
    if (!refusal) {
      const { name = "Error", code = "" } = (error ?? {}) as { name?: string; code?: string };
      console.error(`${route}: failed (${name} ${code})`);
    }
    const response = problem(refusal?.status ?? 503, refusal?.message ?? "The server could not finish this. Try again in a minute.");
    response.headers.set("Cache-Control", PRIVATE["Cache-Control"]);
    return response;
  }
}

/** Other sites must not be able to send requests with this browser's cookies. */
export function sameSite(request: Request): void {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || (origin && URL.parse(origin)?.host !== host)) throw new Refusal(403, "This request came from another site.");
}

export function limit(request: Request, route: string, perMinute: number): void {
  if (rateLimited(request, route, perMinute)) throw new Refusal(429, "Too many requests. Try again in a minute.");
}

/** A checked JSON body from this site */
export async function body<T extends z.ZodType>(request: Request, schema: T, maxBytes = 8_000): Promise<z.output<T>> {
  sameSite(request);
  const read = await readJson(request, maxBytes);
  if ("response" in read) throw new Refusal(read.response.status, ((await read.response.json()) as { error: string }).error);
  const parsed = schema.safeParse(read.data);
  if (!parsed.success) throw new Refusal(400, `Not valid: ${parsed.error.issues[0].path.join(".") || "request"}`);
  return parsed.data;
}

export function uuid(text: string): string {
  if (!z.uuid().safeParse(text).success) throw new Refusal(404, "Not found.");
  return text;
}

export function cookie(request: Request, name: string): string | undefined {
  return request.headers.get("cookie")?.split("; ").find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
}
