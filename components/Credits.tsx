"use client";

import { usePathname } from "next/navigation";
import { ENQUIRIES, EVENT, TEAM, teamNames } from "@/lib/team";
import { PAGE, Section } from "./ui/Layout";

const Email = () => <a href={`mailto:${ENQUIRIES}`} className="link [overflow-wrap:anywhere]">{ENQUIRIES}</a>;

/** On every page but Live, where the camera and its keys need the whole screen. */
export function Footer() {
  if (usePathname() === "/live") return null;
  return (
    <footer className="border-t border-hair pb-[env(safe-area-inset-bottom)]">
      <div className={`${PAGE} flex flex-wrap justify-between gap-x-8 gap-y-1 py-5 text-sm text-soft`}>
        <p>Made by {teamNames} for the {EVENT}</p>
        <p>Enquiries: <Email /></p>
      </div>
    </footer>
  );
}

export function Team() {
  return (
    <Section title="Team">
      <ul className="grid grid-cols-2 gap-x-6">
        {TEAM.map((name) => <li key={name} className="border-t border-hair py-2.5">{name}</li>)}
      </ul>
      <p className="border-t border-hair pt-2.5 text-sm text-soft">Made for the {EVENT}. Questions and feedback: <Email /></p>
    </Section>
  );
}
