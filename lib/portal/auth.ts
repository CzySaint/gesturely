import "server-only";
import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import type { Pool } from "pg";

/** Stands in for the sender's address, so attempts are limited without storing anyone's IP address. */
const SENDER = "x-gesturely-sender";

export function createAuth({ pool, secret, baseURL }: { pool: Pool; secret: string; baseURL?: string }) {
  const auth = betterAuth({
    database: pool,
    secret,
    // Without an address this is the local test copy, which only answers on this computer.
    baseURL: baseURL ?? { allowedHosts: ["localhost:*", "127.0.0.1:*"], protocol: "http" },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    session: { expiresIn: 7 * 24 * 3600, updateAge: 24 * 3600 },
    rateLimit: { enabled: true, storage: "database" },
    advanced: { ipAddress: { ipAddressHeaders: [SENDER] } },
    databaseHooks: { session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } } },
  });
  return {
    auth,
    handle: (request: Request) => {
      const headers = new Headers(request.headers);
      headers.set(SENDER, hiddenAddress(headers.get("x-forwarded-for")?.split(",")[0].trim() || "local", secret));
      return auth.handler(new Request(request, { headers }));
    },
  };
}
export type ReviewerAuth = ReturnType<typeof createAuth>;

/** A keyed hash, written as an IPv6 address because Better Auth accepts nothing else. */
export function hiddenAddress(address: string, secret: string): string {
  const hash = createHmac("sha256", secret).update(address).digest("hex");
  return `fd${hash.slice(0, 2)}:${hash.slice(2, 30).match(/.{4}/g)!.join(":")}`;
}
