import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  sql?: ReturnType<typeof postgres>;
  db?: ReturnType<typeof drizzle<typeof schema>>;
};

function createClient() {
  let url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  let isLocalhost = false;
  try {
    const parsedUrl = new URL(url);
    isLocalhost = /^(localhost|127\.0\.0\.1|::1)$/i.test(parsedUrl.hostname);
  } catch {
    // If URL parsing fails, let postgres-js handle it
  }
  const isSslDisabled =
    /[?&]sslmode=disable/i.test(url) ||
    (isLocalhost && !/[?&]sslmode=require/i.test(url));
  const lacksSslMode = !/[?&]sslmode=/i.test(url);
  if (lacksSslMode && !isSslDisabled) {
    url += url.includes("?") ? "&sslmode=require" : "?sslmode=require";
  }
  // Dashboard SSR + layout + concurrent link prefetches issue ~8-10 queries in parallel;
  // max_pipeline: 1 disables postgres-js multi-query socket pipelining, which otherwise
  // stalls/deadlocks against Supabase Supavisor transaction pooler (:6543) when concurrent
  // queries exceed the pool size.
  const defaultMax = process.env.VERCEL ? 8 : 10;
  const max = process.env.DB_MAX_CONNECTIONS
    ? parseInt(process.env.DB_MAX_CONNECTIONS, 10)
    : defaultMax;
  const sslCa = process.env.DB_SSL_CA?.replace(/\\n/g, "\n");
  const sslConfig = isSslDisabled
    ? false
    : sslCa
      ? { rejectUnauthorized: true, ca: sslCa }
      : "require";
  return postgres(url, {
    prepare: false,
    fetch_types: false,
    max,
    max_pipeline: 1,
    idle_timeout: 20,
    max_lifetime: 60 * 30,
    keep_alive: 30,
    connect_timeout: 30,
    ssl: sslConfig,
    // statement_timeout keeps a runaway report from holding a pooled connection.
    // lock_timeout fails a blocked session read in seconds so it can be retried,
    // instead of sitting until the 45s statement cap.
    // idle_in_transaction_session_timeout drops a leaked transaction that would
    // otherwise block the session lookup.
    connection: {
      statement_timeout: 45000,
      lock_timeout: 8000,
      idle_in_transaction_session_timeout: 20000,
    },
  } as unknown as postgres.Options<Record<string, never>>);
}

export const sql = globalForDb.sql ?? createClient();
globalForDb.sql = sql;

export const db = globalForDb.db ?? drizzle(sql, { schema });
globalForDb.db = db;

export type Database = typeof db;

export { isTransientDbError } from "@/lib/errors";
import { isTransientDbError } from "@/lib/errors";

export async function withTransientDbRetry<T>(
  fn: () => Promise<T>,
  retries = 2,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= retries || !isTransientDbError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw lastError;
}

export async function pingDatabase() {
  await sql`select 1`;
  return true;
}
