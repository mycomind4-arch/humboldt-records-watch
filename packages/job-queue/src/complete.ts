import type { PoolClient } from "pg";

export async function completeJob(client: PoolClient, jobId: string, result: unknown): Promise<void> {
  const updated = await client.query(
    `update search_jobs
        set status = 'completed', result = $2, failure = null,
            lease_owner = null, lease_expires_at = null, updated_at = now()
      where id = $1 and status = 'running'`,
    [jobId, result],
  );
  if (updated.rowCount !== 1) throw new Error("job is not in a completable running state");
}
