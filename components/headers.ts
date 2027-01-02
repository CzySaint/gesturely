// Page titles, shared with the loading screens so nothing moves when a page arrives.
export const HEADERS = {
  record: {
    title: "Record signs",
    intro: "Collect signing to train on, with the signer’s consent. Only points are saved, never video.",
  },
  contribute: {
    title: "Contribute signs",
    intro: "Record short clips that help Gesturely learn. Unlike the rest of the app, this page sends video, and only after you agree.",
  },
  withdraw: {
    title: "Withdraw your contribution",
    intro: "End your consent and delete your videos and points. You do not have to give a reason.",
  },
  review: {
    title: "Review clips",
    intro: "Check each contribution before it can be used. Every opened video and every decision is logged.",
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
