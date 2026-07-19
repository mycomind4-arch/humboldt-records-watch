import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { RawObservation } from "@records-watch/shared-types";
import { CivicPlusRssAdapter, SourceBoundaryError, assertAllowedSourceUrl } from "../src/index.js";

const testDirectory = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => readFile(resolve(testDirectory, "fixtures", name), "utf8");
const adapter = new CivicPlusRssAdapter();
const id = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";
const hash = "a".repeat(64);

async function discover(name: string) {
  const body = await fixture(name);
  return adapter.discover(
    { sourceId: id, feedUrl: "https://humboldtgov.org/RSSFeed.aspx?CID=22", requestedParameters: {} },
    {
      fetch: async () => new Response(body, { status: 200, headers: { "content-type": "application/rss+xml" } }),
      now: () => new Date("2026-07-19T09:00:00Z"),
      timeoutMs: 30_000,
    },
  );
}

function observation(items: unknown[], rawBody: string): RawObservation {
  return {
    id,
    tenantId: id,
    sourceId: id,
    searchRunId: id,
    externalId: null,
    sourceUrl: "https://humboldtgov.org/RSSFeed.aspx?CID=22",
    retrievedAt: "2026-07-19T09:00:00Z",
    rawStorageKey: "raw/feed.xml",
    rawSha256: hash,
    responseMetadata: { rawBody, discoveryItems: items },
    parserVersion: "1.0.0",
  };
}

describe("CivicPlus RSS adapter", () => {
  it("creates stable keys, normalizes UTC timestamps, extracts documents, and suppresses duplicates", async () => {
    const result = await discover("zoning-feed.xml");
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      naturalKey: "civicplus:guid:za-2026-07-17",
      publishedAt: "2026-07-10T23:30:00.000Z",
      publishedText: "Fri, 10 Jul 2026 16:30:00 -0700",
      meetingDate: "2026-07-17",
    });
    expect(result.items[0]!.documents.map((document) => document.kind)).toEqual(["agenda", "packet"]);
    expect(result.items[1]!.status).toBe("amended");
    expect(result.assessment.status).toBe("completed_with_gaps");
    expect(result.assessment.coverage).toBe("partial");
    expect(result.issues.some((issue) => issue.code === "malformed_item")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "blocked_external_link")).toBe(true);
  });

  it("never converts a malformed feed item into no_results", async () => {
    const result = await discover("zoning-feed.xml");
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.assessment.status).not.toBe("no_results");
    expect(result.assessment.status).toBe("completed_with_gaps");
  });

  it("reports structural drift when channel/item structure is absent", () => {
    const sample = observation([], "<rss><channel><title>Changed</title></channel></rss>");
    expect(adapter.validateStructure(sample)).toEqual({
      valid: false,
      status: "source_changed",
      reason: "RSS channel item collection is missing",
    });
  });

  it("produces identical normalized hashes for the same feed", async () => {
    const rawBody = await fixture("zoning-feed.xml");
    const first = await discover("zoning-feed.xml");
    const second = await discover("zoning-feed.xml");
    const firstNormalized = await adapter.normalize(observation(first.items, rawBody));
    const secondNormalized = await adapter.normalize(observation(second.items, rawBody));
    expect(secondNormalized.map((record) => record.normalizedHash)).toEqual(
      firstNormalized.map((record) => record.normalizedHash),
    );
  });

  it("exposes field-level differences in changed fixture data", async () => {
    const original = await discover("zoning-feed.xml");
    const changed = await discover("zoning-feed-changed.xml");
    const originalItem = original.items.find((item) => item.externalId === "za-2026-07-17")!;
    const changedItem = changed.items.find((item) => item.externalId === "za-2026-07-17")!;
    const fields = Object.keys(changedItem).filter(
      (field) => JSON.stringify(changedItem[field as keyof typeof changedItem]) !== JSON.stringify(originalItem[field as keyof typeof originalItem]),
    );
    expect(fields).toContain("title");
    expect(fields).toContain("documents");
  });

  it("blocks non-Humboldt and non-HTTPS source URLs", () => {
    expect(() => assertAllowedSourceUrl("http://humboldtgov.org/AgendaCenter")).toThrow(SourceBoundaryError);
    expect(() => assertAllowedSourceUrl("https://example.test/AgendaCenter")).toThrow(SourceBoundaryError);
  });
});
