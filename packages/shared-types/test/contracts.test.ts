import { describe, expect, it } from "vitest";
import {
  CoverageClassificationSchema,
  NormalizedAgendaRecordSchema,
  RawObservationSchema,
  SearchRunStatusSchema,
  SourceSchema,
} from "../src/index.js";

const id = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";
const hash = "a".repeat(64);

describe("domain contracts", () => {
  it("rejects an unsupported run state", () => {
    expect(() => SearchRunStatusSchema.parse("successish")).toThrow();
  });

  it("accepts the complete coverage classification", () => {
    expect(CoverageClassificationSchema.parse("complete")).toBe("complete");
  });

  it("requires an adapter version and tenant", () => {
    expect(() => SourceSchema.parse({ name: "Zoning" })).toThrow();
  });

  it("rejects malformed observation hashes", () => {
    expect(() => RawObservationSchema.parse({ rawSha256: "bad" })).toThrow();
  });

  it("validates a normalized agenda record", () => {
    expect(NormalizedAgendaRecordSchema.parse({
      id,
      tenantId: id,
      sourceId: id,
      naturalKey: "zoning:2026-07-16",
      currentObservationId: id,
      title: "Zoning Administrator",
      meetingBody: "Zoning Administrator",
      meetingDate: "2026-07-16",
      datePrecision: "day",
      status: "scheduled",
      sourceUrl: "https://humboldtgov.org/AgendaCenter",
      documentUrls: [],
      normalizedHash: hash,
      firstObservedAt: "2026-07-16T12:00:00Z",
      lastObservedAt: "2026-07-16T12:00:00Z"
    }).naturalKey).toBe("zoning:2026-07-16");
  });
});
