import type { ConsentKey } from "./contract";

/**
 * The notice people read before they contribute. Change TERMS_VERSION with every change of wording.
 * Not yet checked by a lawyer: see "Before you open it to the public" in docs/STORAGE_SETUP.md.
 */
export const TERMS_VERSION = "2027-01-02.draft-1";

/** Shown as bracketed placeholders until the two addresses are set. */
export const CONTROLLER = process.env.NEXT_PUBLIC_CONTRIBUTE_ENTITY || "[NAME OF THE RESPONSIBLE PERSON OR ORGANIZATION]";
export const CONTACT = process.env.NEXT_PUBLIC_CONTRIBUTE_EMAIL || "[CONTACT EMAIL]";
export const termsComplete = () => !CONTROLLER.startsWith("[") && !CONTACT.startsWith("[");

export interface TermsSection {
  title: string;
  lines: string[];
}

export const TERMS: TermsSection[] = [
  {
    title: "Who is asking",
    lines: [
      `Gesturely is a student and community prototype for sign language accessibility. It is not a finished product. ${CONTROLLER} is responsible for your data. Contact: ${CONTACT}.`,
      "Taking part is voluntary and unpaid. If you say no, nothing else in Gesturely changes for you.",
    ],
  },
  {
    title: "What is collected",
    lines: [
      "Short videos of you signing, up to 10 seconds each, without sound. Your face and surroundings can be seen in them.",
      "Points that the app finds on your hands, body and face in those videos.",
      "The sign you were asked for, the language, which hand you sign with and, only if you choose to tell us, your region and how well you sign.",
      "We do not ask for your name, email or phone number, and we do not store your internet address with your clips.",
    ],
  },
  {
    title: "What it is used for",
    lines: [
      "A Gesturely reviewer, for now only the project lead, watches each clip and decides if it shows the right sign.",
      "Approved points and clips are used to train and test Gesturely’s sign recognition. They are not sold, and not used to identify you.",
    ],
  },
  {
    title: "Where it is kept, and the risk",
    lines: [
      "Files are stored by Cloudflare (R2) and records by Neon, on encrypted servers that are outside Kenya. Other laws may apply there, and it can be harder to enforce your rights.",
      "The storage is private: files open only through addresses that expire after five minutes. No system is perfectly safe, and a leaked video would show your face.",
      "Points show no picture, but someone who knows how you move might still recognize you. They are not guaranteed to be anonymous.",
    ],
  },
  {
    title: "How long it is kept",
    lines: [
      "The video is deleted as soon as the reviewer has decided, unless you allow us to keep it. A rejected video is always deleted.",
      "Points are kept until you withdraw or the project ends. Points of rejected clips are kept but never used for training.",
    ],
  },
  {
    title: "Your rights",
    lines: [
      "You can withdraw at any time, without a reason, with the withdrawal code you get after you agree. Your videos and points are then deleted, and your clips are left out of every later export.",
      "Withdrawing does not undo what was lawful before. A model that was already trained cannot unlearn your clips, and copies exported earlier are marked for removal by hand.",
      `You can also ask to see, correct or delete your data, or object to its use, at ${CONTACT}. Without your withdrawal code we cannot tell which clips are yours.`,
      "You can complain to Kenya’s Office of the Data Protection Commissioner at odpc.go.ke.",
    ],
  },
  {
    title: "Age",
    lines: [
      "You must be 18 or older. Under section 33 of Kenya’s Data Protection Act, 2019, a child’s data needs consent from a parent or guardian, and we have no way to check that yet.",
    ],
  },
];

/** What each checkbox says. None may be ticked in advance. */
export const CONSENT_TEXT: Record<ConsentKey, string> = {
  review: "Gesturely’s reviewers, currently the project lead, may watch my videos and see my hand, body and face points.",
  modelTraining: "My points and clips may be used to train and test Gesturely’s models.",
  crossBorderStorage: "My data may be stored, encrypted, on Cloudflare and Neon servers outside Kenya. I have read about the risks above.",
  videoRetention: "Optional: keep my videos after they were reviewed, so they can be checked again or used with better tracking later.",
  openDataset: "Optional: my points, never my videos, may be part of a future open dataset. Once published, copies cannot be taken back.",
};

/** The exact words someone agrees to. Its SHA-256 is stored with the consent. */
export const termsText = (): string =>
  [
    `Gesturely contribution notice, version ${TERMS_VERSION}`,
    "Draft. Not reviewed by a lawyer.",
    ...TERMS.flatMap(({ title, lines }) => ["", title, ...lines.map((line) => `- ${line}`)]),
    "",
    "What you can agree to",
    ...Object.values(CONSENT_TEXT).map((text) => `- ${text}`),
    "",
  ].join("\n");

/** Works in browsers and on the server. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
