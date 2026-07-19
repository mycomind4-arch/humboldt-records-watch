import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, migrate, migrateDown } from "../src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for database tests");
const pool = createPool(databaseUrl);

beforeAll(async () => {
  await pool.query("drop schema public cascade; create schema public");
});

afterAll(async () => {
  await pool.end();
});

describe("database migrations", () => {
  it("creates Slice 1 tables and supports down/up", async () => {
    await migrate(pool);
    const result = await pool.query<{ table_name: string }>(`
      select table_name from information_schema.tables where table_schema = 'public'
    `);
    const names = new Set(result.rows.map((row) => row.table_name));
    for (const table of [
      "tenants","users","sources","search_jobs","search_runs","raw_observations",
      "document_captures","normalized_records","record_observations","change_events","audit_events",
    ]) expect(names.has(table)).toBe(true);

    for (const signature of [
      "public.resolve_provisioned_user(text)",
      "public.list_schedulable_tenants()",
      "public.list_queue_tenants(text)",
    ]) {
      expect(
        (await pool.query<{ name: string | null }>("select to_regprocedure($1) as name", [signature]))
          .rows[0]?.name,
      ).not.toBeNull();
    }

    await migrateDown(pool);
    expect((await pool.query("select to_regclass('public.sources') as name")).rows[0]?.name).toBeNull();
    expect(
      (await pool.query("select to_regprocedure('public.resolve_provisioned_user(text)') as name"))
        .rows[0]?.name,
    ).toBeNull();
    await migrate(pool);
    expect((await pool.query("select to_regclass('public.sources') as name")).rows[0]?.name).toBe("sources");
  });
});
