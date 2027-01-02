import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildClip, exportLine, qualityFlags } from "@/lib/contribute/clip";
import { clipSchema, MAX_CLIP_MS, uploadSchema } from "@/lib/contribute/contract";
import { contributePrompts, validLabel } from "@/lib/contribute/prompts";
import { clearQueue, queueClip, queuedClips, sendClip, toQueued, UploadError } from "@/lib/contribute/queue";
import { CONSENT_TEXT, TERMS, termsText } from "@/lib/contribute/terms";
import { clipPlan } from "@/lib/contribute/useClipRecorder";
import { normalizeFrame, type TrackedFrame } from "@/lib/normalizeLandmarks";
import type { TrackerPacket } from "@/lib/tracking";

const packet = (ms: number, hands = 1, source: TrackerPacket["source"] = "mediapipe-live"): TrackerPacket => {
  const points = (count: number) => Array.from({ length: count }, (_, i) => ({ x: 0.3 + (i % 5) * 0.0212345678, y: 0.8 - i * 0.01, z: 0 }));
  const frame: TrackedFrame = {
    width: 640, height: 480, timestampMs: ms, pose: points(33), face: points(478),
    hands: hands ? [{ handedness: "Right", score: 0.9, landmarks: points(21) }] : [],
  };
  return { source, frame, normalized: normalizeFrame(frame), demoLetter: null };
};
const clipOf = (packets: TrackerPacket[]) => buildClip({ packets, prompt: { category: "letter", label: "Q" }, language: "asl", cameraFacing: "user", startedAtMs: 1000 });
const steady = Array.from({ length: 30 }, (_, i) => packet(1000 + i * 40));

describe("prompts", () => {
  it("start with the rare letters, then the missing words", () => {
    expect(contributePrompts("asl").slice(0, 9).map(({ label }) => label)).toEqual(["Q", "X", "Z", "J", "HELP", "DOCTOR", "MEDICINE", "TEACHER", "SCHOOL"]);
  });
  it("cover A to Z, ordinary movement and KSL", () => {
    const letters = contributePrompts("asl").filter(({ category }) => category === "letter").map(({ label }) => label);
    expect(letters.sort().join("")).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    for (const language of ["asl", "ksl"] as const) expect(contributePrompts(language).some(({ category }) => category === "not_a_sign")).toBe(true);
  });
  it("accept no label that is not on the list", () => {
    expect(validLabel("asl", "letter", "Q")).toBe(true);
    expect(validLabel("asl", "word", "Q")).toBe(false);
    expect(validLabel("asl", "word", "JANE")).toBe(false);
  });
  it("never ask for more than ten seconds", () => {
    for (const prompt of contributePrompts("asl")) expect(clipPlan(prompt).maxMs).toBeLessThanOrEqual(MAX_CLIP_MS);
  });
});

describe("clips", () => {
  it("match what the server accepts, count time from the video, and are rounded", () => {
    const clip = clipOf(steady);
    expect(clipSchema.safeParse(JSON.parse(JSON.stringify(clip))).error).toBeUndefined();
    expect(clip.frames[1].timestampMs).toBe(40);
    expect(String(clip.frames[0].hands[0].landmarks[1][0]).length).toBeLessThanOrEqual(7);
  });
  it("refuse scripted frames", () => {
    expect(() => clipOf([packet(1000, 1, "demo-synthetic")])).toThrow();
  });
  it("name what a reviewer should look at", () => {
    expect(qualityFlags(clipOf(steady), false)).toEqual([]);
    expect(qualityFlags(clipOf(steady.slice(0, 3)), true)).toEqual(["few-frames", "very-short", "hands-mixed-up"]);
    expect(qualityFlags(clipOf(steady.map((_, i) => packet(1000 + i * 200, i % 2))), false)).toEqual(["slow-tracking", "hand-often-missing"]);
  });
  it("become training lines with the reviewer's label", () => {
    const line = JSON.parse(exportLine(clipOf(steady), { id: "c1", signerHash: "s1", category: "letter", label: "G", isFingerspelling: true, handedness: "left", openDataset: false }));
    expect(line).toMatchObject({ tracker: "words", label: "G", source: "mediapipe-live", metadata: { consentGiven: true, signerId: "s1" } });
  });
});

describe("the notice", () => {
  it("covers every agreement and names the act's main points", () => {
    const text = termsText();
    for (const line of [...Object.values(CONSENT_TEXT), ...TERMS.flatMap(({ lines }) => lines)]) expect(text).toContain(line);
    for (const part of ["Cloudflare", "Neon", "outside Kenya", "withdraw", "section 33", "Not reviewed by a lawyer"]) expect(text).toContain(part);
  });
});

describe("sending", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearQueue();
  });
  const queued = () => toQueued({ prompt: contributePrompts("asl")[0], language: "asl", video: new Blob(["video"], { type: "video/webm" }), clip: clipOf(steady), durationMs: 2000, flags: [] });
  /** Answers each PUT with the next status. 0 stands for a lost connection. */
  const storage = (...statuses: number[]) => {
    const sent: { url: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("XMLHttpRequest", class {
      status = 0; upload: { onprogress?: (event: { loaded: number }) => void } = {}; headers: Record<string, string> = {}; url = "";
      onload?: () => void; onerror?: () => void;
      open(_: string, url: string) { this.url = url; }
      setRequestHeader(name: string, value: string) { this.headers[name] = value; }
      send(file: Blob) {
        sent.push({ url: this.url, headers: this.headers });
        this.status = statuses.shift() ?? 200;
        this.upload.onprogress?.({ loaded: file.size });
        queueMicrotask(() => (this.status ? this.onload?.() : this.onerror?.()));
      }
    });
    return sent;
  };
  const server = (start: object, status = 200) => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return Response.json(calls.length === 1 ? start : { received: true }, { status: calls.length === 1 ? status : 200 });
    });
    return calls;
  };
  const targets = { done: false, video: { url: "https://r2/v", headers: { "content-type": "video/webm" } }, landmarks: { url: "https://r2/l", headers: {} } };

  it("keeps clips in the browser until they are sent, oldest first", async () => {
    const [a, b] = [queued(), queued()];
    await queueClip({ ...b, addedAt: 2 });
    await queueClip({ ...a, addedAt: 1 });
    expect((await queuedClips()).map(({ id }) => id)).toEqual([a.id, b.id]);
    expect(uploadSchema.safeParse(a.request).success).toBe(true);
  });
  it("sends both files to the storage, then confirms", async () => {
    const sent = storage();
    const calls = server(targets);
    const clip = queued();
    const shares: number[] = [];
    await sendClip(clip, (share) => shares.push(share));
    expect(sent.map(({ url }) => url)).toEqual(["https://r2/v", "https://r2/l"]);
    expect(calls).toEqual(["/api/contribute/uploads", `/api/contribute/uploads/${clip.id}`]);
    expect(shares.at(-1)).toBe(1);
  });
  it("goes on when an earlier try had already stored the file", async () => {
    storage(412, 412);
    server(targets);
    await expect(sendClip(queued(), () => {})).resolves.toBeUndefined();
  });
  it("tries again after a lost connection, but not after a refusal", async () => {
    storage(0);
    server(targets);
    await expect(sendClip(queued(), () => {})).rejects.toMatchObject({ retry: true });
    server({ error: "That sign is not on the list." }, 400);
    const refusal = await sendClip(queued(), () => {}).catch((error) => error);
    expect(refusal).toBeInstanceOf(UploadError);
    expect(refusal).toMatchObject({ retry: false, message: "That sign is not on the list." });
  });
});
