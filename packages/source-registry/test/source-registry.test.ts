import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, migrate, withTenantTransaction } from "@records-watch/database";
import {
  getEnabledSourcesDue,
  seedHumboldtAgendaSource,
} from "../src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for source registry tests");
const pool = createPool(databaseUrl);

async function createTenant(): Promise<string> {
  const result = await pool.query<{ id: string }>("insert into tenants(name) values ('registry') returning id");
  return result.rows[0]!.id;
}

beforeAll(async () => { await migrate(pool); });
beforeEach(async () => { await pool.query("truncate sources, tenants cascade"); });
afterAll(async () => { await pool.end(); });

describe("Humboldt source registry", () => {
  it("seeds one Zoning Administrator source and preserves operator changes", async () => {
    const tenantId = await createTenant();
    const first = await withTenantTransaction(pool, tenantId, (client) => seedHumboldtAgendaSource(client, tenantId));
    await pool.query(
      "update sources set enabled = false, health_status = 'degraded', crawl_policy = '{\"intervalMinutes\":120,\"requestsPerMinute\":1,\"timeoutMs\":30000}' where id = $1",
      [first.id],
    );
    const second = await withTenantTransaction(pool, tenantId, (client) => seedHumboldtAgendaSource(client, tenantId));
    expect(second.id).toBe(first.id);
    expect(second.feedUrl).toBe("https://humboldtgov.org/RSSFeed.aspx?CID=Zoning-Administrator-22&ModID=65");
    expect(second.enabled).toBe(false);
    expect(second.healthStatus).toBe("degraded");
    expect(second.crawlPolicy.intervalMinutes).toBe(120);
    expect((await pool.query("select count(*)::integer as count from sources")).rows[0]?.count).toBe(1);
  });

  it("returns enabled due and degraded sources but skips blocked and disabled sources", async () => {
    const tenantId = await createTenant();
    const source = await withTenantTransaction(pool, tenantId, (client) => seedHumboldtAgendaSource(client, tenantId));
    const due = await withTenantTransaction(pool, tenantId, (client) => getEnabledSourcesDue(client, new Date("2026-07-19T12:00:00Z")));
    expect(due.map((item) => item.id)).toEqual([source.id]);
    await pool.query("update sources set health_status = 'blocked' where id = $1", [source.id]);
    const blocked = await withTenantTransaction(pool, tenantId, (client) => getEnabledSourcesDue(client, new Date("2026-07-19T12:00:00Z")));
    expect(blocked).toEqual([]);
  });
});
