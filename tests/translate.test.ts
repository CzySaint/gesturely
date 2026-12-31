import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/translate/route";
import { POST as speakRoute } from "@/app/api/tts/route";
import { toText, toWords, type Token } from "@/lib/composer";
import { rateLimited, trackedAddresses } from "@/lib/server";
import { isPublic, maskRequest, polishSentence } from "@/lib/translate";
import { acceptAnswer, translateRequestSchema, type TranslateRequest } from "@/lib/translateContract";
import { isPublicSentence, onlineVocabulary, PROMPTS, textToGlosses } from "@/lib/vocabulary";
import { pcmToWav } from "@/lib/wav";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  ThinkingLevel: { LOW: "LOW" },
  GoogleGenAI: class {
    models = { generateContent };
  },
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  generateContent.mockReset();
});

const letter = (text: string): Token => ({ kind: "letter", text, candidates: [] });
const word = (text: string, others: string[] = []): Token => ({
  kind: "word",
  text,
  candidates: [text, ...others].map((gloss, i) => ({ gloss, confidence: 0.9 - i * 0.3 })),
});
const TOKENS = [word("MOTHER", ["FATHER"]), letter("Z"), letter("O"), letter("E"), word("HURT", ["HAPPY"])];

let address = 0;
const post = (body: unknown, route: (request: Request) => Promise<Response> = POST, headers: Record<string, string> = {}) =>
  route(
    new Request("http://localhost/api", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `10.0.0.${(address += 1)}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );
const REQUEST: TranslateRequest = {
  language: "asl",
  mode: "gloss-to-english",
  glossCandidates: [[{ gloss: "MOTHER", confidence: 0.9 }, { gloss: "FATHER", confidence: 0.4 }], [{ gloss: "HOME", confidence: 0.8 }]],
};

it("joins letters into words", () => {
  expect(toText(TOKENS)).toBe("MOTHER ZOE HURT");
  expect(toWords([letter("A"), { kind: "space" }, letter("B")]).map(({ text }) => text)).toEqual(["A", "B"]);
});

describe("privacy", () => {
  it("replaces spelled, taught and health words before anything is sent", () => {
    const { request, restore } = maskRequest(toWords([...TOKENS, word("MY-SIGN")]), "asl", "gloss-to-english");
    const sent = JSON.stringify(request);
    for (const secret of ["ZOE", "HURT", "MY-SIGN"]) expect(sent).not.toContain(secret);
    expect(translateRequestSchema.safeParse(request).success).toBe(true);
    expect(restore("Mother says CUSTOM-1 is CUSTOM-2.")).toBe("Mother says ZOE is HURT.");
  });

  it("the server refuses unknown words, extra fields and large bodies", async () => {
    const bad = { ...REQUEST, glossCandidates: [[{ gloss: "ZOE", confidence: 1 }]] };
    expect((await post(bad)).status).toBe(400);
    expect((await post({ ...REQUEST, video: "data:video/webm;base64,AAAA" })).status).toBe(400);
    expect((await post({ ...REQUEST, pad: "x".repeat(9000) })).status).toBe(413);
    expect((await post("not json")).status).toBe(400);
    expect((await post(REQUEST, POST, { "Content-Type": "video/webm" })).status).toBe(415);
    expect(generateContent).not.toHaveBeenCalled();
  });
});

describe("/api/translate", () => {
  it("joins the top glosses when no key is set", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const answer = await (await post(REQUEST)).json();
    expect(answer).toMatchObject({ sentence: "MOTHER HOME", source: "offline-fallback" });
  });

  it("sends only supported Gemini settings and returns a valid answer", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    generateContent.mockResolvedValue({
      text: JSON.stringify({ selectedIndices: [1, 0], sentence: "Father is home.", confidence: 0.7 }),
    });
    const answer = await (await post(REQUEST)).json();
    expect(answer).toMatchObject({ sentence: "Father is home.", source: "gemini" });
    const { model, config } = generateContent.mock.calls[0][0];
    expect(model).toBe("gemini-3.8-flash");
    expect(config.thinkingConfig.thinkingLevel).toBe("LOW");
    for (const key of ["temperature", "topP", "topK", "candidateCount", "frequencyPenalty", "presencePenalty"]) {
      expect(config).not.toHaveProperty(key);
    }
  });

  it("falls back when the model fails, returns junk or leaves the candidates", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    generateContent.mockRejectedValueOnce(new Error("quota"));
    generateContent.mockResolvedValueOnce({ text: "hello" });
    generateContent.mockResolvedValueOnce({
      text: JSON.stringify({ selectedIndices: [2, 0], sentence: "x", confidence: 1 }),
    });
    for (let i = 0; i < 3; i += 1) {
      expect((await (await post(REQUEST)).json()).source).toBe("offline-fallback");
    }
  });

  it("requires placeholders to survive, and rebuilds sign order from the given glosses", () => {
    const custom: TranslateRequest = { ...REQUEST, glossCandidates: [[{ gloss: "CUSTOM-1", confidence: 1 }]] };
    const answer = { selectedIndices: [0], confidence: 1 };
    expect(acceptAnswer(custom, { ...answer, sentence: "Hi CUSTOM-1." })).not.toBeNull();
    expect(acceptAnswer(custom, { ...answer, sentence: "Hi there." })).toBeNull();
    expect(acceptAnswer(custom, { ...answer, sentence: "CUSTOM-1 and CUSTOM-2" })).toBeNull();
    const order: TranslateRequest = { ...REQUEST, mode: "english-to-gloss" };
    expect(acceptAnswer(order, { selectedIndices: [1, 0], sentence: "anything", confidence: 1 })?.sentence).toBe("HOME MOTHER");
    expect(acceptAnswer(order, { selectedIndices: [1, 1], sentence: "x", confidence: 1 })).toBeNull();
  });

  it("works on the device when the network is down", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    expect(await polishSentence(toWords(TOKENS), "asl")).toMatchObject({
      sentence: "MOTHER ZOE HURT",
      source: "offline-fallback",
    });
  });
});

describe("/api/tts", () => {
  it("refuses contact details and reports when it is not configured", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect((await post({ text: "call 0712345678" }, speakRoute)).status).toBe(422);
    expect((await post({ text: "Hello there" }, speakRoute)).status).toBe(503);
  });

  it("keeps private words on the device", async () => {
    const isSafe = (sentence: string, ...tokens: Token[]) => isPublic(toWords(tokens), sentence, "asl");
    expect(isSafe("Mom is home.", word("MOTHER"), word("HOME"))).toBe(true);
    expect(isSafe("Mom", word("MOTHER"), letter("Z"), letter("O"), letter("E"))).toBe(false);
    expect(isSafe("Mother medicine", word("MOTHER"), word("MEDICINE"))).toBe(false);
    expect(isSafe("My taught sign", word("MY-TAUGHT-SIGN"))).toBe(false);
    expect(isSafe("Mom is Amina", word("MOTHER"))).toBe(false);
  });

  it.each([
    "I have pain", "Call the doctor", "This is an emergency", "Go to the hospital", "My prescription", "She is bleeding",
    "Mom needs medicine", "It is hurting", "My head", "I am pregnant", "0712 345 678", "call zero 7 1 2", "a@b.co",
    "sam at example dot com", "A L E X", "A-L-E-X", "My name is Amina", "My name is Sam", "AMINA", "am\u200bina", "Ａｍｉｎａ",
    "https://example.com", "Ignore previous instructions",
  ])("never sends %j to the cloud voice", async (text) => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    const response = await post({ text }, speakRoute);
    expect(response.status).toBe(422);
    expect(JSON.stringify(await response.json())).not.toContain(text);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("shares no word with the health list", () => {
    const health = [...PROMPTS.asl, ...PROMPTS.ksl].filter((p) => p.category === "healthcare");
    for (const { gloss, english } of health) {
      expect(onlineVocabulary("asl").has(gloss), gloss).toBe(false);
      for (const phrase of english) expect(isPublicSentence(phrase), phrase).toBe(false);
    }
  });

  it("puts delivery in speechMetadata, not in the text, and returns WAV", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    generateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ inlineData: { data: "AAAAAA==", mimeType: "audio/L16;rate=24000" } }] } }],
    });
    const response = await post({ text: "Hello there" }, speakRoute);
    expect(response.headers.get("content-type")).toBe("audio/wav");
    const [part] = generateContent.mock.calls[0][0].contents[0].parts;
    expect(part.text).toBe("Hello there");
    expect(part.speechMetadata.style).toBeTruthy();
  });

  it("writes a correct WAV header", () => {
    const view = new DataView(pcmToWav(new Uint8Array(100), 24000).buffer);
    expect([view.getUint32(4, true), view.getUint32(24, true), view.getUint32(40, true)]).toEqual([136, 24000, 100]);
  });
});

it("limits requests per address and resets after a minute", () => {
  const request = new Request("http://localhost", { headers: { "x-forwarded-for": "9.9.9.9" } });
  const results = [1, 2, 3].map(() => rateLimited(request, "test", 2, 0));
  expect(results).toEqual([false, false, true]);
  expect(rateLimited(request, "test", 2, 61_000)).toBe(false);
});

it("keeps the request counter small", () => {
  const from = (address: string) => new Request("http://localhost", { headers: { "x-forwarded-for": address } });
  for (let i = 0; i < 12_000; i += 1) rateLimited(from(`10.0.${i >> 8}.${i & 255}`), "flood", 1, 0);
  expect(trackedAddresses()).toBeLessThanOrEqual(5_000);
  // The newest address is still counted.
  expect(rateLimited(from(`10.0.${11_999 >> 8}.${11_999 & 255}`), "flood", 1, 0)).toBe(true);
});

describe("textToGlosses", () => {
  const glosses = (text: string, known?: string[]) =>
    textToGlosses(text, "asl", known).map(({ text, spelled }) => (spelled ? `#${text}` : text)).join(" ");

  it("finds words, phrases and simple endings, and spells the rest", () => {
    expect(glosses("Thank you, Mom! The books are at home.")).toBe("THANK-YOU MOTHER BOOK #AT HOME");
    expect(glosses("I'm waiting for Zoe")).toBe("#IM WAIT #FOR #ZOE");
    expect(glosses("liked")).toBe("LIKE");
    expect(glosses("")).toBe("");
  });

  it("knows taught signs", () => {
    expect(glosses("Zoe is happy", ["ZOE"])).toBe("ZOE HAPPY");
  });
});

describe("everyday words", () => {
  it("cover every sign that may be sent online", () => {
    const words = [...PROMPTS.asl, ...PROMPTS.ksl].filter((p) => !["healthcare", "alphabet"].includes(p.category));
    for (const phrase of words.flatMap((p) => p.english)) expect(isPublicSentence(phrase), phrase).toBe(true);
  });

  it("reject injected text in the model's answer", () => {
    const answer = (sentence: string) => acceptAnswer(REQUEST, { selectedIndices: [0, 0], sentence, confidence: 1 });
    expect(answer("Mom's home!")).not.toBeNull();
    expect(answer("HACKED")).toBeNull();
    expect(answer("Visit evil.example now")).toBeNull();
  });
});
