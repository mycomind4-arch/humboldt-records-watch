import { setTimeout as sleep } from "node:timers/promises";
import { loadEnv } from "@records-watch/config";
import {
  createPool,
  migrate,
  withTenantTransaction,
} from "@records-watch/database";
import {
  PostgresSchedulerClient,
  scheduleDueSources,
  type ScheduleResult,
} from "./schedule-sources.js";

export async function runSchedulerOnce(
  at: Date = new Date(),
): Promise<ScheduleResult> {
  const env = loadEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  try {
    await migrate(pool);
    const tenants = await pool.query<{ tenant_id: string }>(
      `select distinct tenant_id
         from sources
        where enabled = true
          and health_status <> 'disabled'
        order by tenant_id`,
    );

    const total: ScheduleResult = { examined: 0, queued: 0, skipped: 0 };
    for (const tenant of tenants.rows) {
      const result = await withTenantTransaction(
        pool,
        tenant.tenant_id,
        (client) =>
          scheduleDueSources(new PostgresSchedulerClient(client), at),
      );
      total.examined += result.examined;
      total.queued += result.queued;
      total.skipped += result.skipped;
    }
    return total;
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
      await runSchedulerOnce();
    } catch (error) {
      console.error("scheduler iteration failed", error);
    }
    if (!stopping) await sleep(60_000);
  }
}

if (
  process.argv[1]?.endsWith("main.js") ||
  process.argv[1]?.endsWith("main.ts")
) {
  await main();
}
