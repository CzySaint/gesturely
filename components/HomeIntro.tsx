import type { ReactNode } from "react";
import metrics from "@/config/metrics.json";

/**
 * What this is and who it is for, above the page's main links. The loading screen shows it too, so
 * it must not use client components such as Link: those wait for the page's own code.
 */
export function HomeIntro({ children }: { children: ReactNode }) {
  const ready = metrics.letters || metrics.words;
  return (
    <div>
      <h1 className="text-[clamp(2.25rem,1.4rem+3.4vw,4.25rem)] !leading-[1.02]">Sign to your camera. Read it as captions.</h1>
      <p className="mt-5 max-w-xl text-lg leading-relaxed">
        Gesturely is a prototype for Deaf signers and the hearing people around them: parents, friends, teachers. It
        works in the browser, starts with American Sign Language, and keeps the video on your device.
      </p>
      <p className="mt-3 max-w-xl text-lg leading-relaxed text-soft">
        {ready
          ? "It tracks hands, reads what it was trained on, and recognizes signs you teach it."
          : "Today it tracks hands and recognizes signs you teach it. The models that read letters and everyday signs are not trained yet."}
      </p>
      <div className="mt-7 flex flex-wrap gap-3">
        {children}
      </div>
    </div>
  );
}
