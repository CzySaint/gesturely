"use client";

import { useHealth } from "@/lib/health";
import { Badge } from "./ui/Badge";
import { Skeleton, SkeletonGroup } from "./ui/Skeleton";

/** Whether this server has an online model right now, from /api/health. */
export function OnlineBadge() {
  const { status, health, retry } = useHealth();
  if (status === "checking") return <SkeletonGroup label="the online service"><Skeleton className="h-6 w-32" /></SkeletonGroup>;
  if (status === "unreachable") {
    return (
      <span className="flex flex-wrap items-center gap-x-3">
        <Badge tone="caution" icon="offline">Cannot be reached</Badge>
        <button type="button" className="link text-sm" onClick={retry}>Check again</button>
      </span>
    );
  }
  return health.translate.online ? (
    <>
      <Badge tone="ready" icon="ok">Set up on this server</Badge>
      <span className="block text-sm text-soft">{health.translate.model}</span>
    </>
  ) : (
    <Badge tone="off" icon="off">Off on this server</Badge>
  );
}
