import { NextResponse } from "next/server";
import { hasGemini, LLM_MODEL, TTS_MODEL } from "@/lib/server";
import packageJson from "@/package.json";

export const dynamic = "force-dynamic";

/** Which optional online services are configured. Never returns keys. */
export function GET() {
  const configured = hasGemini();
  return NextResponse.json({
    status: "ok",
    version: packageJson.version,
    translate: { online: configured, model: configured ? LLM_MODEL : null },
    tts: { online: configured, model: configured ? TTS_MODEL : null },
  });
}
