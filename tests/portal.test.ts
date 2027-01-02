import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setReviewer } from "@/db/reviewer.mjs";
import landmarkConfig from "@/config/landmark-config.json";
import { consentSchema, MAX_VIDEO_BYTES, reviewActionSchema, reviewFilterSchema, uploadSchema, type UploadRequest } from "@/lib/contribute/contract";
import { sha256, TERMS_VERSION, termsText } from "@/lib/contribute/terms";
import { createAuth, hiddenAddress } from "@/lib/portal/auth";
import { CLOUD_KEYS, LOCAL_REVIEWER, portalConfig } from "@/lib/portal/config";
import { localDb } from "@/lib/portal/db";
import {
  BUDGET, cleanCode, contributionsOf, decide, exportPage, finishUpload, giveConsent, listSubmissions, newWithdrawalCode,
  openSubmission, Refusal, runDeletions, startExport, startUpload, withdraw, withdrawnFrom,
} from "@/lib/portal/service";
import { LocalStorage, r2Storage } from "@/lib/portal/storage";
import type { RunningPortal } from "@/lib/portal";

let portal: RunningPortal;
let storage: LocalStorage;
let folder: string;
const PASSWORD = "only-for-this-test-run";
const WEBM = Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, ...new Array(60).fill(7));
const shared = globalThis as { gesturelyPortal?: Promise<RunningPortal> };

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "gesturely-test-"));
  const db = await localDb();
  storage = new LocalStorage(folder);
  const auth = createAuth({ pool: db.pool, secret: randomUUID() + randomUUID() });
  await setReviewer(auth.auth, LOCAL_REVIEWER, PASSWORD);
  await setReviewer(auth.auth, "stranger@gesturely.test", PASSWORD);
  portal = { mode: "local", db, storage, auth };
}, 60_000);
afterAll(() => rm(folder, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete shared.gesturelyPortal;
});

const agreed = { review: true, modelTraining: true, crossBorderStorage: true };
async function consent(change: Record<string, unknown> = {}, consents: Record<string, boolean> = {}) {
  return consentSchema.parse({
    adult: true, consents: { ...agreed, ...consents }, termsVersion: TERMS_VERSION, termsSha256: await sha256(termsText()),
    language: "asl", handedness: "right", region: "Nairobi", ...change,
  });
}
const refused = (work: Promise<unknown>, status: number) =>
  expect(work).rejects.toSatisfy((error) => error instanceof Refusal && error.status === status);
const count = async (sql: string, params: unknown[] = []) => Number((await portal.db.query<{ n: number }>(sql, params))[0].n);

function clip(label: string, category = "word", language = "asl") {
  const hand = Array.from({ length: 21 }, (_, i) => [0.5 + i / 100, 0.5, 0]);
  const frames = Array.from({ length: 3 }, (_, i) => ({
    frameIndex: i, timestampMs: i * 33, source: "mediapipe-live", width: 640, height: 480,
    hands: [{ handedness: "Right", score: 0.9, landmarks: hand }], pose: null, face: null,
  }));
  return {
    format: "gesturely-clip-1", schemaVersion: landmarkConfig.schemaVersion, normalizerVersion: landmarkConfig.normalizerVersion,
    appVersion: "test", tracker: "words", language, category, label, source: "mediapipe-live", hasGlove: false, cameraFacing: "user", frameCount: 3, frames,
  };
}
async function send(session: string, { label = "HELP", category = "word", video = WEBM, points = clip(label, category) as unknown } = {}) {
  const data = new TextEncoder().encode(JSON.stringify(points));
  const input = uploadSchema.parse({
    id: randomUUID(), language: "asl", category, label, frameCount: 3, durationMs: 1000, qualityFlags: [],
    video: { type: "video/webm", bytes: WEBM.length }, landmarks: { bytes: data.length },
  });
  await startUpload(portal, session, input);
  await storage.write(`clips/${input.id}/video.webm`, video, "video/webm");
  await storage.write(`clips/${input.id}/landmarks.json`, data, "application/json");
  await finishUpload(portal, session, input.id);
  return input.id;
}
const act = (id: string, action: object) => decide(portal, id, reviewActionSchema.parse(action), "reviewer-1");

