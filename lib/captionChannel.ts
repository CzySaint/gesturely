// Lets the glasses concept page in another tab or window show what /live is translating.
// Messages stay inside this browser.
const NAME = "gesturely-caption";

export function publishCaption(text: string): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(NAME);
  channel.postMessage({ text });
  channel.close();
}

export function onCaption(listener: (text: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(NAME);
  channel.onmessage = ({ data }) => listener(String(data?.text ?? ""));
  return () => channel.close();
}
