"use client";

import { ErrorScreen } from "@/components/ErrorScreen";

export default function PageError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorScreen
      title="This page stopped working"
      action={<button type="button" className="key key-go" onClick={reset}>Try again</button>}
    >
      <p>The camera is off. Recordings and signs you taught are still saved in this browser.</p>
      <p>If it happens again, reload the page.</p>
    </ErrorScreen>
  );
}