describe("consent", () => {
  it("is refused to anyone who does not confirm being 18 or older", async () => {
    const before = await count("select count(*) as n from contributors");
    await refused(giveConsent(portal, await consent({ adult: false }), []), 403);
    await expect(portal.db.query("insert into contributors (age_18_plus, language) values (false, 'asl')")).rejects.toThrow();
    expect(await count("select count(*) as n from contributors")).toBe(before);
  });

  it.each(["review", "modelTraining", "crossBorderStorage"])("needs the separate agreement to %s", async (key) => {
    await refused(giveConsent(portal, await consent({}, { [key]: false }), []), 400);
  });

  it("does not need the optional agreements, and records them as not given", async () => {
    const { contributor } = await giveConsent(portal, await consent(), []);
    const [row] = await portal.db.query("select consent_open_dataset, consent_video_retention, terms_sha256 from consent_records where contributor_id = $1", [contributor]);
    expect(row).toEqual({ consent_open_dataset: false, consent_video_retention: false, terms_sha256: await sha256(termsText()) });
  });

  it("is only valid for the current wording", async () => {
    await refused(giveConsent(portal, await consent({ termsSha256: "0".repeat(64) }), []), 409);
  });

  it("checks invite codes when there are any", async () => {
    await refused(giveConsent(portal, await consent(), ["SPRING"]), 403);
    await expect(giveConsent(portal, await consent({ inviteCode: "SPRING" }), ["SPRING"])).resolves.toBeTruthy();
  });

  it("cannot be changed or deleted in the database, and neither can the log", async () => {
    await giveConsent(portal, await consent(), []);
    for (const sql of [
      "update consent_records set consent_open_dataset = true", "delete from consent_records", "truncate consent_records cascade",
      "update consent_records set withdrawn_at = now(), consent_open_dataset = true", "update audit_log set actor = 'x'", "delete from audit_log", "truncate audit_log",
    ]) await expect(portal.db.query(sql), sql).rejects.toThrow(/append-only/);
  });

  it("stores neither the withdrawal code nor the session, only hashes", async () => {
    const { session, withdrawalCode } = await giveConsent(portal, await consent(), []);
    const dump = JSON.stringify(await Promise.all(["contributors", "consent_records", "contributor_sessions", "audit_log"].map((table) => portal.db.query(`select * from ${table}`))));
    expect(dump).not.toContain(session);
    expect(dump).not.toContain(cleanCode(withdrawalCode));
    expect(withdrawalCode).toMatch(/^GEST(-[0-9A-HJKMNP-TV-Z]{6}){4}$/);
  });
});

