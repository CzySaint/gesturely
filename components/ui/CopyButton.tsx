"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies text, and says so. `text` is a function so large JSON is only built when asked for. */
export function CopyButton({ text, label = "Copy JSON", disabled = false }: { text: () => string; label?: string; disabled?: boolean }) {
  const [state, setState] = useState<"ready" | "copied" | "blocked">("ready");
  useEffect(() => {
    if (state === "ready") return;
    const timer = window.setTimeout(() => setState("ready"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      className="key"
      disabled={disabled}
      onClick={() => navigator.clipboard.writeText(text()).then(() => setState("copied"), () => setState("blocked"))}
    >
      {state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "blocked" ? "Copying is blocked here" : label}</span>
    </button>
  );
}
