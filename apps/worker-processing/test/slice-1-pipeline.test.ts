import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CivicPlusRssAdapter } from "@records-watch/adapter-agendas";
import {
  PostgresSourceDiscoveryQueue,
  PostgresSourceDiscoveryRepository,
  processSourceDiscovery,
  type SourceDiscoveryJob,
} from "@records-watch/app-worker-http";
import {
  createPool,
  migrate,
  withTenantTransaction,
} from "@records-watch/database";
import {
  claimJobs,
  enqueueJob,
  type ClaimedJob,
} from "@records-watch/job-queue";
import { InMemoryEvidenceStore } from "@records-watch/object-storage";
import type { RawObservation } from "@records-watch/shared-types";
import {
  createPostgresProcessingDependencies,
  processObservation,
  type ProcessingJob,
  type ProcessingObservation,
} from "../src/process-observation.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for pipeline tests");

const pool = createPool(databaseUrl);
const tenantId = "10000000-0000-4000-8000-000000000001";
const sourceId = "20000000-0000-4000-8000-000000000002";
const feedUrl =
  "https://humboldtgov.org/RSSFeed.aspx?CID=Zoning-Administrator-22&ModID=65";
const fixtureRoot = new URL(
  "../../../packages/adapter-agendas/test/fixtures/",
  import.meta.url,
);

beforeAll(async () => {
  await pool.query("drop schema public cascade; create schema public");
  await migrate(pool);
  await pool.query(
    "insert into tenants (id, name) values ($1, $2)",
    [tenantId, "Humboldt County Local Acceptance"],
  );
  await pool.query(
    `insert into sources (
       id, tenant_id, name, agency, source_type, base_url, feed_url,
       adapter_id, adapter_version, access_level, health_status, enabled,
       crawl_policy, known_limitations
     ) values ($1,$2,$3,$4,'agenda',$5,$6,$7,$8,'public','healthy',true,$9::jsonb,'[]'::jsonb)`,
    [
      sourceId,
      tenantId,
      "Humboldt Zoning Administrator Agenda Center",
      "Humboldt County Planning and Building Department",
      "https://humboldtgov.org/AgendaCenter",
      feedUrl,
      "civicplus-agenda-rss",
      "1.0.0",
      JSON.stringify({
        intervalMinutes: 60,
        requestsPerMinute: 2,
        timeoutMs: 30_000,
      }),
    ],
  );
});

afterAll(async () => {
  await pool.end();
});

function deterministicFetch(xml: string): typeof globalThis.fetch {
  return async (request) => {
    const url = request instanceof Request ? request.url : request.toString();
    if (url === feedUrl) {
      return new Response(xml, {
        status: 200,
        headers: { "content-type": "application/rss+xml; charset=utf-8" },
      });
    }
    if (
      url.startsWith("https://humboldtgov.org/") ||
      url.startsWith("https://www.humboldtgov.org/")
    ) {
      return new Response(
        new TextEncoder().encode(`%PDF-1.7\n${new URL(url).pathname}`),
        { status: 200, headers: { "content-type": "application/pdf" } },
      );
    }
    return new Response("not found", { status: 404 });
  };
}

async function enqueueDiscovery(
  scheduleOccurrence: Date,
): Promise<ClaimedJob> {
  const queued = await withTenantTransaction(pool, tenantId, (client) =>
    enqueueJob(client, {
      tenantId,
      sourceId,
      queueName: "source-discovery",
      normalizedQuery: {},
      intendedFrom: null,
      intendedTo: null,
      scheduleOccurrence: scheduleOccurrence.toISOString(),
      availableAt: new Date("2026-01-01T00:00:00.000Z"),
    }),
  );
  const claimed = await withTenantTransaction(pool, tenantId, (client) =>
    claimJobs(client, {
      tenantId,
      queueName: "source-discovery",
      now: new Date("2030-01-01T00:00:00.000Z"),
      limit: 1,
      leaseOwner: "slice-1-acceptance-http",
      leaseSeconds: 300,
    }),
  );
  expect(claimed).toHaveLength(1);
  expect(claimed[0]?.id).toBe(queued.jobId);
  return claimed[0]!;
}

async function claimNormalization(): Promise<ClaimedJob> {
  const claimed = await withTenantTransaction(pool, tenantId, (client) =>
    claimJobs(client, {
      tenantId,
      queueName: "normalization",
      now: new Date("2030-01-01T00:00:00.000Z"),
      limit: 1,
      leaseOwner: "slice-1-acceptance-processing",
      leaseSeconds: 300,
    }),
  );
  expect(claimed).toHaveLength(1);
  return claimed[0]!;
}

