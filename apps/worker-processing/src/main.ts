import { setTimeout as sleep } from "node:timers/promises";
import { CivicPlusRssAdapter } from "@records-watch/adapter-agendas";
import { loadEnv } from "@records-watch/config";
import {
  createPool,
  migrate,
  withTenantTransaction,
} from "@records-watch/database";
import { claimJobs } from "@records-watch/job-queue";
import type { RawObservation } from "@records-watch/shared-types";
import {
  createPostgresProcessingDependencies,
  processObservation,
  type ProcessingJob,
  type ProcessingObservation,
} from "./process-observation.js";

function toRawObservation(observation: ProcessingObservation): RawObservation {
  if (
    !observation.searchRunId ||
    !observation.sourceUrl ||
    !observation.rawStorageKey ||
    !observation.rawSha256
  ) {
    throw new Error("persisted observation is missing provenance fields");
  }
  return {
    id: observation.id,
    tenantId: observation.tenantId,
    sourceId: observation.sourceId,
    searchRunId: observation.searchRunId,
    externalId: observation.externalId ?? null,
    sourceUrl: observation.sourceUrl,
    retrievedAt: observation.retrievedAt.toISOString(),
    rawStorageKey: observation.rawStorageKey,
    rawSha256: observation.rawSha256,
    responseMetadata: observation.responseMetadata,
    parserVersion: observation.parserVersion,
  };
}

export async function runProcessingWorkerOnce(): Promise<number> {
  const env = loadEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  try {
    await migrate(pool);
    const civicPlus = new CivicPlusRssAdapter();
    const dependencies = createPostgresProcessingDependencies(pool, {
      normalize: (observation) => civicPlus.normalize(toRawObservation(observation)),
    });
    const tenants = await pool.query<{ tenant_id: string }>(
      `select distinct tenant_id
         from search_jobs
        where queue_name = 'normalization'
          and status in ('queued','retrying','running')`,
    );

    let processed = 0;
    for (const tenant of tenants.rows) {
      const claimed = await withTenantTransaction(
        pool,
        tenant.tenant_id,
        (client) =>
          claimJobs(client, {
            tenantId: tenant.tenant_id,
            queueName: "normalization",
            now: new Date(),
            limit: 1,
            leaseOwner: `worker-processing-${process.pid}`,
            leaseSeconds: 300,
          }),
      );
      for (const item of claimed) {
        const query = item.normalizedQuery as Record<string, unknown>;
        if (typeof query.observationId !== "string") {
          throw new Error("normalization job is missing observationId");
        }
        const job: ProcessingJob = {
          id: item.id,
          tenantId: item.tenantId,
          sourceId: item.sourceId,
          observationId: query.observationId,
          actorId: null,
        };
        await processObservation(dependencies, job);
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
  process.once("SIGINT", () => {
    stopping = true;
  });
  process.once("SIGTERM", () => {
    stopping = true;
  });

  while (!stopping) {
    try {
      await runProcessingWorkerOnce();
    } catch (error) {
      console.error("worker-processing iteration failed", error);
    }
    if (!stopping) await sleep(1_000);
  }
}

if (
  process.argv[1]?.endsWith("main.js") ||
  process.argv[1]?.endsWith("main.ts")
) {
  await main();
}