describe("uploads", () => {
  const request = (change: object = {}): UploadRequest => ({
    id: randomUUID(), language: "asl", category: "word", label: "HELP", frameCount: 30, durationMs: 1000, qualityFlags: [],
    video: { type: "video/webm", bytes: 1000 }, landmarks: { bytes: 1000 }, ...change,
  });

  it("allows only short, small clips of known types", () => {
    expect(uploadSchema.safeParse(request()).success).toBe(true);
    for (const change of [
      { video: { type: "video/webm", bytes: MAX_VIDEO_BYTES + 1 } }, { video: { type: "image/png", bytes: 10 } }, { video: { type: "video/webm", bytes: 0 } },
      { durationMs: 10_501 }, { frameCount: 0 }, { landmarks: { bytes: 10_000_001 } }, { id: "../secret" }, { name: "someone" },
    ]) expect(uploadSchema.safeParse(request(change)).success, JSON.stringify(change)).toBe(false);
  });

  it("needs consent and a sign from the list", async () => {
    await refused(startUpload(portal, undefined, request()), 401);
    const { session } = await giveConsent(portal, await consent(), []);
    await refused(startUpload(portal, session, request({ label: "JANE DOE" })), 400);
  });

  it("reaches the review queue once both files are there and correct", async () => {
    const { session } = await giveConsent(portal, await consent(), []);
    const input = request();
    await startUpload(portal, session, input);
    await refused(finishUpload(portal, session, input.id), 409);
    const id = await send(session);
    expect((await openSubmission(portal, id, "reviewer-1")).item).toMatchObject({ status: "pending", label: "HELP", hasVideo: true });
    expect((await contributionsOf(portal, session))?.counts).toEqual({ "word:HELP": 1 });
  });

  it.each([
    ["a file that is not a video", { video: new Uint8Array(WEBM.length) }],
    ["a file of another size", { video: WEBM.slice(0, 20) }],
    ["points of another sign", { points: clip("DOCTOR") }],
    ["scripted frames", { points: { ...clip("HELP"), source: "demo" } }],
    ["points with something extra", { points: { ...clip("HELP"), name: "someone" } }],
  ])("refuses and deletes %s", async (_, files) => {
    const { session, contributor } = await giveConsent(portal, await consent(), []);
    await refused(send(session, files), 422);
    const [{ id, status }] = await portal.db.query<{ id: string; status: string }>("select id, status from submissions where contributor_id = $1", [contributor]);
    expect(status).toBe("rejected");
    expect(await storage.head(`clips/${id}/video.webm`)).toBeNull();
    await refused(act(id, { action: "approve" }), 409);
  });

  it("stops before the free storage is used up", async () => {
    const { session } = await giveConsent(portal, await consent(), []);
    const input = request();
    await startUpload(portal, session, input);
    await portal.db.query("update stored_objects set bytes = $2 where key = $1", [`clips/${input.id}/video.webm`, BUDGET.block - 2000]);
    await refused(startUpload(portal, session, request()), 507);
    await portal.db.query("update stored_objects set bytes = 1000 where key = $1", [`clips/${input.id}/video.webm`]);
    await expect(startUpload(portal, session, request())).resolves.toMatchObject({ done: false });
  });

  it("signs the type, the size and a one-time write into R2 addresses", async () => {
    const r2 = r2Storage({ accountId: "acc", bucket: "clips", accessKeyId: "id", secretAccessKey: "hidden-value" });
    const key = `clips/${randomUUID()}/video.webm`;
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const put = new URL((await r2.uploadTarget(key, { bytes: 1234, contentType: "video/webm" })).url);
    const larger = new URL((await r2.uploadTarget(key, { bytes: 9999, contentType: "video/webm" })).url);
    const get = new URL(await r2.downloadUrl(key));
    vi.useRealTimers();
    expect(put.host + put.pathname).toBe(`acc.r2.cloudflarestorage.com/clips/${key}`);
    expect(put.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host;if-none-match");
    expect(put.searchParams.get("X-Amz-Signature")).not.toBe(larger.searchParams.get("X-Amz-Signature"));
    expect(get.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(put.href + get.href).not.toContain("hidden-value");
    await expect(r2.downloadUrl("../other")).rejects.toThrow();
  });

  it("opens local files only with a valid, unexpired address", async () => {
    let now = 0;
    const local = new LocalStorage(folder, () => now);
    const key = `clips/${randomUUID()}/video.webm`;
    const query = new URL((await local.downloadUrl(key)), "http://x").searchParams;
    expect(local.allowed("GET", key, query, null)).toBe(true);
    expect(local.allowed("PUT", key, query, "video/webm")).toBe(false);
    expect(local.allowed("GET", key.replace("webm", "mp4"), query, null)).toBe(false);
    now = 5 * 60_000;
    expect(local.allowed("GET", key, query, null)).toBe(false);
  });
});

describe("review", () => {
  it("deletes the video after a decision, unless keeping it was allowed", async () => {
    const plain = await giveConsent(portal, await consent(), []);
    const keeps = await giveConsent(portal, await consent({}, { videoRetention: true }), []);
    const [a, b, c] = [await send(plain.session), await send(keeps.session), await send(keeps.session)];
    expect(await act(a, { action: "approve" })).toMatchObject({ status: "approved", hasVideo: false });
    expect(await act(b, { action: "approve" })).toMatchObject({ status: "approved", hasVideo: true });
    expect(await act(c, { action: "reject", note: "blurred" })).toMatchObject({ status: "rejected", hasVideo: false, reviewNote: "blurred" });
    expect(await storage.head(`clips/${a}/video.webm`)).toBeNull();
    expect(await storage.head(`clips/${b}/video.webm`)).not.toBeNull();
    expect(await storage.head(`clips/${c}/video.webm`)).toBeNull();
    expect(await storage.head(`clips/${c}/landmarks.json`)).not.toBeNull();
  });

  it("relabels to signs on the list and keeps what was asked", async () => {
    const { session } = await giveConsent(portal, await consent(), []);
    const id = await send(session);
    await refused(act(id, { action: "relabel", label: "JANE", category: "word" }), 400);
    expect(await act(id, { action: "relabel", label: "Q", category: "letter" })).toMatchObject({ status: "relabelled", label: "Q", promptedLabel: "HELP", isFingerspelling: true });
    expect(await act(id, { action: "fingerspelling", value: false })).toMatchObject({ isFingerspelling: false, status: "relabelled" });
    const found = await listSubmissions(portal, reviewFilterSchema.parse({ status: "relabelled", label: "Q" }));
    expect(found.items.map((item) => item.id)).toContain(id);
  });
});

describe("withdrawal", () => {
  it("deletes the files, forgets the details and ends the session", async () => {
    const { session, withdrawalCode, contributor } = await giveConsent(portal, await consent(), []);
    const ids = [await send(session), await send(session, { label: "Q", category: "letter" })];
    await act(ids[0], { action: "approve" });
    const { id: exported } = await startExport(portal, "asl", "reviewer-1");

    await refused(withdraw(portal, { code: newWithdrawalCode() }), 404);
    // Typed from paper: small letters, spaces, O for 0
    const typed = withdrawalCode.toLowerCase().replaceAll("-", " ").replaceAll("0", "o");
    expect(await withdraw(portal, { code: typed })).toMatchObject({ clips: 2, deleted: 3, waiting: 0, exported: 1, already: false });
    for (const id of ids) {
      expect(await storage.head(`clips/${id}/landmarks.json`)).toBeNull();
      expect(await storage.head(`clips/${id}/video.webm`)).toBeNull();
      await refused(act(id, { action: "approve" }), 409);
      expect(await openSubmission(portal, id, "reviewer-1")).toMatchObject({ videoUrl: null, landmarksUrl: null });
    }
    const [person] = await portal.db.query("select handedness, region, proficiency, withdrawn_at is not null as gone from contributors where id = $1", [contributor]);
    expect(person).toEqual({ handedness: null, region: null, proficiency: null, gone: true });
    expect(await contributionsOf(portal, session)).toBeNull();
    expect(await withdrawnFrom(portal, exported)).toEqual([ids[0]]);
    const pages = await exportPage(portal, exported, 0);
    expect(pages.items.map(({ id }) => id)).not.toContain(ids[0]);
    expect(await withdraw(portal, { code: withdrawalCode })).toMatchObject({ already: true });
  });

  it("also works from the browser that contributed, without the code", async () => {
    const { session } = await giveConsent(portal, await consent(), []);
    await send(session);
    await refused(withdraw(portal, { session: "unknown" }), 401);
    expect(await withdraw(portal, { session })).toMatchObject({ clips: 1, deleted: 2 });
  });

  it("keeps trying files that could not be deleted", async () => {
    const { session, withdrawalCode } = await giveConsent(portal, await consent(), []);
    const id = await send(session);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const remove = vi.spyOn(storage, "remove").mockRejectedValue(new Error("offline"));
    expect(await withdraw(portal, { code: withdrawalCode })).toMatchObject({ deleted: 0, waiting: 2 });
    remove.mockRestore();
    expect(await runDeletions(portal)).toEqual({ deleted: 2, waiting: 0 });
    expect(await storage.head(`clips/${id}/video.webm`)).toBeNull();
  });

  it("removes a file that a slow upload brings back", async () => {
    const { session, withdrawalCode } = await giveConsent(portal, await consent(), []);
    const key = `clips/${await send(session)}/video.webm`;
    await withdraw(portal, { code: withdrawalCode });
    await storage.write(key, WEBM, "video/webm");
    await portal.db.query("update stored_objects set writable_until = now() - interval '1 second' where key = $1", [key]);
    await runDeletions(portal);
    expect(await storage.head(key)).toBeNull();
  });
});

describe("export", () => {
  it("holds only approved clips, without anything personal", async () => {
    const { session, contributor } = await giveConsent(portal, await consent({ inviteCode: "SPRING" }), ["SPRING"]);
    const [good, bad, waiting] = [await send(session), await send(session), await send(session)];
    await act(good, { action: "approve" });
    await act(bad, { action: "reject" });
    const { id } = await startExport(portal, null, "reviewer-1");
    const { items } = await exportPage(portal, id, 0);
    const ids = items.map((item) => item.id);
    expect(ids).toContain(good);
    expect(ids).not.toContain(bad);
    expect(ids).not.toContain(waiting);
    const text = JSON.stringify(items);
    for (const secret of [contributor, "Nairobi", "SPRING"]) expect(text).not.toContain(secret);
    expect(Object.keys(items[0]).sort()).toEqual(["category", "handedness", "id", "isFingerspelling", "label", "language", "openDataset", "signerHash", "url"]);
  });
});

describe("access", () => {
  const id = randomUUID();
  const at = (address: string, { headers, ...init }: RequestInit) =>
    new Request(`http://localhost:3000/api/review/${address}`, { ...init, headers: { host: "localhost:3000", ...(headers as Record<string, string>) } });
  const params = Promise.resolve({ id });
  const routes = {
    "GET overview": async (init: RequestInit) => (await import("@/app/api/review/overview/route")).GET(at("overview", init)),
    "GET clips": async (init: RequestInit) => (await import("@/app/api/review/clips/route")).GET(at("clips", init)),
    "GET clip": async (init: RequestInit) => (await import("@/app/api/review/clips/[id]/route")).GET(at(`clips/${id}`, init), { params }),
    "POST clip": async (init: RequestInit) => (await import("@/app/api/review/clips/[id]/route")).POST(at(`clips/${id}`, { ...init, method: "POST" }), { params }),
    "POST export": async (init: RequestInit) => (await import("@/app/api/review/exports/route")).POST(at("exports", { ...init, method: "POST" })),
    "GET export": async (init: RequestInit) => (await import("@/app/api/review/exports/[id]/route")).GET(at(`exports/${id}`, init), { params }),
  };
  const local = () => {
    vi.stubEnv("PORTAL_LOCAL", "1");
    vi.stubEnv("VERCEL", "");
    shared.gesturelyPortal = Promise.resolve(portal);
  };
  const signIn = async (email: string, password = PASSWORD) => {
    const response = await portal.auth.handle(new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", host: "localhost:3000" }, body: JSON.stringify({ email, password }),
    }));
    return { status: response.status, cookie: response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ") };
  };

  it.each(Object.entries(routes))("%s answers 401 without a session and 503 when nothing is set up", async (_, call) => {
    local();
    expect((await call({})).status).toBe(401);
    expect((await call({ headers: { cookie: "better-auth.session_token=made.up" } })).status).toBe(401);
    vi.stubEnv("PORTAL_LOCAL", "");
    expect((await call({})).status).toBe(503);
  });

  it("answers 403 to an account that is not on the reviewer list, and lets the reviewer in", async () => {
    local();
    const stranger = await signIn("stranger@gesturely.test");
    expect(stranger.status).toBe(200);
    for (const call of Object.values(routes)) expect((await call({ headers: { cookie: stranger.cookie } })).status).toBe(403);
    const reviewer = await signIn(LOCAL_REVIEWER);
    const response = await routes["GET overview"]({ headers: { cookie: reviewer.cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const foreign = await routes["POST export"]({ headers: { cookie: reviewer.cookie, origin: "https://evil.test", "content-type": "application/json" }, body: '{"language":null}' });
    expect(foreign.status).toBe(403);
    // Through a tunnel, even the right session is refused.
    expect((await routes["GET overview"]({ headers: { cookie: reviewer.cookie, "x-forwarded-host": "demo.ngrok.app" } })).status).toBe(403);
  });

  it("limits password attempts and stores no address", async () => {
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await signIn(LOCAL_REVIEWER, "wrong-password-x")).status);
    expect(statuses).toContain(429);
    const sessions = await portal.db.query('select "ipAddress", "userAgent" from session');
    expect(sessions.every((row) => row.ipAddress === null && row.userAgent === null)).toBe(true);
    expect(hiddenAddress("203.0.113.9", "a")).not.toBe(hiddenAddress("203.0.113.9", "b"));
  });

  it("never uses the local test copy by accident", () => {
    const full = { ...Object.fromEntries(CLOUD_KEYS.map((key) => [key, "x".repeat(40)])) };
    expect(portalConfig({ NODE_ENV: "development" }).mode).toBe("local");
    expect(portalConfig({ NODE_ENV: "production" }).mode).toBe("off");
    expect(portalConfig({ NODE_ENV: "production", VERCEL: "1", PORTAL_LOCAL: "1" }).mode).toBe("off");
    expect(portalConfig({ NODE_ENV: "development", DATABASE_URL: "x" })).toMatchObject({ mode: "off", missing: CLOUD_KEYS.slice(1) });
    expect(portalConfig({ NODE_ENV: "production", ...full }).mode).toBe("cloud");
  });

  it("runs the daily clean-up only with its secret", async () => {
    local();
    const { GET } = await import("@/app/api/portal-cleanup/route");
    const call = (authorization: string) => GET(new Request("http://localhost:3000/api/portal-cleanup", { headers: { authorization } }));
    expect((await call("Bearer undefined")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "a-cron-secret");
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call("Bearer a-cron-secret")).status).toBe(200);
  });
});
