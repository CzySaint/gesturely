"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Download } from "lucide-react";
import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Layout";
import { Segmented } from "@/components/ui/Segmented";
import {
  HANDEDNESS, OPTIONAL_CONSENTS, PROFICIENCY, REQUIRED_CONSENTS, type ConsentKey, type ConsentRequest,
} from "@/lib/contribute/contract";
import { CONSENT_TEXT, sha256, TERMS, TERMS_VERSION, termsComplete, termsText } from "@/lib/contribute/terms";
import { download } from "@/lib/format";
import { CONSENT } from "./layout";

export interface Receipt {
  withdrawalCode: string;
  termsVersion: string;
  termsSha256: string;
}

const NOTHING: Record<ConsentKey, boolean> = { review: false, modelTraining: false, crossBorderStorage: false, videoRetention: false, openDataset: false };
const words = { right: "Right", left: "Left", ambidextrous: "Both", learning: "Learning", conversational: "Conversational", fluent: "Fluent", native: "First language" };

/** What is collected and why, then separate choices. Nothing is ticked in advance. */
export function ConsentForm({ inviteRequired, onAgreed }: { inviteRequired: boolean; onAgreed: (receipt: Receipt, language: "asl" | "ksl") => void }) {
  const [age, setAge] = useState<"" | "adult" | "minor">("");
  const [consents, setConsents] = useState(NOTHING);
  const [language, setLanguage] = useState<"asl" | "ksl">("asl");
  const [handedness, setHandedness] = useState<(typeof HANDEDNESS)[number] | "">("");
  const [about, setAbout] = useState({ region: "", proficiency: "", inviteCode: "" });
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => void sha256(termsText()).then(setFingerprint, () => setFingerprint(null)), []);

  const missing = [
    age !== "adult" && "confirm that you are 18 or older",
    REQUIRED_CONSENTS.some((key) => !consents[key]) && "tick the three agreements",
    !handedness && "choose your signing hand",
    inviteRequired && !about.inviteCode.trim() && "enter your invite code",
  ].filter(Boolean) as string[];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (missing.length || !handedness || sending) return;
    setSending(true);
    setProblem(null);
    try {
      const request: ConsentRequest = {
        adult: age === "adult", consents, termsVersion: TERMS_VERSION, termsSha256: await sha256(termsText()), language, handedness,
        region: about.region || null, proficiency: (about.proficiency || null) as ConsentRequest["proficiency"], inviteCode: about.inviteCode || null,
      };
      const response = await fetch("/api/contribute/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
      const answer = await response.json();
      if (!response.ok) return setProblem(answer.error);
      onAgreed(answer, language);
    } catch {
      setProblem("The server could not be reached. Nothing was saved. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={CONSENT.grid}>
      <div className={CONSENT.notice}>
        <Notice kind="caution" title="Draft notice, not checked by a lawyer">
          <p>
            Gesturely is a prototype.{" "}
            {termsComplete() ? "A lawyer still has to review this text." : "The parts in [brackets] must be filled in before anyone outside the team is asked to contribute."}
          </p>
        </Notice>
        {TERMS.map(({ title, lines }) => (
          <Section key={title} title={title}>
            <ul className="max-w-[68ch] space-y-2">{lines.map((line) => <li key={line} className="[overflow-wrap:anywhere]">{line}</li>)}</ul>
          </Section>
        ))}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-hair pt-4">
          <button type="button" className="key" onClick={() => download(`gesturely-notice-${TERMS_VERSION}.txt`, [termsText()], "text/plain")}>
            <Download aria-hidden /> Save this notice
          </button>
          <p className="min-w-0 text-sm text-soft">
            Version {TERMS_VERSION}
            {fingerprint && <span className="block font-mono text-xs [overflow-wrap:anywhere]">SHA-256 {fingerprint}</span>}
          </p>
        </div>
      </div>

      <form onSubmit={submit} className={CONSENT.form}>
        <Section title="Your age">
          <div role="radiogroup" aria-label="Your age" className="divide-y divide-hair border-y border-hair bg-panel">
            {([["adult", "I am 18 or older"], ["minor", "I am under 18"]] as const).map(([value, label]) => (
              <label key={value} className="flex min-h-12 items-center gap-3 px-3">
                <input type="radio" name="age" value={value} checked={age === value} onChange={() => setAge(value)} className="h-5 w-5 accent-ink" /> {label}
              </label>
            ))}
          </div>
        </Section>

        {age === "minor" ? (
          <Notice kind="guard" title="You cannot contribute yet">
            <p>
              Section 33 of Kenya’s Data Protection Act, 2019, asks for consent from a parent or guardian before a child’s data is used, and for a way to check it.
              Gesturely cannot check that yet, so nothing can be recorded here. Nothing you chose was saved.
            </p>
            <p className="mt-2">You can still use the rest of Gesturely. It keeps your camera picture on this device.</p>
          </Notice>
        ) : (
          <>
            <Section title="What you agree to">
              <Agreements keys={REQUIRED_CONSENTS} note="Needed to contribute. Each is your own choice." consents={consents} onChange={setConsents} />
              <div className="mt-4"><Agreements keys={OPTIONAL_CONSENTS} note="Not needed. You can contribute without these." consents={consents} onChange={setConsents} /></div>
            </Section>

            <Section title="About your signing">
              <div className="space-y-4">
                <Segmented label="Language you will sign" value={language} onChange={setLanguage} options={[{ value: "asl", label: "ASL" }, { value: "ksl", label: "KSL" }]} />
                {language === "ksl" && <p className="text-sm text-caution">Gesturely cannot recognize KSL yet. These clips are collected so that it can be built with KSL signers.</p>}
                <Pick label="Signing hand" value={handedness} empty="Choose…" values={HANDEDNESS} onChange={(value) => setHandedness(value as typeof handedness)} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Pick label="How well you sign (optional)" value={about.proficiency} empty="Prefer not to say" values={PROFICIENCY} onChange={(proficiency) => setAbout({ ...about, proficiency })} />
                  <Field label="Region or dialect (optional)"><input value={about.region} maxLength={60} autoComplete="off" name="region" onChange={(event) => setAbout({ ...about, region: event.target.value })} className="field mt-1" /></Field>
                </div>
                {inviteRequired && <Field label="Invite code"><input value={about.inviteCode} maxLength={60} autoComplete="off" name="invite" onChange={(event) => setAbout({ ...about, inviteCode: event.target.value })} className="field mt-1" /></Field>}
              </div>
            </Section>

            {problem && <Notice kind="error" title="Not saved"><p>{problem}</p></Notice>}
            <div>
              <button type="submit" disabled={missing.length > 0 || sending} aria-describedby="still-needed" className="key key-go w-full">{sending ? "Saving…" : "I agree, continue"}</button>
              <p id="still-needed" className="mt-2 text-sm text-soft">{missing.length ? `Still needed: ${missing.join(", ")}.` : "Next you get a code that lets you withdraw at any time."}</p>
            </div>
          </>
        )}
      </form>
    </div>
  );
}

function Agreements({ keys, note, consents, onChange }: {
  keys: readonly ConsentKey[];
  note: string;
  consents: Record<ConsentKey, boolean>;
  onChange: (next: Record<ConsentKey, boolean>) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm text-soft">{note}</legend>
      <div className="divide-y divide-hair border-y border-hair bg-panel">
        {keys.map((key) => (
          <label key={key} className="flex gap-3 px-3 py-3 leading-snug">
            <input type="checkbox" name={key} checked={consents[key]} onChange={(event) => onChange({ ...consents, [key]: event.target.checked })} className="mt-0.5 h-6 w-6 shrink-0 accent-ink" />
            <span>{CONSENT_TEXT[key]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="block text-sm">{label}{children}</label>;

function Pick({ label, value, empty, values, onChange }: { label: string; value: string; empty: string; values: readonly (keyof typeof words)[]; onChange: (next: string) => void }) {
  return (
    <Field label={label}>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="field mt-1">
        <option value="">{empty}</option>
        {values.map((name) => <option key={name} value={name}>{words[name]}</option>)}
      </select>
    </Field>
  );
}
