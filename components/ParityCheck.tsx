"use client";

import { useState } from "react";
import { checkParity, PARITY_LIMIT } from "@/lib/parityCheck";
import { Badge } from "./ui/Badge";
import { DataRows, Section } from "./ui/Layout";
import { Notice } from "./ui/Notice";
import { SkeletonGroup, SkeletonRows } from "./ui/Skeleton";

type State = { status: "idle" | "running" | "failed" } | { status: "done"; result: Awaited<ReturnType<typeof checkParity>> };

/** Runs the real comparison in this browser. Nothing is shown until it has. */
export function ParityCheck() {
  const [state, setState] = useState<State>({ status: "idle" });
  const run = async () => {
    setState({ status: "running" });
    try {
      setState({ status: "done", result: await checkParity() });
    } catch {
      setState({ status: "failed" });
    }
  };
  return (
    <Section
      title="Parity with the training code"
      aside={
        state.status === "done" &&
        (state.result.passed ? <Badge live tone="ready" icon="ok">Match</Badge> : <Badge live tone="error" icon="warning">Do not match</Badge>)
      }
    >
      <p className="text-sm text-soft">
        A model only works if this browser prepares hand points as the training code does. This prepares saved test frames here and
        compares every value with the saved reference. The Python code is tested against the same reference with npm run parity.
      </p>
      <button type="button" className="key my-3" onClick={run} disabled={state.status === "running"}>
        {state.status === "running" ? "Comparing…" : state.status === "done" ? "Compare again" : "Compare now"}
      </button>
      {state.status === "running" && <SkeletonGroup label="the comparison"><SkeletonRows rows={4} /></SkeletonGroup>}
      {state.status === "failed" && <Notice kind="error" title="The comparison could not run"><p>The test frames did not load. Check the connection and try again.</p></Notice>}
      {state.status === "done" && (
        <DataRows
          rows={[
            ["Frames", String(state.result.frames)],
            ["Values compared", String(state.result.values)],
            ["Largest difference", state.result.maxDiff === 0 ? "0, identical" : state.result.maxDiff.toExponential(2)],
            ["Allowed", PARITY_LIMIT.toExponential(0)],
          ]}
        />
      )}
    </Section>
  );
}
