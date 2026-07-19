import type { PoolClient } from "pg";
import { appendAuditEvent } from "@records-watch/audit-log";
import { enqueueJob } from "@records-watch/job-queue";
import type { CrawlPolicy, Source } from "@records-watch/shared-types";

export interface SchedulableSource {
  id: string;
  tenantId: string;
  name: string;
  enabled: boolean;
  healthStatus: Source["healthStatus"];
  crawlPolicy: CrawlPolicy;
  lastScheduledAt: Date | null;
}

export interface SchedulerClient {
  listSources(): Promise<SchedulableSource[]>;
  enqueueSource(
    source: SchedulableSource,
    occurrence: Date,
  ): Promise<{ jobId: string; created: boolean }>;
  appendScheduledAudit(
    source: SchedulableSource,
    occurrence: Date,
    jobId: string,
  ): Promise<void>;
}

export interface ScheduleResult {
  examined: number;
  queued: number;
  skipped: number;
}

export function hourlyOccurrence(now: Date): Date {
  const occurrence = new Date(now);
  occurrence.setUTCMinutes(0, 0, 0);
  return occurrence;
}

function isDue(source: SchedulableSource, now: Date): boolean {
  if (!source.enabled) return false;
  if (
    source.healthStatus === "blocked" ||
    source.healthStatus === "disabled"
  ) {
    return false;
  }
  if (!source.lastScheduledAt) return true;
  const dueAt =
    source.lastScheduledAt.getTime() +
    source.crawlPolicy.intervalMinutes * 60_000;
  return dueAt <= now.getTime();
}

export async function scheduleDueSources(
  client: SchedulerClient,
  now: Date,
): Promise<ScheduleResult> {
  const sources = await client.listSources();
  const occurrence = hourlyOccurrence(now);
  let queued = 0;
  let skipped = 0;

  for (const source of sources) {
    if (!isDue(source, now)) {
      skipped += 1;
      continue;
    }

    const job = await client.enqueueSource(source, occurrence);
    if (!job.created) {
      skipped += 1;
      continue;
    }

    await client.appendScheduledAudit(source, occurrence, job.jobId);
    queued += 1;
  }

  return { examined: sources.length, queued, skipped };
}

interface SourceRow {
  id: string;
  tenant_id: string;
  name: string;
  enabled: boolean;
  health_status: Source["healthStatus"];
  crawl_policy: CrawlPolicy;
  last_scheduled_at: Date | null;
}

export class PostgresSchedulerClient implements SchedulerClient {
  constructor(private readonly client: PoolClient) {}

  async listSources(): Promise<SchedulableSource[]> {
    const result = await this.client.query<SourceRow>(
      `select s.id, s.tenant_id, s.name, s.enabled,
              s.health_status, s.crawl_policy,
              scheduled.last_scheduled_at
         from sources s
         left join lateral (
           select max(j.schedule_occurrence) as last_scheduled_at
             from search_jobs j
            where j.source_id = s.id
              and j.queue_name = 'source-discovery'
         ) scheduled on true
        order by s.name`,
    );
    return result.rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      name: row.name,
      enabled: row.enabled,
      healthStatus: row.health_status,
      crawlPolicy: row.crawl_policy,
      lastScheduledAt: row.last_scheduled_at,
    }));
  }

  enqueueSource(
    source: SchedulableSource,
    occurrence: Date,
  ): Promise<{ jobId: string; created: boolean }> {
    return enqueueJob(this.client, {
      tenantId: source.tenantId,
      sourceId: source.id,
      queueName: "source-discovery",
      normalizedQuery: { trigger: "scheduled" },
      intendedFrom: null,
      intendedTo: null,
      scheduleOccurrence: occurrence.toISOString(),
      availableAt: occurrence,
    });
  }

  async appendScheduledAudit(
    source: SchedulableSource,
    occurrence: Date,
    jobId: string,
  ): Promise<void> {
    await appendAuditEvent(this.client, {
      tenantId: source.tenantId,
      actorId: null,
      action: "source_search_scheduled",
      targetType: "search_job",
      targetId: jobId,
      metadata: {
        sourceId: source.id,
        sourceName: source.name,
        trigger: "scheduled",
        scheduleOccurrence: occurrence.toISOString(),
      },
      occurredAt: occurrence,
    });
  }
}
