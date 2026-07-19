import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { stableStringify } from "./stable-stringify.js";

export interface EnqueueJobInput {
  tenantId: string;
  sourceId: string;
  queueName: string;
  normalizedQuery: unknown;
  intendedFrom: string | null;
  intendedTo: string | null;
  scheduleOccurrence: string;
  availableAt?: Date;
  maxAttempts?: number;
}

export function jobIdempotencyKey(input: {
  sourceId: string;
  normalizedQuery: unknown;
  intendedFrom: string | null;
  intendedTo: string | null;
  scheduleOccurrence: string;
}): string {
  return createHash("sha256").update(stableStringify(input), "utf8").digest("hex");
}

export async function enqueueJob(
  client: PoolClient,
  input: EnqueueJobInput,
): Promise<{ jobId: string; created: boolean }> {
  const idempotencyKey = jobIdempotencyKey(input);
  const inserted = await client.query<{ id: string }>(
    `insert into search_jobs (
       tenant_id, source_id, queue_name, normalized_query, intended_from, intended_to,
       schedule_occurrence, idempotency_key, status, max_attempts, available_at
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,'queued',$9,$10)
     on conflict (tenant_id, idempotency_key) do nothing
     returning id`,
    [
      input.tenantId,
      input.sourceId,
      input.queueName,
      input.normalizedQuery,
      input.intendedFrom,
      input.intendedTo,
      input.scheduleOccurrence,
      idempotencyKey,
      input.maxAttempts ?? 5,
      input.availableAt ?? new Date(),
    ],
  );
  const created = inserted.rows[0];
  if (created) return { jobId: created.id, created: true };

  const existing = await client.query<{ id: string }>(
    "select id from search_jobs where tenant_id = $1 and idempotency_key = $2",
    [input.tenantId, idempotencyKey],
  );
  const row = existing.rows[0];
  if (!row) throw new Error("idempotent job disappeared after conflict");
  return { jobId: row.id, created: false };
}
