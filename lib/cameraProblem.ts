export type CameraProblemKind = "insecure" | "unsupported" | "blocked" | "missing" | "busy" | "disconnected" | "tracker";

export interface CameraProblem {
  kind: CameraProblemKind;
  title: string;
  /** What to do, in order */
  steps: string[];
}

const PROBLEMS: Record<CameraProblemKind, Omit<CameraProblem, "kind">> = {
  insecure: {
    title: "This address cannot use the camera",
    steps: [
      "Browsers only allow the camera on https:// addresses and on localhost.",
      "Open the https:// version of this page. On a phone, scan the code on the Demo page of the published site.",
    ],
  },
  unsupported: {
    title: "This browser has no camera access",
    steps: [
      "Open this page in Chrome, Safari, Edge or Firefox.",
      "If it opened inside another app, choose “Open in browser” from that app’s menu.",
    ],
  },
  blocked: {
    title: "The camera is blocked",
    steps: [
      "Select the camera or lock icon next to the address and allow the camera for this site.",
      "On an iPhone, also check Settings, then Apps, Safari, Camera.",
      "Press Start camera again.",
    ],
  },
  missing: {
    title: "No camera was found",
    steps: ["Connect a camera, or open this page on a phone.", "Press Start camera again."],
  },
  busy: {
    title: "Another app is using the camera",
    steps: ["Close video calls and other tabs that use the camera.", "Press Start camera again."],
  },
  disconnected: {
    title: "The camera was disconnected",
    steps: ["Check the cable, or close the app that took the camera.", "Press Start camera again."],
  },
  tracker: {
    title: "Hand tracking could not run",
    steps: [
      "No signs are being detected. The camera itself works.",
      "Close other heavy tabs and press Start camera again.",
      "On the first visit, tracking needs a connection to download its files.",
    ],
  },
};

export const cameraProblem = (kind: CameraProblemKind): CameraProblem => ({ kind, ...PROBLEMS[kind] });

/** Names the problem from a getUserMedia error. */
export function fromCameraError(error: unknown): CameraProblem {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotFoundError" || name === "OverconstrainedError") return cameraProblem("missing");
  if (name === "NotReadableError" || name === "AbortError") return cameraProblem("busy");
  return cameraProblem("blocked");
}
