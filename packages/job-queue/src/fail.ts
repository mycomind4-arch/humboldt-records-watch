import type { PoolClient } from "pg";
import type { JobState } from "./types.js";

interface StateRow {
  id: string;
  status: JobState["status"];
  attempt_count: number;
  max_attempts: number;
  available_at: Date;
  lease_owner: string | null;
  lease_expires_at: Date | null;
}

export async function failJob(
  client: PoolClient,
  jobId: string,
  failure: unknown,
  now: Date,
): Promise<JobState> {
  const current = await client.query<StateRow>(
    "select id, status, attempt_count, max_attempts, available_at, lease_owner, lease_expires_at from search_jobs where id = $1 for update",
    [jobId],
  );
  const row = current.rows[0];
  if (!row || row.status !== "running") throw new Error("job is not in a failable running state");

  const deadLetter = row.attempt_count >= row.max_attempts;
  const delaySeconds = Math.min(3_600, 60 * 2 ** Math.max(0, row.attempt_count - 1));
  const availableAt = deadLetter ? now : new Date(now.getTime() + delaySeconds * 1_000);
  const updated = await client.query<StateRow>(
    `update search_jobs
        set status = $2, failure = $3, result = null, available_at = $4,
            lease_owner = null, lease_expires_at = null, updated_at = $5
      where id = $1
      returning id, status, attempt_count, max_attempts, available_at, lease_owner, lease_expires_at`,
    [jobId, deadLetter ? "dead_letter" : "retrying", failure, availableAt, now],
  );
  const next = updated.rows[0];
  if (!next) throw new Error("failed job update returned no row");
  return {
    jobId: next.id,
    status: next.status,
    attemptCount: next.attempt_count,
    availableAt: next.available_at,
    leaseOwner: next.lease_owner,
    leaseExpiresAt: next.lease_expires_at,
  };
}
