import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, migrate } from "../src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for database tests");
const pool = createPool(databaseUrl);

beforeAll(async () => {
  await migrate(pool);
  await pool.query("do $$ begin create role records_watch_app nologin; exception when duplicate_object then null; end $$");
  await pool.query("grant usage on schema public to records_watch_app");
  await pool.query("grant select, insert, update, delete on all tables in schema public to records_watch_app");
});

afterAll(async () => {
  await pool.end();
});

describe("tenant row-level security", () => {
  it("hides and protects rows owned by another tenant", async () => {
    const tenantA = (await pool.query<{ id: string }>("insert into tenants(name) values ('A') returning id")).rows[0]!.id;
    const tenantB = (await pool.query<{ id: string }>("insert into tenants(name) values ('B') returning id")).rows[0]!.id;
    await pool.query(`insert into sources(tenant_id,name,agency,source_type,base_url,adapter_id,adapter_version,access_level,health_status,crawl_policy)
      values ($1,'A source','County','agenda','https://example.test/a','civicplus-agenda-rss','1.0.0','public','healthy','{}'),
             ($2,'B source','County','agenda','https://example.test/b','civicplus-agenda-rss','1.0.0','public','healthy','{}')`, [tenantA, tenantB]);

    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("set local role records_watch_app");
      await client.query("select set_config('app.tenant_id', $1, true)", [tenantA]);
      const visible = await client.query<{ name: string }>("select name from sources order by name");
      expect(visible.rows.map((row) => row.name)).toEqual(["A source"]);
      const update = await client.query("update sources set health_status = 'degraded' where tenant_id = $1", [tenantB]);
      expect(update.rowCount).toBe(0);
      await client.query("rollback");
    } finally {
      client.release();
    }
  });
});
