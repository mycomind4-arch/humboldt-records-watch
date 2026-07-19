import { describe, expect, it } from "vitest";
import { InMemoryEvidenceStore, type EvidenceStore } from "@records-watch/object-storage";
import type { RawObservation, Source } from "@records-watch/shared-types";
import type {
  CapturedObject,
  CoverageAssessment,
  DiscoveryResult,
  DocumentReference,
  NormalizedRecordInput,
  SearchRunEvidence,
  SourceAdapter,
  StructureValidation,
} from "@records-watch/source-contracts";
import {
  processSourceDiscovery,
  type ObservationResult,
  type SourceDiscoveryDependencies,
  type SourceDiscoveryJob,
  type SourceDiscoveryQueue,
  type SourceDiscoveryRepository,
} from "../src/process-source-discovery.js";

const tenantId = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";
const sourceId = "9fa9d413-fbac-4ea9-a555-a2a2562b60bd";
const jobId = "9df5d83a-ac58-4d4c-a877-9f0bfe6a3fa5";
const observationId = "f8d43198-cb38-4b70-8e77-06f96a640b08";
const runId = "d66b9f59-d67d-478d-b58f-da19387a0925";

const source: Source = {
  id: sourceId,
  tenantId,
  name: "Humboldt Zoning Administrator Agenda Center",
  agency: "Humboldt County Planning and Building Department",
  sourceType: "agenda",
  baseUrl: "https://humboldtgov.org/AgendaCenter",
  feedUrl: "https://humboldtgov.org/RSSFeed.aspx?CID=22",
  adapterId: "civicplus-agenda-rss",
  adapterVersion: "1.0.0",
  enabled: true,
  accessLevel: "public",
  healthStatus: "healthy",
  crawlPolicy: { intervalMinutes: 60, requestsPerMinute: 2, timeoutMs: 30_000 },
  knownLimitations: [],
};

const job: SourceDiscoveryJob = {
  id: jobId,
  tenantId,
  sourceId,
  normalizedQuery: {},
  scheduleOccurrence: new Date("2026-07-19T09:00:00Z"),
};

function discovery(overrides: Partial<DiscoveryResult> = {}): DiscoveryResult {
  const evidence: SearchRunEvidence = {
    structureValid: true,
    resultCountReported: 1,
    resultCountCaptured: 1,
    pagesExpected: 1,
    pagesRetrieved: 1,
    documentsDiscovered: 0,
    documentsCaptured: 0,
    issues: [],
  };
  return {
    rawBody: "<rss><channel><title>Zoning</title><item></item></channel></rss>",
    contentType: "application/rss+xml",
    items: [{
      externalId: "item-1",
      naturalKey: "civicplus:guid:item-1",
      sourceUrl: "https://humboldtgov.org/AgendaCenter/ViewFile/Agenda/1",
      title: "Zoning Administrator - July 17, 2026",
      descriptionText: "",
      publishedAt: "2026-07-10T23:30:00.000Z",
      publishedText: "Fri, 10 Jul 2026 16:30:00 -0700",
      meetingBody: "Zoning Administrator",
      meetingDate: "2026-07-17",
      datePrecision: "day",
      status: "scheduled",
      documents: [],
    }],
    issues: [],
    evidence,
    assessment: { status: "completed", coverage: "complete", limitations: [] },
    ...overrides,
  };
}

class FakeAdapter implements SourceAdapter {
  constructor(private readonly result: DiscoveryResult, private readonly documentFailure = false) {}
  async discover(_input: unknown, context: Parameters<SourceAdapter["discover"]>[1]): Promise<DiscoveryResult> {
    await context.fetch(source.feedUrl!);
    return this.result;
  }
  async fetchDocument(ref: DocumentReference): Promise<CapturedObject> {
    if (this.documentFailure) throw new Error("document unavailable");
    return { sourceUrl: ref.url, sourceFilename: "agenda.pdf", contentType: "application/pdf", body: Buffer.from("%PDF") };
  }
  async normalize(_observation: RawObservation): Promise<NormalizedRecordInput[]> { return []; }
  describeCoverage(_run: SearchRunEvidence): CoverageAssessment { return this.result.assessment; }
  validateStructure(_sample: RawObservation): StructureValidation { return { valid: true, status: "valid", reason: null }; }
}

class FakeRepository implements SourceDiscoveryRepository {
  createdRuns: Array<Parameters<SourceDiscoveryRepository["createSearchRun"]>[0]> = [];
  runUpdates: Array<Parameters<SourceDiscoveryRepository["updateSearchRun"]>[2]> = [];
  insertedDocuments = 0;
  constructor(private readonly existingObservation = false) {}
  async getSource(): Promise<Source> { return source; }
  async createSearchRun(input: Parameters<SourceDiscoveryRepository["createSearchRun"]>[0]): Promise<string> { this.createdRuns.push(input); return runId; }
  async updateSearchRun(_runId: string, _tenantId: string, patch: Parameters<SourceDiscoveryRepository["updateSearchRun"]>[2]): Promise<void> { this.runUpdates.push(patch); }
  async insertOrGetObservation(): Promise<ObservationResult> { return { id: observationId, created: !this.existingObservation }; }
  async linkObservation(): Promise<void> {}
  async insertDocumentCapture(): Promise<void> { this.insertedDocuments += 1; }
}

