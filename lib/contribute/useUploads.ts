"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { queueClip, queuedClips, sendClip, toQueued, unqueueClip, UploadError } from "./queue";
import type { RecordedClip } from "./useClipRecorder";

/** Waits between tries, in seconds */
const WAITS = [3, 10, 30, 60];

export interface Uploads {
  /** Clips kept in this browser that the server does not have yet */
  waiting: number;
  /** Share of the current clip that was sent, or null when nothing is being sent */
  progress: number | null;
  problem: string | null;
}

/** Sends kept clips one after the other, and tries again after a problem or when the connection returns. */
export function useUploads({ active, onSent, onLocked }: { active: boolean; onSent: (key: string) => void; onLocked: () => void }) {
  const [state, setState] = useState<Uploads>({ waiting: 0, progress: null, problem: null });
  const running = useRef(false);
  const tries = useRef(0);
  const timer = useRef(0);
  const latest = useRef({ active, onSent, onLocked });
  latest.current = { active, onSent, onLocked };

  const run = useCallback(async () => {
    if (running.current || !latest.current.active) return;
    running.current = true;
    window.clearTimeout(timer.current);
    try {
      for (;;) {
        const [next, ...rest] = await queuedClips();
        setState((old) => ({ ...old, waiting: rest.length + (next ? 1 : 0), progress: next ? 0 : null }));
        if (!next || !latest.current.active) break;
        try {
          await sendClip(next, (progress) => setState((old) => ({ ...old, progress })));
          tries.current = 0;
          await unqueueClip(next.id);
          setState((old) => ({ ...old, problem: null }));
          latest.current.onSent(`${next.request.category}:${next.request.label}`);
        } catch (error) {
          const failed = error instanceof UploadError ? error : new UploadError("The clip could not be sent.", true);
          if (!failed.retry) await unqueueClip(next.id);
          setState((old) => ({ ...old, problem: failed.retry ? failed.message : `One clip was not accepted: ${failed.message}` }));
          if (failed.status === 401) {
            latest.current.onLocked();
            break;
          }
          if (failed.retry) {
            timer.current = window.setTimeout(() => void run(), WAITS[Math.min(tries.current, WAITS.length - 1)] * 1000);
            tries.current += 1;
            break;
          }
        }
      }
    } catch {
      setState((old) => ({ ...old, problem: "This browser is blocking local storage, so clips cannot be kept. Leave private browsing or allow site data." }));
    } finally {
      running.current = false;
      setState((old) => ({ ...old, progress: null }));
    }
  }, []);

  useEffect(() => {
    if (active) void run();
    const online = () => void run();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      window.clearTimeout(timer.current);
    };
  }, [active, run]);

  const add = useCallback(async (recorded: RecordedClip) => {
    await queueClip(toQueued(recorded));
    setState((old) => ({ ...old, waiting: old.waiting + 1 }));
    void run();
  }, [run]);

  return { ...state, add, retry: run };
}