function rawObservation(observation: ProcessingObservation): RawObservation {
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

async function runCycle(input: {
  xml: string;
  scheduleOccurrence: Date;
  observedAt: Date;
}): Promise<{ observationId: string; recordsProcessed: number }> {
  const adapter = new CivicPlusRssAdapter();
  const discoveryQueue = new PostgresSourceDiscoveryQueue(pool);
  const discoveryJob = await enqueueDiscovery(input.scheduleOccurrence);
  const discovery = await processSourceDiscovery(
    {
      adapter,
      repository: new PostgresSourceDiscoveryRepository(pool),
      queue: discoveryQueue,
      storage: new InMemoryEvidenceStore(),
      fetch: deterministicFetch(input.xml),
      now: () => input.observedAt,
    },
    {
      id: discoveryJob.id,
      tenantId: discoveryJob.tenantId,
      sourceId: discoveryJob.sourceId,
      normalizedQuery: discoveryJob.normalizedQuery as Record<string, unknown>,
      scheduleOccurrence: discoveryJob.scheduleOccurrence,
    } satisfies SourceDiscoveryJob,
  );
  expect(discovery.observationId).not.toBeNull();
  expect(discovery.normalizationQueued).toBe(true);

  const normalizationJob = await claimNormalization();
  const query = normalizationJob.normalizedQuery as Record<string, unknown>;
  expect(typeof query.observationId).toBe("string");
  const processingJob: ProcessingJob = {
    id: normalizationJob.id,
    tenantId: normalizationJob.tenantId,
    sourceId: normalizationJob.sourceId,
    observationId: query.observationId as string,
    actorId: null,
  };
  const processing = await processObservation(
    createPostgresProcessingDependencies(
      pool,
      {
        normalize: (observation) =>
          adapter.normalize(rawObservation(observation)),
      },
      () => new Date(input.observedAt.getTime() + 60_000),
    ),
    processingJob,
  );
  return {
    observationId: processing.observationId,
    recordsProcessed: processing.recordsProcessed,
  };
}

describe("Slice 1 deterministic agenda pipeline", () => {
  it(
    "turns two scheduled fixture captures into immutable observations and a visible material change",
    async () => {
      const initialXml = await readFile(
        new URL("zoning-feed.xml", fixtureRoot),
        "utf8",
      );
      const changedXml = await readFile(
        new URL("zoning-feed-changed.xml", fixtureRoot),
        "utf8",
      );

      const first = await runCycle({
        xml: initialXml,
        scheduleOccurrence: new Date("2026-07-19T09:00:00.000Z"),
        observedAt: new Date("2026-07-19T09:01:00.000Z"),
      });
      const second = await runCycle({
        xml: changedXml,
        scheduleOccurrence: new Date("2026-07-20T09:00:00.000Z"),
        observedAt: new Date("2026-07-20T09:01:00.000Z"),
      });

      expect(first.recordsProcessed).toBe(2);
      expect(second.recordsProcessed).toBe(2);
      expect(second.observationId).not.toBe(first.observationId);

      const observations = await pool.query<{
        id: string;
        raw_sha256: string;
      }>(
        "select id, raw_sha256 from raw_observations where tenant_id = $1 order by retrieved_at",
        [tenantId],
      );
      expect(observations.rows).toHaveLength(2);
      expect(observations.rows[0]?.raw_sha256).not.toBe(
        observations.rows[1]?.raw_sha256,
      );
      await expect(
        pool.query(
          "update raw_observations set parser_version = 'mutated' where id = $1",
          [first.observationId],
        ),
      ).rejects.toThrow("immutable");

      const records = await pool.query<{ count: string }>(
        "select count(*)::text as count from normalized_records where tenant_id = $1",
        [tenantId],
      );
      expect(records.rows[0]?.count).toBe("2");

      const laterChanges = await pool.query<{
        change_type: string;
        materiality: string;
        natural_key: string;
        differences: Array<{
          field: string;
          previousValue: unknown;
          currentValue: unknown;
        }>;
      }>(
        `select ce.change_type, ce.materiality, nr.natural_key, ce.differences
           from change_events ce
           join normalized_records nr on nr.id = ce.normalized_record_id
          where ce.tenant_id = $1 and ce.current_observation_id = $2`,
        [tenantId, second.observationId],
      );
      expect(laterChanges.rows.length).toBeGreaterThanOrEqual(1);
      expect(
        laterChanges.rows.every((change) => change.materiality === "notable"),
      ).toBe(true);
      const julyChange = laterChanges.rows.find(
        (change) =>
          change.natural_key === "civicplus:guid:za-2026-07-17",
      );
      expect(julyChange).toBeDefined();
      expect([
        "attachment_added",
        "document_replaced",
        "field_changed",
      ]).toContain(julyChange?.change_type);
      expect(
        julyChange?.differences.some(
          (difference) =>
            difference.field === "title" &&
            difference.previousValue ===
              "Zoning Administrator - July 17, 2026" &&
            difference.currentValue ===
              "Revised Zoning Administrator Agenda - July 17, 2026",
        ),
      ).toBe(true);

      const completedJobs = await pool.query<{ count: string }>(
        `select count(*)::text as count
           from search_jobs
          where tenant_id = $1 and status = 'completed'`,
        [tenantId],
      );
      expect(completedJobs.rows[0]?.count).toBe("4");

      const auditEvents = await pool.query<{ count: string }>(
        `select count(*)::text as count
           from audit_events
          where tenant_id = $1 and action = 'normalized_record_changed'`,
        [tenantId],
      );
      expect(Number(auditEvents.rows[0]?.count ?? 0)).toBeGreaterThanOrEqual(3);
    },
    30_000,
  );
});
