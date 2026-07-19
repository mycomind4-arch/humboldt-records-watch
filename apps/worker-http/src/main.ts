import { setTimeout as sleep } from "node:timers/promises";
import { S3Client } from "@aws-sdk/client-s3";
import { CivicPlusRssAdapter } from "@records-watch/adapter-agendas";
import { loadEnv } from "@records-watch/config";
import { createPool, migrate, withTenantTransaction } from "@records-watch/database";
import { claimJobs } from "@records-watch/job-queue";
import { S3EvidenceStore } from "@records-watch/object-storage";
import {
  PostgresSourceDiscoveryQueue,
  PostgresSourceDiscoveryRepository,
  processSourceDiscovery,
  type SourceDiscoveryJob,
} from "./process-source-discovery.js";

export async function runWorkerOnce(): Promise<number> {
  const env = loadEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  try {
    await migrate(pool);
    const s3 = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
    const storage = new S3EvidenceStore(s3, env.S3_BUCKET);
    const repository = new PostgresSourceDiscoveryRepository(pool);
    const queue = new PostgresSourceDiscoveryQueue(pool);
    const tenants = await pool.query<{ tenant_id: string }>(
      `select distinct tenant_id from search_jobs
        where queue_name = 'source-discovery'
          and status in ('queued','retrying','running')`,
    );
    let processed = 0;
    for (const tenant of tenants.rows) {
      const claimed = await withTenantTransaction(pool, tenant.tenant_id, (client) => claimJobs(client, {
        tenantId: tenant.tenant_id,
        queueName: "source-discovery",
        now: new Date(),
        limit: 1,
        leaseOwner: `worker-http-${process.pid}`,
        leaseSeconds: 300,
      }));
      for (const item of claimed) {
        const job: SourceDiscoveryJob = {
          id: item.id,
          tenantId: item.tenantId,
          sourceId: item.sourceId,
          normalizedQuery: item.normalizedQuery as Record<string, unknown>,
          scheduleOccurrence: item.scheduleOccurrence,
        };
        await processSourceDiscovery({
          adapter: new CivicPlusRssAdapter(),
          repository,
          queue,
          storage,
          fetch: globalThis.fetch,
          now: () => new Date(),
        }, job);
        processed += 1;
      }
    }
    return processed;
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  let stopping = false;
  process.once("SIGINT", () => { stopping = true; });
  process.once("SIGTERM", () => { stopping = true; });
  while (!stopping) {
    try {
      await runWorkerOnce();
    } catch (error) {
      console.error("worker-http iteration failed", error);
    }
    if (!stopping) await sleep(1_000);
  }
}

if (process.argv[1]?.endsWith("main.js") || process.argv[1]?.endsWith("main.ts")) {
  await main();
}
