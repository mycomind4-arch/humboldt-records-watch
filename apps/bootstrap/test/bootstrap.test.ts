import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, migrate } from "@records-watch/database";
import { bootstrapRecordsWatch } from "../src/bootstrap.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for bootstrap tests");
const pool = createPool(databaseUrl);
const suffix = Date.now().toString(36);
const tenantName = `Bootstrap Tenant ${suffix}`;
const subject = `bootstrap-subject-${suffix}`;

beforeAll(async () => {
  await migrate(pool);
});

afterAll(async () => {
  await pool.end();
});

describe("deployment bootstrap", () => {
  it("creates the tenant, provisioned user, and Humboldt source exactly once", async () => {
    const input = {
      tenantName,
      oidcSubject: subject,
      email: `analyst-${suffix}@example.test`,
      displayName: "Local Records Analyst",
      role: "analyst" as const,
    };
    const first = await bootstrapRecordsWatch(pool, input);
    const second = await bootstrapRecordsWatch(pool, input);

    expect(first.createdTenant).toBe(true);
    expect(first.createdUser).toBe(true);
    expect(second).toMatchObject({
      tenantId: first.tenantId,
      userId: first.userId,
      sourceId: first.sourceId,
      createdTenant: false,
      createdUser: false,
    });

    const tenants = await pool.query<{ count: string }>(
      "select count(*) from tenants where name = $1",
      [tenantName],
    );
    const users = await pool.query<{ count: string }>(
      "select count(*) from users where tenant_id = $1 and oidc_subject = $2",
      [first.tenantId, subject],
    );
    const sources = await pool.query<{ count: string }>(
      "select count(*) from sources where tenant_id = $1",
      [first.tenantId],
    );
    expect(Number(tenants.rows[0]?.count)).toBe(1);
    expect(Number(users.rows[0]?.count)).toBe(1);
    expect(Number(sources.rows[0]?.count)).toBe(1);
  });
});
