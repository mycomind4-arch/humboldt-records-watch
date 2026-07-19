import { describe, expect, it } from "vitest";
import { CrawlPolicySchema } from "@records-watch/shared-types";
import {
  scheduleDueSources,
  type SchedulableSource,
  type SchedulerClient,
} from "../src/schedule-sources.js";

const now = new Date("2026-07-19T15:37:00.000Z");

function source(
  overrides: Partial<SchedulableSource> = {},
): SchedulableSource {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    tenantId: "22222222-2222-4222-8222-222222222222",
    name: "Humboldt Zoning Administrator Agenda Center",
    enabled: true,
    healthStatus: "healthy",
    crawlPolicy: {
      intervalMinutes: 60,
      requestsPerMinute: 2,
      timeoutMs: 30_000,
    },
    lastScheduledAt: null,
    ...overrides,
  };
}

function client(sources: SchedulableSource[]): SchedulerClient & {
  queued: string[];
  audits: string[];
} {
  const queued = new Set<string>();
  return {
    queued: [],
    audits: [],
    listSources: async () => sources,
    enqueueSource: async (item, occurrence) => {
      const key = `${item.id}:${occurrence.toISOString()}`;
      const created = !queued.has(key);
      queued.add(key);
      if (created) this;
      return {
        jobId: "33333333-3333-4333-8333-333333333333",
        created,
      };
    },
    appendScheduledAudit: async (item) => {
      void item;
    },
  } as SchedulerClient & { queued: string[]; audits: string[] };
}

function trackingClient(sources: SchedulableSource[]): SchedulerClient & {
  queued: string[];
  audits: string[];
} {
  const seen = new Set<string>();
  const queued: string[] = [];
  const audits: string[] = [];
  return {
    queued,
    audits,
    listSources: async () => sources,
    enqueueSource: async (item, occurrence) => {
      const key = `${item.id}:${occurrence.toISOString()}`;
      const created = !seen.has(key);
      seen.add(key);
      if (created) queued.push(key);
      return {
        jobId: "33333333-3333-4333-8333-333333333333",
        created,
      };
    },
    appendScheduledAudit: async (item, occurrence) => {
      audits.push(`${item.id}:${occurrence.toISOString()}`);
    },
  };
}

describe("agenda source scheduling", () => {
  it("queues an enabled source when its interval is due", async () => {
    const fake = trackingClient([source()]);
    const result = await scheduleDueSources(fake, now);

    expect(result).toEqual({ examined: 1, queued: 1, skipped: 0 });
    expect(fake.queued).toHaveLength(1);
    expect(fake.audits).toEqual(fake.queued);
  });

  it("skips disabled, blocked, and not-yet-due sources", async () => {
    const fake = trackingClient([
      source({ id: "44444444-4444-4444-8444-444444444444", enabled: false }),
      source({ id: "55555555-5555-4555-8555-555555555555", healthStatus: "blocked" }),
      source({
        id: "66666666-6666-4666-8666-666666666666",
        lastScheduledAt: new Date("2026-07-19T15:15:00.000Z"),
      }),
    ]);

    expect(await scheduleDueSources(fake, now)).toEqual({
      examined: 3,
      queued: 0,
      skipped: 3,
    });
    expect(fake.queued).toEqual([]);
    expect(fake.audits).toEqual([]);
  });

  it("continues scheduling a degraded source", async () => {
    const fake = trackingClient([source({ healthStatus: "degraded" })]);
    expect((await scheduleDueSources(fake, now)).queued).toBe(1);
  });

  it("is idempotent for repeated calls in the same hourly occurrence", async () => {
    const fake = trackingClient([source()]);
    expect((await scheduleDueSources(fake, now)).queued).toBe(1);
    expect((await scheduleDueSources(fake, now)).queued).toBe(0);
    expect(fake.queued).toHaveLength(1);
    expect(fake.audits).toHaveLength(1);
  });

  it("rejects intervals below the one-hour acquisition floor", () => {
    expect(() =>
      CrawlPolicySchema.parse({
        intervalMinutes: 59,
        requestsPerMinute: 2,
        timeoutMs: 30_000,
      }),
    ).toThrow();
  });
});
