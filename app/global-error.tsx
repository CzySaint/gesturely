"use client";

import "./globals.css";
import { FONTS } from "./fonts";

/** Used only when the layout itself fails, so it cannot rely on any shared component. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" className={FONTS}>
      <body className="bg-canvas text-ink">
        <title>Something broke | Gesturely</title>
        <main className="mx-auto max-w-2xl px-6 py-24">
          <h1>Gesturely could not start</h1>
          <p className="mt-3 text-lg text-soft">
            Recordings and signs you taught are still saved in this browser. Try again, or reload the page.
          </p>
          <button type="button" className="key key-go mt-6" onClick={reset}>Try again</button>
        </main>
      </body>
    </html>
  );
}
