import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandmarkerClient, type LandmarkerCallbacks } from "@/lib/landmarkerClient";
import type { WorkerRequest, WorkerResponse } from "@/lib/tracking";

class FakeWorker {
  onmessage: ((event: { data: WorkerResponse }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  sent: WorkerRequest[] = [];
  terminated = false;
  postMessage = (message: WorkerRequest) => void this.sent.push(message);
  terminate = () => void (this.terminated = true);
  reply = (data: WorkerResponse) => this.onmessage?.({ data });
}

let workers: FakeWorker[] = [];
let log: string[] = [];
const last = () => workers[workers.length - 1];
const delegate = () => (last().sent[0] as Extract<WorkerRequest, { type: "init" }>).delegate;
const bitmap = { close: vi.fn() };

function create() {
  const callbacks: LandmarkerCallbacks = {
    onReady: (d) => log.push(`ready ${d}`),
    onFrame: () => log.push("frame"),
    onProgress: () => {},
    onRestart: () => log.push("restart"),
    onFailed: () => log.push("failed"),
  };
  return new LandmarkerClient("letters", callbacks, () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker as unknown as Worker;
  });
}
const FRAME = { width: 1, height: 1, timestampMs: 0, hands: [] };
const send = (client: LandmarkerClient) => client.send({} as HTMLVideoElement);

beforeEach(() => {
  workers = [];
  log = [];
  bitmap.close.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("location", { origin: "http://localhost" });
  vi.stubGlobal("createImageBitmap", async () => bitmap);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LandmarkerClient", () => {
  it("moves to the CPU in a new worker when the GPU fails at startup", () => {
    create();
    expect(delegate()).toBe("GPU");
    last().reply({ type: "starting" });
    last().reply({ type: "error", phase: "init", message: "no webgl" });
    expect([workers[0].terminated, workers.length, delegate()]).toEqual([true, 2, "CPU"]);
    last().reply({ type: "ready" });
    expect(log).toEqual(["restart", "ready CPU"]);
  });

  it("recovers from repeated errors while running, but tolerates a single one", async () => {
    const client = create();
    last().reply({ type: "ready" });
    const failFrame = async () => {
      await send(client);
      last().reply({ type: "error", phase: "detect", message: "context lost" });
    };
    await failFrame();
    await send(client);
    last().reply({ type: "result", frame: FRAME, detectMs: 1 });
    await failFrame();
    await failFrame();
    expect(workers).toHaveLength(1);
    await failFrame();
    expect(workers).toHaveLength(2);
    expect(delegate()).toBe("CPU");
  });

  it("replaces a worker that hangs or crashes", async () => {
    const client = create();
    last().reply({ type: "ready" });
    await send(client);
    vi.advanceTimersByTime(11_000);
    expect(workers).toHaveLength(2);
    last().onerror?.({ message: "out of memory" });
    expect(workers).toHaveLength(3);
  });

  it("replaces a worker that never finishes starting, but waits for a slow download", () => {
    create();
    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(20_000);
      last().reply({ type: "progress", loadedBytes: i, totalBytes: 5 });
    }
    last().reply({ type: "starting" });
    expect(workers).toHaveLength(1);
    vi.advanceTimersByTime(31_000);
    expect([workers.length, delegate()]).toEqual([2, "CPU"]);
    last().reply({ type: "ready" });
    vi.advanceTimersByTime(300_000);
    expect(workers).toHaveLength(2);
  });

  it("does not blame the GPU for a download that stalls", () => {
    create();
    vi.advanceTimersByTime(31_000);
    expect([workers.length, delegate()]).toEqual([2, "GPU"]);
    last().reply({ type: "ready" });
    expect(log).toEqual(["restart", "ready GPU"]);
  });

  it("replaces the worker when copying the picture never finishes", () => {
    vi.stubGlobal("createImageBitmap", () => new Promise(() => {}));
    const client = create();
    last().reply({ type: "ready" });
    void send(client);
    vi.advanceTimersByTime(11_000);
    expect([workers.length, delegate()]).toEqual([2, "CPU"]);
  });

  it("gives up after repeated failures instead of looping", () => {
    create();
    for (let i = 0; i < 10; i += 1) {
      last().reply({ type: "starting" });
      last().reply({ type: "error", phase: "init", message: "broken" });
    }
    expect(log.filter((entry) => entry === "failed")).toHaveLength(1);
    expect(workers).toHaveLength(4);
    expect(last().terminated).toBe(true);
  });

  it("sends one frame at a time and ignores replies after dispose", async () => {
    const client = create();
    await send(client);
    expect(last().sent).toHaveLength(1); // not ready yet
    last().reply({ type: "ready" });
    await send(client);
    await send(client);
    expect(last().sent).toHaveLength(2);
    client.dispose();
    last().reply({ type: "result", frame: FRAME, detectMs: 1 });
    expect(log).toEqual(["ready GPU"]);
  });
});
