import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Runs each db/*.sql file once, in order, each in its own transaction.
 * @param {(sql: string) => Promise<unknown>} exec runs SQL that may hold several statements
 * @param {(sql: string) => Promise<Record<string, unknown>[]>} rows runs one query
 * @param {string} [folder]
 * @returns {Promise<string[]>} the files that were new
 */
export async function migrate(exec, rows, folder = path.join(process.cwd(), "db")) {
  await exec("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const applied = new Set((await rows("select name from schema_migrations")).map(({ name }) => name));
  const fresh = (await readdir(folder)).filter((name) => /^\d{4}_\w+\.sql$/.test(name) && !applied.has(name)).sort();
  for (const name of fresh) {
    const sql = await readFile(path.join(folder, name), "utf8");
    try {
      await exec(`begin;\n${sql}\ninsert into schema_migrations (name) values ('${name}');\ncommit;`);
    } catch (error) {
      await exec("rollback").catch(() => {});
      throw error;
    }
  }
  return fresh;
}
