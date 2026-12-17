import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pool, { query } from "../config/database.js";

/** Versioned migration runner. Tracks schema_migrations, one transaction per file. */
export function migrationsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), "migrations"),
    path.resolve(here, "../../migrations"), // src/db or dist/db -> backend/migrations
    path.resolve(here, "../migrations"),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return candidates[0]!;
}

export async function runMigrations(log: (m: string) => void = console.log): Promise<string[]> {
  // Note: avoid CREATE TABLE IF NOT EXISTS here — pg-mem (test DB) errors
  // when the table already exists; real Postgres handles either form.
  try {
    await query(`SELECT id FROM schema_migrations LIMIT 1`);
  } catch {
    await query(
      `CREATE TABLE schema_migrations (
         id VARCHAR(200) PRIMARY KEY,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
       )`
    );
  }
  const dir = migrationsDir();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const file of files) {
    const done = await query(`SELECT id FROM schema_migrations WHERE id=$1`, [file]);
    if (done.rows.length) {
      log(`skip ${file} (already applied)`);
      continue;
    }
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(`INSERT INTO schema_migrations (id) VALUES ($1)`, [file]);
      await client.query("COMMIT");
      applied.push(file);
      log(`applied ${file}`);
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
    } finally {
      client.release();
    }
  }
  return applied;
}

const isMain = process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]));
if (isMain) {
  runMigrations()
    .then(async () => { console.log("Migrations complete."); await pool.end(); })
    .catch(async (e) => { console.error(e); await pool.end().catch(() => undefined); process.exit(1); });
}
