import "server-only";

/** Everything the online portal needs. Names only are ever reported, never values. */
export const CLOUD_KEYS = [
  "DATABASE_URL", "R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "BETTER_AUTH_SECRET", "REVIEWER_EMAILS",
  // The notice must say who is responsible before anyone outside the team can agree to it.
  "NEXT_PUBLIC_CONTRIBUTE_ENTITY", "NEXT_PUBLIC_CONTRIBUTE_EMAIL",
] as const;
type Env = Record<string, string | undefined>;

export const LOCAL_REVIEWER = "reviewer@gesturely.test";

export type PortalConfig =
  | { mode: "cloud"; env: Record<(typeof CLOUD_KEYS)[number], string> }
  | { mode: "local" }
  | { mode: "off"; reason: string; missing: string[] };

const list = (text: string | undefined) => (text ?? "").split(",").map((part) => part.trim()).filter(Boolean);

/**
 * Online only when every key is set. The local test copy needs an explicit switch outside development
 * and never runs on Vercel, so a half-finished setup is switched off instead of quietly using it.
 */
export function portalConfig(env: Env = process.env): PortalConfig {
  const missing = CLOUD_KEYS.filter((key) => !env[key]?.trim());
  const wantsLocal = env.PORTAL_LOCAL === "1";
  if (!missing.length && !wantsLocal) {
    if (env.BETTER_AUTH_SECRET!.length < 32) return { mode: "off", reason: "BETTER_AUTH_SECRET is shorter than 32 characters", missing: [] };
    return { mode: "cloud", env: Object.fromEntries(CLOUD_KEYS.map((key) => [key, env[key]!.trim()])) as never };
  }
  const local = !env.VERCEL && (wantsLocal || (env.NODE_ENV === "development" && missing.length === CLOUD_KEYS.length));
  return local ? { mode: "local" } : { mode: "off", reason: "The portal is not set up", missing };
}

export const reviewerEmails = (env: Env = process.env): string[] =>
  portalConfig(env).mode === "local" ? [LOCAL_REVIEWER] : list(env.REVIEWER_EMAILS).map((email) => email.toLowerCase());

export const inviteCodes = (env: Env = process.env): string[] => list(env.CONTRIBUTE_INVITE_CODES);
