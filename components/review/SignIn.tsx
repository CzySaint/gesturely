"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Notice } from "@/components/ui/Notice";

export function SignIn({ local }: { local: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      if (response.ok) return router.refresh();
      setProblem(response.status === 401 ? "That email and password do not match." : response.status === 429 ? "Too many tries. Wait a few seconds." : "Signing in did not work. Check that you opened the site at its main address.");
    } catch {
      setProblem("The server could not be reached.");
    }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="max-w-sm space-y-4 border-t-[1.5px] border-ink pb-16 pt-4">
      <h2>Sign in as a reviewer</h2>
      <label className="block text-sm">Email<input name="email" type="email" required autoComplete="username" className="field mt-1" /></label>
      <label className="block text-sm">Password<input name="password" type="password" required autoComplete="current-password" className="field mt-1" /></label>
      <button type="submit" disabled={busy} className="key key-go w-full">{busy ? "Signing in…" : "Sign in"}</button>
      {problem && <Notice kind="error" title="Not signed in"><p>{problem}</p></Notice>}
      {local && <p className="text-sm text-soft">Test copy: the email is reviewer@gesturely.test, and the password is in the file .portal-local/reviewer-password.</p>}
    </form>
  );
}
