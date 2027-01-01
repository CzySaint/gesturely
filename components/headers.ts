// Page titles, shared with the loading screens so nothing moves when a page arrives.
export const HEADERS = {
  record: {
    title: "Record signs",
    intro: "Collect signing to train on, with the signer’s consent. Only points are saved, never video.",
  },
  teach: {
    title: "Teach it a sign",
    intro: "Show a sign three times and this browser will recognize it. Nothing leaves the device.",
  },
  demo: {
    title: "Try it on a phone",
    intro: "Scan the code, allow the camera, follow the three steps. There is nothing to install.",
  },
  glasses: {
    title: "Captions through glasses",
    intro: "How captions could look beside the hands. No glasses have been built.",
  },
  flow: {
    title: "Pipeline",
    intro: "What each step is doing right now. Everything runs in this browser except the optional online step.",
  },
  workspace: {
    title: "Workspace",
    intro: "Every reading, check and training result in one place. A dash means it has not been measured.",
  },
} as const;
