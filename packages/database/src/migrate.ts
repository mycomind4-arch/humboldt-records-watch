import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { createPool } from "./pool.js";

const migrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../migrations");
const migrations = ["001_foundation", "002_audit_chain"] as const;

async function ensureMigrationTable(pool: Pool): Promise<void> {
  await pool.query(`
    create table if not exists schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    )
  `);
}

export async function migrate(pool: Pool): Promise<void> {
  await ensureMigrationTable(pool);
  for (const version of migrations) {
    const applied = await pool.query("select 1 from schema_migrations where version = $1", [version]);
    if (applied.rowCount) continue;
    const sql = await readFile(resolve(migrationDirectory, `${version}.sql`), "utf8");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("insert into schema_migrations(version) values ($1)", [version]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function migrateDown(pool: Pool): Promise<void> {
  await ensureMigrationTable(pool);
  const result = await pool.query<{ version: string }>(
    "select version from schema_migrations order by applied_at desc, version desc",
  );
  for (const row of result.rows) {
    const sql = await readFile(resolve(migrationDirectory, `${row.version}.down.sql`), "utf8");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("delete from schema_migrations where version = $1", [row.version]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const pool = createPool(databaseUrl);
  try {
    if (process.argv[2] === "down") await migrateDown(pool);
    else await migrate(pool);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
