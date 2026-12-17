import { Pool } from "pg";
import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import { randomUUID } from "crypto";
import { env } from "./env.js";

/**
 * Database access layer.
 * Production / normal dev: real `pg` Pool from DATABASE_URL.
 * Local test/demo only: ALLOW_INMEMORY_DB=true uses pg-mem (devDependency),
 * ephemeral, forbidden in production (assertRuntimeConfig enforces).
 */
export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  release(): void;
}
export interface Db {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
  connect(): Promise<DbClient>;
  end(): Promise<void>;
}

let impl: Db | null = null;
let initPromise: Promise<Db> | null = null;

async function createImpl(): Promise<Db> {
  if (env.allowInMemoryDb) {
    const specifier = "pg-mem";
    const mod = (await import(specifier)) as any;
    const db = mod.newDb();
    db.public.registerFunction({
      name: "gen_random_uuid",
      returns: mod.DataType.uuid,
      implementation: () => randomUUID(),
      impure: true,
    });
    const { Pool: MemPool } = db.adapters.createPg();
    return new MemPool() as Db;
  }
  if (!env.databaseUrl) {
    throw new Error(
      "DATABASE_URL is not set. Set it, or set ALLOW_INMEMORY_DB=true for local test/demo only."
    );
  }
  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl:
      env.isProduction || /sslmode=require/.test(env.databaseUrl)
        ? { rejectUnauthorized: false }
        : undefined,
    max: Number(process.env.PG_POOL_MAX || 10),
  });
  return pool as unknown as Db;
}

export async function getDb(): Promise<Db> {
  if (impl) return impl;
  if (!initPromise) initPromise = createImpl();
  impl = await initPromise;
  return impl;
}

/** Test hook: inject an ephemeral pool (e.g. pg-mem). */
export function setDbForTests(db: Db | null): void {
  impl = db;
  initPromise = db ? Promise.resolve(db) : null;
}

const pool: Db = {
  async query(text, params) {
    const db = await getDb();
    return db.query(text, params);
  },
  async connect() {
    const db = await getDb();
    return db.connect() as Promise<PoolClient & DbClient>;
  },
  async end() {
    if (impl) await impl.end();
    impl = null;
    initPromise = null;
  },
};

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export default pool;
