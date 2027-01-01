/** Slowest camera frame rate assumed when a browser cannot say when a new frame arrives */
const FALLBACK_FRAME_MS = 33;

export type FrameScheduler = "requestVideoFrameCallback" | "requestAnimationFrame";

/** Which of the two ways below this browser uses. */
export const frameScheduler = (video: HTMLVideoElement): FrameScheduler =>
  "requestVideoFrameCallback" in video ? "requestVideoFrameCallback" : "requestAnimationFrame";

/**
 * Calls `onFrame` for every new camera frame. Returns a function that stops it.
 *
 * requestVideoFrameCallback fires exactly once per frame. Older browsers (Samsung Internet
 * 12, Opera 68, old WebViews) lack it, so they check video.currentTime on every screen
 * refresh. On a camera stream currentTime can advance without a new frame, so that path is
 * also limited to a normal camera's speed. `onRepeat` is called for each refresh it skips because
 * the picture had not changed.
 */
export function onVideoFrames(video: HTMLVideoElement, onFrame: () => void, onRepeat?: () => void): () => void {
  let handle = 0;
  if ("requestVideoFrameCallback" in video) {
    const tick = () => {
      handle = video.requestVideoFrameCallback(tick);
      onFrame();
    };
    handle = video.requestVideoFrameCallback(tick);
    return () => video.cancelVideoFrameCallback(handle);
  }

  const element = video as HTMLVideoElement;
  let lastTime = -1;
  let lastFrameAt = -Infinity;
  const tick = (now: number) => {
    handle = requestAnimationFrame(tick);
    if (element.readyState < 2) return;
    if (element.currentTime === lastTime) return onRepeat?.();
    // A small tolerance keeps a 30 FPS camera at 30 on a 60 Hz screen.
    if (now - lastFrameAt < FALLBACK_FRAME_MS - 4) return;
    lastTime = element.currentTime;
    lastFrameAt = now;
    onFrame();
  };
  handle = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(handle);
}
