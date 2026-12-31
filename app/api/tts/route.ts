import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { hasGemini, problem, rateLimited, readJson, TTS_MODEL } from "@/lib/server";
import { mentionsHealth } from "@/lib/vocabulary";
import { pcmToWav } from "@/lib/wav";

export const runtime = "nodejs";

/**
 * Short plain sentences only. Digits, @ and URLs are refused to keep contact details out.
 * The server cannot recognize a name, so the app itself never sends spelled or taught words
 * here (`isPublic` in lib/translate.ts).
 */
const requestSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[\p{L}\s.,!?'’-]+$/u, "Only plain words are accepted")
    .refine((text) => !mentionsHealth(text), "Health words are not sent to the cloud voice"),
});
const VOICE = "Kore";

export async function POST(request: Request) {
  if (rateLimited(request, "tts", 10)) return problem(429, "Too many requests. Try again in a minute.");
  const body = await readJson(request, 2_000);
  if ("response" in body) return body.response;
  const parsed = requestSchema.safeParse(body.data);
  if (!parsed.success) return problem(422, parsed.error.issues[0].message);
  if (!hasGemini()) return problem(503, "Cloud voice is not configured");

  try {
    const client = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { apiVersion: "v1beta" },
    });
    const response = await client.models.generateContent({
      model: TTS_MODEL,
      contents: [
        {
          role: "user",
          // Delivery goes in speechMetadata. Written inline, it would be read aloud.
          parts: [{ text: parsed.data.text, speechMetadata: { style: "warm, clear, natural pace" } }],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
        abortSignal: AbortSignal.timeout(20_000),
      },
    });
    const audio = response.candidates?.[0]?.content?.parts?.find((part) => part.inlineData)?.inlineData;
    if (!audio?.data) return problem(502, "The cloud voice returned no audio");
    const bytes = new Uint8Array(Buffer.from(audio.data, "base64"));
    const type = audio.mimeType ?? "";
    const isPcm = /l16|pcm/i.test(type);
    const rate = Number(/rate=(\d+)/.exec(type)?.[1] ?? 24_000);
    return new Response(isPcm ? pcmToWav(bytes, rate) : bytes, {
      headers: { "Content-Type": isPcm ? "audio/wav" : type, "Cache-Control": "no-store" },
    });
  } catch {
    return problem(502, "The cloud voice is unavailable");
  }
}
