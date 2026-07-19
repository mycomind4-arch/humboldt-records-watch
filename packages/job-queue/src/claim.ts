import type { PoolClient } from "pg";
import type { ClaimedJob } from "./types.js";

interface JobRow {
  id: string;
  tenant_id: string;
  source_id: string;
  queue_name: string;
  normalized_query: unknown;
  intended_from: Date | null;
  intended_to: Date | null;
  schedule_occurrence: Date;
  idempotency_key: string;
  status: ClaimedJob["status"];
  attempt_count: number;
  max_attempts: number;
  available_at: Date;
  lease_owner: string | null;
  lease_expires_at: Date | null;
  result: unknown;
  failure: unknown;
}

function mapJob(row: JobRow): ClaimedJob {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    sourceId: row.source_id,
    queueName: row.queue_name,
    normalizedQuery: row.normalized_query,
    intendedFrom: row.intended_from,
    intendedTo: row.intended_to,
    scheduleOccurrence: row.schedule_occurrence,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    attemptCount: row.attempt_count,
    maxAttempts: row.max_attempts,
    availableAt: row.available_at,
    leaseOwner: row.lease_owner,
    leaseExpiresAt: row.lease_expires_at,
    result: row.result,
    failure: row.failure,
  };
}

export interface ClaimJobsInput {
  tenantId: string;
  queueName: string;
  now: Date;
  limit: number;
  leaseOwner: string;
  leaseSeconds: number;
}

export async function claimJobs(client: PoolClient, input: ClaimJobsInput): Promise<ClaimedJob[]> {
  await client.query(
    `update search_jobs
        set status = 'retrying', lease_owner = null, lease_expires_at = null,
            available_at = least(available_at, $3), updated_at = $3
      where tenant_id = $1 and queue_name = $2 and status = 'running'
        and lease_expires_at < $3`,
    [input.tenantId, input.queueName, input.now],
  );

  const result = await client.query<JobRow>(
    `with candidates as (
       select id
       from search_jobs
       where tenant_id = $1
         and queue_name = $2
         and status in ('queued','retrying')
         and available_at <= $3
         and (lease_expires_at is null or lease_expires_at < $3)
       order by available_at, created_at
       for update skip locked
       limit $4
     )
     update search_jobs j
        set status = 'running',
            lease_owner = $5,
            lease_expires_at = $3 + make_interval(secs => $6),
            attempt_count = attempt_count + 1,
            updated_at = $3
       from candidates c
      where j.id = c.id
      returning j.*`,
    [input.tenantId, input.queueName, input.now, input.limit, input.leaseOwner, input.leaseSeconds],
  );
  return result.rows.map(mapJob);
}
