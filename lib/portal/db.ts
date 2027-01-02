import "server-only";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { Pool, type PoolClient } from "pg";
import { migrate } from "@/db/migrate.mjs";

export type Row = Record<string, unknown>;
export interface Queryable {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Queryable {
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
  /** For Better Auth, which wants a pool from the pg package */
  pool: Pool;
}

export function neonDb(connectionString: string): Db {
  // Each serverless instance keeps its own pool. Use Neon's pooled address (-pooler) in DATABASE_URL.
  const pool = new Pool({ connectionString, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
  pool.on("error", () => console.error("portal: an idle database connection closed"));
  const on = (target: Pool | PoolClient): Queryable => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await target.query(sql, params)).rows as T[],
  });
  return {
    ...on(pool),
    pool,
    transaction: async (work) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await work(on(client));
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

/** Real Postgres inside this process, for trying everything without an account. `folder` keeps it on disk. */
export async function localDb(folder?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (folder) await mkdir(path.dirname(folder), { recursive: true });
  const lite = new PGlite(folder);
  const on = (target: PGlite | Transaction): Queryable => ({
    query: async <T>(sql: string, params: unknown[] = []) => (await target.query<T>(sql, params)).rows,
  });
  await migrate((sql: string) => lite.exec(sql), (sql: string) => on(lite).query(sql));
  return { ...on(lite), pool: poolOver(lite), transaction: (work) => lite.transaction((tx) => work(on(tx))) as never };
}

/** The small part of a pg pool that Better Auth's query builder calls. */
function poolOver(lite: PGlite): Pool {
  const query = async (query: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
    const text = typeof query === "string" ? query : query.text;
    const result = await lite.query(text, values ?? (typeof query === "string" ? [] : query.values) ?? []);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length, command: text.trim().split(/\s/, 1)[0].toUpperCase() };
  };
  return { query, options: {}, connect: async () => ({ query, release() {} }), end: async () => {} } as unknown as Pool;
}
