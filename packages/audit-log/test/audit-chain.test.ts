import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, migrate, withTenantTransaction } from "@records-watch/database";
import { appendAuditEvent, verifyAuditChain } from "../src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for audit tests");
const pool = createPool(databaseUrl);
const actorId = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";

async function createTenant(name: string): Promise<string> {
  const result = await pool.query<{ id: string }>("insert into tenants(name) values ($1) returning id", [name]);
  return result.rows[0]!.id;
}

async function append(tenantId: string, action: string) {
  return withTenantTransaction(pool, tenantId, (client) => appendAuditEvent(client, {
    tenantId,
    actorId,
    action,
    targetType: "source",
    targetId: null,
    metadata: { action, nested: { b: 2, a: 1 } },
    occurredAt: new Date(`2026-07-19T08:00:0${action.length % 9}Z`),
  }));
}

async function disableImmutability(): Promise<void> {
  await pool.query("alter table audit_events disable trigger audit_events_immutable");
}
async function enableImmutability(): Promise<void> {
  await pool.query("alter table audit_events enable trigger audit_events_immutable");
}

beforeAll(async () => {
  await migrate(pool);
});

beforeEach(async () => {
  await pool.query("truncate audit_events, tenants cascade");
});

afterAll(async () => {
  await pool.end();
});

describe("tenant audit chain", () => {
  it("appends sequential events and verifies the chain", async () => {
    const tenantId = await createTenant("sequential");
    const first = await append(tenantId, "source.created");
    const second = await append(tenantId, "source.updated");
    expect(first.sequence).toBe(1);
    expect(second.sequence).toBe(2);
    expect(second.previousHash).toBe(first.eventHash);
    const verification = await withTenantTransaction(pool, tenantId, (client) => verifyAuditChain(client, tenantId));
    expect(verification).toEqual({ valid: true, eventCount: 2 });
  });

  it("serializes concurrent appends per tenant", async () => {
    const tenantId = await createTenant("concurrent");
    const run = async (action: string) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
        const event = await appendAuditEvent(client, {
          tenantId, actorId, action, targetType: "source", targetId: null, metadata: {},
        });
        await client.query("commit");
        return event;
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    };
    const events = await Promise.all([run("one"), run("two")]);
    expect(events.map((event) => event.sequence).sort()).toEqual([1, 2]);
    const verification = await withTenantTransaction(pool, tenantId, (client) => verifyAuditChain(client, tenantId));
    expect(verification.valid).toBe(true);
  });

  it("rejects update and delete", async () => {
    const tenantId = await createTenant("immutable");
    const event = await append(tenantId, "created");
    await expect(pool.query("update audit_events set action = 'changed' where id = $1", [event.id])).rejects.toThrow(/append-only/);
    await expect(pool.query("delete from audit_events where id = $1", [event.id])).rejects.toThrow(/append-only/);
  });

  it("detects a modified payload", async () => {
    const tenantId = await createTenant("payload");
    const event = await append(tenantId, "created");
    await disableImmutability();
    try {
      await pool.query("update audit_events set metadata = '{\"changed\":true}' where id = $1", [event.id]);
    } finally {
      await enableImmutability();
    }
    const verification = await withTenantTransaction(pool, tenantId, (client) => verifyAuditChain(client, tenantId));
    expect(verification).toMatchObject({ valid: false, reason: "invalid_hash" });
  });

  it("detects a broken predecessor link", async () => {
    const tenantId = await createTenant("link");
    await append(tenantId, "first");
    const second = await append(tenantId, "second");
    await disableImmutability();
    try {
      await pool.query("update audit_events set previous_hash = $1 where id = $2", ["f".repeat(64), second.id]);
    } finally {
      await enableImmutability();
    }
    const verification = await withTenantTransaction(pool, tenantId, (client) => verifyAuditChain(client, tenantId));
    expect(verification).toMatchObject({ valid: false, reason: "invalid_link" });
  });

  it("detects a skipped sequence", async () => {
    const tenantId = await createTenant("sequence");
    await append(tenantId, "first");
    const second = await append(tenantId, "second");
    await disableImmutability();
    try {
      await pool.query("update audit_events set sequence = 3 where id = $1", [second.id]);
    } finally {
      await enableImmutability();
    }
    const verification = await withTenantTransaction(pool, tenantId, (client) => verifyAuditChain(client, tenantId));
    expect(verification).toMatchObject({ valid: false, reason: "invalid_sequence" });
  });
});
