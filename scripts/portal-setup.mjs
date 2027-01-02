// Sets up the online contribution portal from .env.local: npm run portal:setup
// Creates the tables, checks the private R2 bucket, and sets each reviewer's password.
// It prints names and results only, never values.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { randomUUID } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { betterAuth } from "better-auth";
import pg from "pg";
import { migrate } from "../db/migrate.mjs";
import { setReviewer } from "../db/reviewer.mjs";

const KEYS = ["DATABASE_URL", "BETTER_AUTH_SECRET", "REVIEWER_EMAILS", "R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"];
const missing = KEYS.filter((key) => !process.env[key]?.trim());
if (missing.length) {
  console.error(`Missing in .env.local: ${missing.join(", ")}\nSee docs/STORAGE_SETUP.md.`);
  process.exit(1);
}
const env = Object.fromEntries(KEYS.map((key) => [key, process.env[key].trim()]));
const checkOnly = process.argv.includes("--check");
let failed = false;
const report = (ok, text) => {
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${text}`);
};

// Storage: write, read, refuse a second write, delete, and the browser's permission check.
const r2 = new AwsClient({ service: "s3", region: "auto", accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, retries: 0 });
const url = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}/setup-check/${randomUUID()}.txt`;
try {
  const put = () => r2.fetch(url, { method: "PUT", body: "check", headers: { "content-type": "text/plain", "if-none-match": "*" } });
  const written = await put();
  report(written.ok, `R2: write a test file (${written.status})`);
  if (written.ok) {
    report((await put()).status === 412, "R2: a second write to the same place is refused");
    report((await r2.fetch(url)).ok, "R2: read it back with the key");
    report(!(await fetch(url)).ok, "R2: nobody can read it without the key");
    report((await r2.fetch(url, { method: "DELETE" })).ok, "R2: delete it");
  }
  const site = process.env.BETTER_AUTH_URL?.trim().replace(/\/$/, "") || "http://localhost:3000";
  const preflight = await fetch(url, {
    method: "OPTIONS",
    headers: { Origin: site, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type,if-none-match" },
  });
  report(preflight.ok && Boolean(preflight.headers.get("access-control-allow-origin")), `R2: CORS lets ${site} upload`);
} catch (error) {
  report(false, `R2: not reachable (${error.cause?.code ?? error.name}). Check R2_ACCOUNT_ID.`);
}

const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2, connectionTimeoutMillis: 15_000 });
try {
  if (!checkOnly) {
    // One connection, because each file runs in its own transaction.
    const client = await pool.connect();
    try {
      const added = await migrate((sql) => client.query(sql), async (sql) => (await client.query(sql)).rows);
      report(true, added.length ? `Database: applied ${added.join(", ")}` : "Database: tables are up to date");
    } finally {
      client.release();
    }
    const auth = betterAuth({ database: pool, secret: env.BETTER_AUTH_SECRET, baseURL: "http://localhost", emailAndPassword: { enabled: true, disableSignUp: true } });
    const emails = env.REVIEWER_EMAILS.split(",").map((email) => email.trim()).filter(Boolean);
    for (const [i, email] of emails.entries()) {
      const password = await hidden(`Password for reviewer ${i + 1} of ${emails.length} (12 characters or more, empty to leave it as it is): `);
      if (!password) continue;
      if (password.length < 12 || password.length > 128) report(false, "Reviewer: the password must have 12 to 128 characters");
      else report(true, `Reviewer ${i + 1}: account ${await setReviewer(auth, email, password)}`);
    }
  }
  const { rows } = await pool.query("select (select count(*) from schema_migrations)::int as files, (select count(*) from \"user\")::int as reviewers");
  report(rows[0].files > 0 && rows[0].reviewers > 0, `Database: ${rows[0].files} schema files applied, ${rows[0].reviewers} reviewer accounts`);
} catch (error) {
  // Messages of the driver can hold the host name, so only the code is shown.
  report(false, `Database: failed (${error.code ?? error.name}). Check DATABASE_URL.`);
} finally {
  await pool.end();
}
process.exit(failed ? 1 : 0);

/** Asks without showing what is typed. */
function hidden(question) {
  process.stdout.write(question);
  const silent = new Writable({ write: (chunk, encoding, done) => done() });
  const input = createInterface({ input: process.stdin, output: silent, terminal: true });
  return new Promise((resolve) =>
    input.question("", (answer) => {
      input.close();
      process.stdout.write("\n");
      resolve(answer);
    })
  );
}
