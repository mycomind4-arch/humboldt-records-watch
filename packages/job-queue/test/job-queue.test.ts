import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, migrate, withTenantTransaction } from "@records-watch/database";
import { claimJobs, completeJob, enqueueJob, failJob, jobIdempotencyKey } from "../src/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for queue tests");
const pool = createPool(databaseUrl);

async function fixture(): Promise<{ tenantId: string; sourceId: string }> {
  const tenant = await pool.query<{ id: string }>("insert into tenants(name) values ('queue') returning id");
  const tenantId = tenant.rows[0]!.id;
  const source = await pool.query<{ id: string }>(
    `insert into sources(tenant_id,name,agency,source_type,base_url,adapter_id,adapter_version,access_level,health_status,crawl_policy)
     values ($1,'Agenda','County','agenda','https://example.test','civicplus-agenda-rss','1.0.0','public','healthy','{}') returning id`,
    [tenantId],
  );
  return { tenantId, sourceId: source.rows[0]!.id };
}

function input(tenantId: string, sourceId: string, occurrence = "2026-07-19T09:00:00Z") {
  return {
    tenantId,
    sourceId,
    queueName: "source-discovery",
    normalizedQuery: { body: "zoning", page: 1 },
    intendedFrom: null,
    intendedTo: null,
    scheduleOccurrence: occurrence,
    availableAt: new Date("2026-07-19T09:00:00Z"),
  };
}

beforeAll(async () => { await migrate(pool); });
beforeEach(async () => { await pool.query("truncate search_jobs, sources, tenants cascade"); });
afterAll(async () => { await pool.end(); });

describe("durable job queue", () => {
  it("produces deterministic idempotency and suppresses duplicate jobs", async () => {
    const { tenantId, sourceId } = await fixture();
    const left = jobIdempotencyKey(input(tenantId, sourceId));
    const right = jobIdempotencyKey({ ...input(tenantId, sourceId), normalizedQuery: { page: 1, body: "zoning" } });
    expect(left).toBe(right);
    const first = await withTenantTransaction(pool, tenantId, (client) => enqueueJob(client, input(tenantId, sourceId)));
    const second = await withTenantTransaction(pool, tenantId, (client) => enqueueJob(client, input(tenantId, sourceId)));
    expect(first.created).toBe(true);
    expect(second).toEqual({ jobId: first.jobId, created: false });
  });

  it("gives concurrent claimers exclusive jobs with skip locked", async () => {
    const { tenantId, sourceId } = await fixture();
    await withTenantTransaction(pool, tenantId, async (client) => {
      await enqueueJob(client, input(tenantId, sourceId, "2026-07-19T09:00:00Z"));
      await enqueueJob(client, input(tenantId, sourceId, "2026-07-19T10:00:00Z"));
    });
    const now = new Date("2026-07-19T11:00:00Z");
    const claim = async (owner: string) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
        const jobs = await claimJobs(client, { tenantId, queueName: "source-discovery", now, limit: 1, leaseOwner: owner, leaseSeconds: 60 });
        await new Promise((resolve) => setTimeout(resolve, 20));
        await client.query("commit");
        return jobs;
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally { client.release(); }
    };
    const [first, second] = await Promise.all([claim("worker-a"), claim("worker-b")]);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(first[0]!.id).not.toBe(second[0]!.id);
  });

  it("recovers an expired running lease", async () => {
    const { tenantId, sourceId } = await fixture();
    const job = await withTenantTransaction(pool, tenantId, (client) => enqueueJob(client, input(tenantId, sourceId)));
    await withTenantTransaction(pool, tenantId, (client) => claimJobs(client, {
      tenantId, queueName: "source-discovery", now: new Date("2026-07-19T10:00:00Z"), limit: 1, leaseOwner: "dead-worker", leaseSeconds: 60,
    }));
    const recovered = await withTenantTransaction(pool, tenantId, (client) => claimJobs(client, {
      tenantId, queueName: "source-discovery", now: new Date("2026-07-19T10:02:00Z"), limit: 1, leaseOwner: "new-worker", leaseSeconds: 60,
    }));
    expect(recovered[0]?.id).toBe(job.jobId);
    expect(recovered[0]?.attemptCount).toBe(2);
  });

  it("completes a running job exactly once", async () => {
    const { tenantId, sourceId } = await fixture();
    await withTenantTransaction(pool, tenantId, (client) => enqueueJob(client, input(tenantId, sourceId)));
    const [claimed] = await withTenantTransaction(pool, tenantId, (client) => claimJobs(client, {
      tenantId, queueName: "source-discovery", now: new Date("2026-07-19T10:00:00Z"), limit: 1, leaseOwner: "worker", leaseSeconds: 60,
    }));
    await withTenantTransaction(pool, tenantId, (client) => completeJob(client, claimed!.id, { captured: 3 }));
    await expect(withTenantTransaction(pool, tenantId, (client) => completeJob(client, claimed!.id, {}))).rejects.toThrow(/completable/);
  });

  it("backs off and enters dead letter on attempt five", async () => {
    const { tenantId, sourceId } = await fixture();
    await withTenantTransaction(pool, tenantId, (client) => enqueueJob(client, input(tenantId, sourceId)));
    let now = new Date("2026-07-19T10:00:00Z");
    let finalStatus = "";
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const [claimed] = await withTenantTransaction(pool, tenantId, (client) => claimJobs(client, {
        tenantId, queueName: "source-discovery", now, limit: 1, leaseOwner: `worker-${attempt}`, leaseSeconds: 60,
      }));
      expect(claimed?.attemptCount).toBe(attempt);
      const state = await withTenantTransaction(pool, tenantId, (client) => failJob(client, claimed!.id, { code: "network" }, now));
      finalStatus = state.status;
      if (attempt < 5) {
        expect(state.status).toBe("retrying");
        expect(state.availableAt.getTime()).toBeGreaterThan(now.getTime());
        now = state.availableAt;
      }
    }
    expect(finalStatus).toBe("dead_letter");
  });
});
