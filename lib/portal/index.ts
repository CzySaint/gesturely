import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setReviewer } from "@/db/reviewer.mjs";
import { createAuth, type ReviewerAuth } from "./auth";
import { LOCAL_REVIEWER, portalConfig, reviewerEmails } from "./config";
import { localDb, neonDb } from "./db";
import { Refusal, type Portal } from "./service";
import { LocalStorage, r2Storage } from "./storage";

export type RunningPortal = Portal & { auth: ReviewerAuth; mode: "cloud" | "local" };

export const LOCAL_FOLDER = ".portal-local";

/** One per process: routes are bundled apart, and two copies of the local database would damage it. */
const shared = globalThis as { gesturelyPortal?: Promise<RunningPortal> };

export function getPortal(): Promise<RunningPortal> {
  const config = portalConfig();
  if (config.mode === "off") return Promise.reject(new Refusal(503, "Contributions are not set up on this site yet."));
  shared.gesturelyPortal ??= (config.mode === "cloud" ? startCloud(config.env) : startLocal()).catch((error) => {
    shared.gesturelyPortal = undefined;
    throw error;
  });
  return shared.gesturelyPortal;
}

async function startCloud(env: Extract<ReturnType<typeof portalConfig>, { mode: "cloud" }>["env"]): Promise<RunningPortal> {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const baseURL = process.env.BETTER_AUTH_URL || (host ? `https://${host}` : undefined);
  if (!baseURL) throw new Refusal(503, "Contributions are not set up on this site yet.");
  const db = neonDb(env.DATABASE_URL);
  const storage = r2Storage({
    accountId: env.R2_ACCOUNT_ID, bucket: env.R2_BUCKET, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  });
  return { mode: "cloud", db, storage, auth: createAuth({ pool: db.pool, secret: env.BETTER_AUTH_SECRET, baseURL }) };
}

/** Everything in a git-ignored folder, with a test reviewer whose password is made up on the first start. */
async function startLocal(): Promise<RunningPortal> {
  const folder = path.join(process.cwd(), LOCAL_FOLDER);
  await mkdir(folder, { recursive: true });
  await claim(path.join(folder, "in-use-by"));
  const secret = await once(path.join(folder, "secret"), () => randomBytes(32).toString("hex"));
  const password = await once(path.join(folder, "reviewer-password"), () => randomBytes(9).toString("base64url"));
  const db = await localDb(path.join(folder, "database"));
  const auth = createAuth({ pool: db.pool, secret });
  const [known] = await db.query('select 1 from "user" where email = $1', [LOCAL_REVIEWER]);
  if (!known) await setReviewer(auth.auth, LOCAL_REVIEWER, password);
  return { mode: "local", db, storage: new LocalStorage(path.join(folder, "files")), auth };
}

async function once(file: string, make: () => string): Promise<string> {
  try {
    return (await readFile(file, "utf8")).trim();
  } catch {
    const text = make();
    await writeFile(file, `${text}\n`, { mode: 0o600 });
    return text;
  }
}

/** The local database allows one process at a time. */
async function claim(file: string): Promise<void> {
  const other = Number(await readFile(file, "utf8").catch(() => ""));
  if (other && other !== process.pid && running(other)) {
    throw new Refusal(503, "Another Gesturely server on this computer is using the local test data. Stop that one first.");
  }
  await writeFile(file, String(process.pid));
}
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export interface Reviewer {
  id: string;
  email: string;
}
/** The test reviewer must not be reachable through a tunnel such as ngrok or from the same Wi-Fi. */
export const onThisComputer = (headers: Headers): boolean =>
  /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(headers.get("x-forwarded-host") ?? headers.get("host") ?? "");

/** 401 without a session, 403 for an account that is not on the list. Every admin route starts here. */
export async function requireReviewer(headers: Headers): Promise<{ portal: RunningPortal; reviewer: Reviewer }> {
  const portal = await getPortal();
  if (portal.mode === "local" && !onThisComputer(headers)) {
    throw new Refusal(403, "The local test copy can only be reviewed on this computer, at http://localhost.");
  }
  const session = await portal.auth.auth.api.getSession({ headers });
  if (!session) throw new Refusal(401, "Sign in as a reviewer first.");
  const { id, email } = session.user;
  if (!reviewerEmails().includes(email.toLowerCase())) throw new Refusal(403, "This account is not allowed to review.");
  return { portal, reviewer: { id, email } };
}