class FakeQueue implements SourceDiscoveryQueue {
  normalizationJobs = 0;
  completed = 0;
  failed = 0;
  async enqueueNormalization(): Promise<{ jobId: string; created: boolean }> { this.normalizationJobs += 1; return { jobId: "normalization-job", created: true }; }
  async completeSourceJob(): Promise<void> { this.completed += 1; }
  async failSourceJob(): Promise<void> { this.failed += 1; }
}

function dependencies(input: {
  result?: DiscoveryResult;
  fetch?: typeof globalThis.fetch;
  storage?: EvidenceStore;
  existingObservation?: boolean;
  documentFailure?: boolean;
  events?: string[];
} = {}): SourceDiscoveryDependencies & { repository: FakeRepository; queue: FakeQueue } {
  const repository = new FakeRepository(input.existingObservation);
  const queue = new FakeQueue();
  const base: SourceDiscoveryDependencies & { repository: FakeRepository; queue: FakeQueue } = {
    adapter: new FakeAdapter(input.result ?? discovery(), input.documentFailure),
    repository,
    queue,
    storage: input.storage ?? new InMemoryEvidenceStore(),
    fetch: input.fetch ?? (async () => new Response(discovery().rawBody, { status: 200 })),
    now: () => new Date("2026-07-19T09:00:00Z"),
  };
  return input.events ? { ...base, recordEvent: (event) => input.events!.push(event) } : base;
}

describe("processSourceDiscovery", () => {
  it("persists raw capture before normalization is queued", async () => {
    const events: string[] = [];
    const deps = dependencies({ events });
    const result = await processSourceDiscovery(deps, job);
    expect(result.runStatus).toBe("completed");
    expect(events).toEqual(["http.fetch", "storage.putRaw", "db.insertObservation", "queue.enqueueNormalization", "queue.completeSourceJob"]);
  });

  it("maps timeout and 429 responses with failure evidence", async () => {
    const timeoutDeps = dependencies({ fetch: async () => { throw new DOMException("aborted", "AbortError"); } });
    const timeout = await processSourceDiscovery(timeoutDeps, job);
    expect(timeout).toMatchObject({ runStatus: "network_failed", normalizationQueued: false });
    expect(timeout.failureEvidence).toMatchObject({ code: "timeout" });

    const rateDeps = dependencies({ fetch: async () => new Response("busy", { status: 429, headers: { "retry-after": "120" } }) });
    const limited = await processSourceDiscovery(rateDeps, job);
    expect(limited.runStatus).toBe("rate_limited");
    expect(limited.failureEvidence).toMatchObject({ status: 429, retryAfter: "120" });
  });

  it("preserves source_changed and completed_with_gaps classifications", async () => {
    const changed = discovery({
      items: [],
      evidence: { ...discovery().evidence, structureValid: false, resultCountCaptured: 0 },
      assessment: { status: "source_changed", coverage: "failed", limitations: [{ code: "source_structure_changed", description: "changed", material: true }] },
    });
    const changedResult = await processSourceDiscovery(dependencies({ result: changed }), job);
    expect(changedResult.runStatus).toBe("source_changed");

    const gaps = discovery({ assessment: { status: "completed_with_gaps", coverage: "partial", limitations: [{ code: "malformed_item", description: "skipped", material: true }] } });
    const gapsResult = await processSourceDiscovery(dependencies({ result: gaps }), job);
    expect(gapsResult.runStatus).toBe("completed_with_gaps");
  });

  it("does not queue normalization when raw storage fails", async () => {
    class FailingStore extends InMemoryEvidenceStore {
      override async putRaw(_input: Parameters<InMemoryEvidenceStore["putRaw"]>[0]): Promise<never> { throw new Error("object storage unavailable"); }
    }
    const deps = dependencies({ storage: new FailingStore() });
    const result = await processSourceDiscovery(deps, job);
    expect(result).toMatchObject({ runStatus: "network_failed", observationId: null, normalizationQueued: false });
    expect(deps.queue.normalizationJobs).toBe(0);
  });

  it("replays an existing observation without duplicating the immutable bytes", async () => {
    const events: string[] = [];
    const deps = dependencies({ existingObservation: true, events });
    const result = await processSourceDiscovery(deps, job);
    expect(result.observationId).toBe(observationId);
    expect(events).toContain("db.reuseObservation");
    expect(deps.queue.normalizationJobs).toBe(1);
  });

  it("records a partial document download as completed_with_gaps", async () => {
    const document: DocumentReference = { url: "https://humboldtgov.org/AgendaCenter/ViewFile/Agenda/1.pdf", kind: "agenda", label: "Agenda" };
    const resultWithDocument = discovery({ items: [{ ...discovery().items[0]!, documents: [document] }], evidence: { ...discovery().evidence, documentsDiscovered: 1 } });
    const deps = dependencies({ result: resultWithDocument, documentFailure: true });
    const result = await processSourceDiscovery(deps, job);
    expect(result).toMatchObject({ runStatus: "completed_with_gaps", coverage: "partial", documentsCaptured: 0 });
    expect(deps.repository.runUpdates.at(-1)?.limitations[0]?.code).toBe("document_capture_failed");
  });
});
