import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { assertAllowedSourceUrl } from "@records-watch/adapter-agendas";
import { withTenantTransaction } from "@records-watch/database";
import { completeJob, enqueueJob, failJob } from "@records-watch/job-queue";
import type { EvidenceStore } from "@records-watch/object-storage";
import type {
  CoverageClassification,
  SearchLimitation,
  SearchRunStatus,
  Source,
} from "@records-watch/shared-types";
import type {
  DiscoveryResult,
  DocumentReference,
  SourceAdapter,
} from "@records-watch/source-contracts";
import { getSourceById } from "@records-watch/source-registry";

const USER_AGENT = "HumboldtRecordsWatch/1.0 (+https://github.com/mycomind4-arch/humboldt-records-watch)";
const ACCEPT = "application/rss+xml, application/xml, text/xml, text/html";

export interface SourceDiscoveryJob {
  id: string;
  tenantId: string;
  sourceId: string;
  normalizedQuery: Record<string, unknown>;
  scheduleOccurrence: Date;
}

export interface ObservationResult {
  id: string;
  created: boolean;
}

export interface SourceDiscoveryRepository {
  getSource(tenantId: string, sourceId: string): Promise<Source | null>;
  createSearchRun(input: {
    job: SourceDiscoveryJob;
    source: Source;
    status: SearchRunStatus;
    coverage: CoverageClassification;
    limitations: SearchLimitation[];
    evidence: DiscoveryResult["evidence"] | null;
    failureEvidence: Record<string, unknown> | null;
    responseHashes: string[];
    startedAt: Date;
    completedAt: Date;
  }): Promise<string>;
  updateSearchRun(
    runId: string,
    tenantId: string,
    patch: {
      status: SearchRunStatus;
      coverage: CoverageClassification;
      limitations: SearchLimitation[];
      documentsCaptured: number;
      failureEvidence: Record<string, unknown> | null;
    },
  ): Promise<void>;
  insertOrGetObservation(input: {
    tenantId: string;
    sourceId: string;
    searchRunId: string;
    sourceUrl: string;
    retrievedAt: Date;
    rawStorageKey: string;
    rawSha256: string;
    responseMetadata: Record<string, unknown>;
    parserVersion: string;
  }): Promise<ObservationResult>;
  linkObservation(tenantId: string, runId: string, observationId: string): Promise<void>;
  insertDocumentCapture(input: {
    tenantId: string;
    sourceId: string;
    observationId: string;
    sourceUrl: string;
    sourceFilename: string | null;
    detectedMimeType: string;
    byteSize: number;
    sha256: string;
    storageKey: string;
    capturedAt: Date;
  }): Promise<void>;
}

export interface SourceDiscoveryQueue {
  enqueueNormalization(input: {
    job: SourceDiscoveryJob;
    observationId: string;
  }): Promise<{ jobId: string; created: boolean }>;
  completeSourceJob(job: SourceDiscoveryJob, result: unknown): Promise<void>;
  failSourceJob(job: SourceDiscoveryJob, failure: unknown, now: Date): Promise<void>;
}

export interface SourceDiscoveryDependencies {
  adapter: SourceAdapter;
  repository: SourceDiscoveryRepository;
  queue: SourceDiscoveryQueue;
  storage: EvidenceStore;
  fetch: typeof globalThis.fetch;
  now: () => Date;
  recordEvent?: (event: string) => void;
}

export interface ProcessingResult {
  runId: string;
  runStatus: SearchRunStatus;
  coverage: CoverageClassification;
  observationId: string | null;
  normalizationQueued: boolean;
  documentsCaptured: number;
  failureEvidence: Record<string, unknown> | null;
}

class SourceFetchError extends Error {
  constructor(
    message: string,
    readonly kind: "http" | "timeout" | "network" | "redirect",
    readonly status: number | null = null,
    readonly retryAfter: string | null = null,
  ) {
    super(message);
    this.name = "SourceFetchError";
  }
}

type BoundedFetchOptions = {
  source: Source;
  fetch: typeof globalThis.fetch;
  recordEvent?: (event: string) => void;
  captureResponse?: (bytes: Uint8Array) => void;
};

function createBoundedFetch(options: BoundedFetchOptions): typeof globalThis.fetch {
  return async (request, init) => {
    options.recordEvent?.("http.fetch");
    const requestUrl = request instanceof Request ? request.url : request.toString();
    const url = assertAllowedSourceUrl(requestUrl);
    const headers = new Headers(init?.headers);
    headers.set("User-Agent", USER_AGENT);
    headers.set("Accept", ACCEPT);
    const timeoutSignal = AbortSignal.timeout(options.source.crawlPolicy.timeoutMs);
    const inheritedSignal = init?.signal;
    const signal = inheritedSignal
      ? AbortSignal.any([timeoutSignal, inheritedSignal])
      : timeoutSignal;

    try {
      const response = await options.fetch(url, {
        ...init,
        headers,
        redirect: "manual",
        signal,
      });
      if (response.status >= 300 && response.status < 400) {
        throw new SourceFetchError(
          `Redirect blocked for ${url.href}`,
          "redirect",
          response.status,
        );
      }
      if (!response.ok) {
        throw new SourceFetchError(
          `Source returned HTTP ${response.status}`,
          "http",
          response.status,
          response.headers.get("retry-after"),
        );
      }
      if (options.captureResponse) {
        options.captureResponse(
          new Uint8Array(await response.clone().arrayBuffer()),
        );
      }
      return response;
    } catch (error) {
      if (error instanceof SourceFetchError) throw error;
      if (error instanceof DOMException && error.name === "AbortError") {
        throw new SourceFetchError("Source request timed out", "timeout");
      }
      throw new SourceFetchError(
        error instanceof Error ? error.message : "Source network failure",
        "network",
      );
    }
  };
}

function failureFor(error: unknown, source: Source): {
  status: SearchRunStatus;
  coverage: CoverageClassification;
  failureEvidence: Record<string, unknown>;
  limitation: SearchLimitation;
} {
  if (error instanceof SourceFetchError) {
    let status: SearchRunStatus;
    if (error.status === 429) status = "rate_limited";
    else if (error.status === 401) status = "authentication_required";
    else if (error.status === 403) {
      status = source.accessLevel === "public"
        ? "blocked"
        : "authentication_required";
    } else if (error.kind === "redirect") status = "blocked";
    else status = "network_failed";

    const failureEvidence = {
      code: error.kind,
      message: error.message,
      status: error.status,
      retryAfter: error.retryAfter,
    };
    return {
      status,
      coverage: "failed",
      failureEvidence,
      limitation: {
        code: `source_${status}`,
        description: error.message,
        material: true,
      },
    };
  }

  const message = error instanceof Error ? error.message : "Acquisition failed";
  return {
    status: "network_failed",
    coverage: "failed",
    failureEvidence: { code: "acquisition_failure", message },
    limitation: {
      code: "acquisition_failure",
      description: message,
      material: true,
    },
  };
}

function feedFetchOptions(
  deps: SourceDiscoveryDependencies,
  source: Source,
  captureResponse: (bytes: Uint8Array) => void,
): BoundedFetchOptions {
  const options: BoundedFetchOptions = {
    source,
    fetch: deps.fetch,
    captureResponse,
  };
  if (deps.recordEvent) options.recordEvent = deps.recordEvent;
  return options;
}

export async function processSourceDiscovery(
  deps: SourceDiscoveryDependencies,
  job: SourceDiscoveryJob,
): Promise<ProcessingResult> {
  const startedAt = deps.now();
  const source = await deps.repository.getSource(job.tenantId, job.sourceId);
  if (!source || !source.feedUrl) {
    throw new Error("Source is missing or has no feed URL");
  }

  let rawBytes: Uint8Array | null = null;
  let discovery: DiscoveryResult;
  try {
    discovery = await deps.adapter.discover(
      {
        sourceId: source.id,
        feedUrl: source.feedUrl,
        requestedParameters: job.normalizedQuery,
      },
      {
        fetch: createBoundedFetch(
          feedFetchOptions(deps, source, (bytes) => {
            rawBytes = bytes;
          }),
        ),
        now: deps.now,
        timeoutMs: source.crawlPolicy.timeoutMs,
      },
    );
  } catch (error) {
    const failure = failureFor(error, source);
    const completedAt = deps.now();
    const runId = await deps.repository.createSearchRun({
      job,
      source,
      status: failure.status,
      coverage: failure.coverage,
      limitations: [failure.limitation],
      evidence: null,
      failureEvidence: failure.failureEvidence,
      responseHashes: [],
      startedAt,
      completedAt,
    });
    await deps.queue.failSourceJob(job, failure.failureEvidence, completedAt);
    return {
      runId,
      runStatus: failure.status,
      coverage: failure.coverage,
      observationId: null,
      normalizationQueued: false,
      documentsCaptured: 0,
      failureEvidence: failure.failureEvidence,
    };
  }

  const bytes = rawBytes ?? Buffer.from(discovery.rawBody, "utf8");
  const rawSha256 = createHash("sha256").update(bytes).digest("hex");
  const completedAt = deps.now();
  const runId = await deps.repository.createSearchRun({
    job,
    source,
    status: discovery.assessment.status,
    coverage: discovery.assessment.coverage,
    limitations: discovery.assessment.limitations,
    evidence: discovery.evidence,
    failureEvidence: null,
    responseHashes: [rawSha256],
    startedAt,
    completedAt,
  });

  let stored;
  try {
    stored = await deps.storage.putRaw({
      tenantId: job.tenantId,
      sourceId: source.id,
      capturedAt: completedAt,
      sha256: rawSha256,
      extension: "xml",
      body: bytes,
    });
    deps.recordEvent?.("storage.putRaw");
  } catch (error) {
    const failure = failureFor(error, source);
    await deps.repository.updateSearchRun(runId, job.tenantId, {
      status: failure.status,
      coverage: failure.coverage,
      limitations: [
        ...discovery.assessment.limitations,
        failure.limitation,
      ],
      documentsCaptured: 0,
      failureEvidence: failure.failureEvidence,
    });
    await deps.queue.failSourceJob(job, failure.failureEvidence, completedAt);
    return {
      runId,
      runStatus: failure.status,
      coverage: failure.coverage,
      observationId: null,
      normalizationQueued: false,
      documentsCaptured: 0,
      failureEvidence: failure.failureEvidence,
    };
  }

  const observation = await deps.repository.insertOrGetObservation({
    tenantId: job.tenantId,
    sourceId: source.id,
    searchRunId: runId,
    sourceUrl: source.feedUrl,
    retrievedAt: completedAt,
    rawStorageKey: stored.key,
    rawSha256,
    responseMetadata: {
      rawBody: discovery.rawBody,
      contentType: discovery.contentType,
      requestedParameters: job.normalizedQuery,
      discoveryItems: discovery.items,
      issues: discovery.issues,
    },
    parserVersion: source.adapterVersion,
  });
  deps.recordEvent?.(
    observation.created ? "db.insertObservation" : "db.reuseObservation",
  );
  await deps.repository.linkObservation(job.tenantId, runId, observation.id);

  if (discovery.assessment.status === "source_changed") {
    await deps.repository.updateSearchRun(runId, job.tenantId, {
      status: "source_changed",
      coverage: "failed",
      limitations: discovery.assessment.limitations,
      documentsCaptured: 0,
      failureEvidence: null,
    });
    await deps.queue.completeSourceJob(job, {
      runId,
      observationId: observation.id,
      runStatus: "source_changed",
    });
    deps.recordEvent?.("queue.completeSourceJob");
    return {
      runId,
      runStatus: "source_changed",
      coverage: "failed",
      observationId: observation.id,
      normalizationQueued: false,
      documentsCaptured: 0,
      failureEvidence: null,
    };
  }

  const documents = new Map<string, DocumentReference>();
  for (const item of discovery.items) {
    for (const document of item.documents) {
      documents.set(document.url, document);
    }
  }

  let documentsCaptured = 0;
  const documentLimitations: SearchLimitation[] = [];
  for (const document of documents.values()) {
    try {
      const captured = await deps.adapter.fetchDocument(document, {
        fetch: createBoundedFetch({ source, fetch: deps.fetch }),
        now: deps.now,
        timeoutMs: source.crawlPolicy.timeoutMs,
      });
      const quarantined = await deps.storage.putQuarantine({
        tenantId: job.tenantId,
        sourceId: source.id,
        captureId: randomUUID(),
        body: captured.body,
      });
      await deps.repository.insertDocumentCapture({
        tenantId: job.tenantId,
        sourceId: source.id,
        observationId: observation.id,
        sourceUrl: captured.sourceUrl,
        sourceFilename: captured.sourceFilename,
        detectedMimeType:
          captured.contentType ?? "application/octet-stream",
        byteSize: quarantined.byteSize,
        sha256: quarantined.sha256,
        storageKey: quarantined.key,
        capturedAt: deps.now(),
      });
      documentsCaptured += 1;
    } catch (error) {
      documentLimitations.push({
        code: "document_capture_failed",
        description: `${document.url}: ${
          error instanceof Error ? error.message : "document capture failed"
        }`,
        material: true,
      });
    }
  }

  let runStatus = discovery.assessment.status;
  let coverage = discovery.assessment.coverage;
  const limitations = [
    ...discovery.assessment.limitations,
    ...documentLimitations,
  ];
  if (documentLimitations.length > 0) {
    runStatus = "completed_with_gaps";
    coverage = "partial";
  }

  await deps.repository.updateSearchRun(runId, job.tenantId, {
    status: runStatus,
    coverage,
    limitations,
    documentsCaptured,
    failureEvidence: null,
  });
  await deps.queue.enqueueNormalization({
    job,
    observationId: observation.id,
  });
  deps.recordEvent?.("queue.enqueueNormalization");
  await deps.queue.completeSourceJob(job, {
    runId,
    observationId: observation.id,
    runStatus,
  });
  deps.recordEvent?.("queue.completeSourceJob");

  return {
    runId,
    runStatus,
    coverage,
    observationId: observation.id,
    normalizationQueued: true,
    documentsCaptured,
    failureEvidence: null,
  };
}

export class PostgresSourceDiscoveryRepository
implements SourceDiscoveryRepository {
  constructor(private readonly pool: Pool) {}

  getSource(tenantId: string, sourceId: string): Promise<Source | null> {
    return withTenantTransaction(this.pool, tenantId, (client) =>
      getSourceById(client, tenantId, sourceId),
    );
  }

  createSearchRun(
    input: Parameters<SourceDiscoveryRepository["createSearchRun"]>[0],
  ): Promise<string> {
    return withTenantTransaction(
      this.pool,
      input.job.tenantId,
      async (client) => {
        const evidence = input.evidence;
        const result = await client.query<{ id: string }>(
          `insert into search_runs (
            tenant_id, job_id, source_id, adapter_version, started_at,
            completed_at, status, requested_parameters,
            result_count_reported, result_count_captured, pages_expected,
            pages_retrieved, documents_discovered, documents_captured,
            coverage, limitations, response_hashes, failure_evidence
          ) values (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
            $16::jsonb,$17::jsonb,$18::jsonb
          ) returning id`,
          [
            input.job.tenantId,
            input.job.id,
            input.source.id,
            input.source.adapterVersion,
            input.startedAt,
            input.completedAt,
            input.status,
            input.job.normalizedQuery,
            evidence?.resultCountReported ?? null,
            evidence?.resultCountCaptured ?? 0,
            evidence?.pagesExpected ?? null,
            evidence?.pagesRetrieved ?? 0,
            evidence?.documentsDiscovered ?? 0,
            evidence?.documentsCaptured ?? 0,
            input.coverage,
            JSON.stringify(input.limitations),
            JSON.stringify(input.responseHashes),
            JSON.stringify(input.failureEvidence),
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error("search run insert returned no row");
        return row.id;
      },
    );
  }

  updateSearchRun(
    runId: string,
    tenantId: string,
    patch: Parameters<SourceDiscoveryRepository["updateSearchRun"]>[2],
  ): Promise<void> {
    return withTenantTransaction(this.pool, tenantId, async (client) => {
      await client.query(
        `update search_runs
           set status=$2, coverage=$3, limitations=$4::jsonb,
               documents_captured=$5, failure_evidence=$6::jsonb
         where id=$1`,
        [
          runId,
          patch.status,
          patch.coverage,
          JSON.stringify(patch.limitations),
          patch.documentsCaptured,
          JSON.stringify(patch.failureEvidence),
        ],
      );
    });
  }

  insertOrGetObservation(
    input: Parameters<
      SourceDiscoveryRepository["insertOrGetObservation"]
    >[0],
  ): Promise<ObservationResult> {
    return withTenantTransaction(
      this.pool,
      input.tenantId,
      async (client) => {
        const inserted = await client.query<{ id: string }>(
          `insert into raw_observations (
            tenant_id,source_id,search_run_id,source_url,retrieved_at,
            raw_storage_key,raw_sha256,response_metadata,parser_version
          ) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
          on conflict (tenant_id, source_id, raw_sha256, source_url)
          do nothing returning id`,
          [
            input.tenantId,
            input.sourceId,
            input.searchRunId,
            input.sourceUrl,
            input.retrievedAt,
            input.rawStorageKey,
            input.rawSha256,
            JSON.stringify(input.responseMetadata),
            input.parserVersion,
          ],
        );
        const created = inserted.rows[0];
        if (created) return { id: created.id, created: true };

        const existing = await client.query<{ id: string }>(
          `select id from raw_observations
            where tenant_id=$1 and source_id=$2
              and raw_sha256=$3 and source_url=$4`,
          [
            input.tenantId,
            input.sourceId,
            input.rawSha256,
            input.sourceUrl,
          ],
        );
        const row = existing.rows[0];
        if (!row) {
          throw new Error("observation disappeared after conflict");
        }
        return { id: row.id, created: false };
      },
    );
  }

  linkObservation(
    tenantId: string,
    runId: string,
    observationId: string,
  ): Promise<void> {
    return withTenantTransaction(this.pool, tenantId, async (client) => {
      await client.query(
        `insert into search_run_observations (
          tenant_id,search_run_id,observation_id
        ) values ($1,$2,$3) on conflict do nothing`,
        [tenantId, runId, observationId],
      );
    });
  }

  insertDocumentCapture(
    input: Parameters<
      SourceDiscoveryRepository["insertDocumentCapture"]
    >[0],
  ): Promise<void> {
    return withTenantTransaction(
      this.pool,
      input.tenantId,
      async (client) => {
        await client.query(
          `insert into document_captures (
            tenant_id,source_id,observation_id,source_url,
            source_filename,detected_mime_type,byte_size,sha256,
            storage_key,malware_status,captured_at
          ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10)
          on conflict do nothing`,
          [
            input.tenantId,
            input.sourceId,
            input.observationId,
            input.sourceUrl,
            input.sourceFilename,
            input.detectedMimeType,
            input.byteSize,
            input.sha256,
            input.storageKey,
            input.capturedAt,
          ],
        );
      },
    );
  }
}

export class PostgresSourceDiscoveryQueue
implements SourceDiscoveryQueue {
  constructor(private readonly pool: Pool) {}

  enqueueNormalization(input: {
    job: SourceDiscoveryJob;
    observationId: string;
  }): Promise<{ jobId: string; created: boolean }> {
    return withTenantTransaction(
      this.pool,
      input.job.tenantId,
      (client) =>
        enqueueJob(client, {
          tenantId: input.job.tenantId,
          sourceId: input.job.sourceId,
          queueName: "normalization",
          normalizedQuery: { observationId: input.observationId },
          intendedFrom: null,
          intendedTo: null,
          scheduleOccurrence: input.job.scheduleOccurrence.toISOString(),
        }),
    );
  }

  completeSourceJob(
    job: SourceDiscoveryJob,
    result: unknown,
  ): Promise<void> {
    return withTenantTransaction(this.pool, job.tenantId, (client) =>
      completeJob(client, job.id, result),
    );
  }

  failSourceJob(
    job: SourceDiscoveryJob,
    failure: unknown,
    now: Date,
  ): Promise<void> {
    return withTenantTransaction(
      this.pool,
      job.tenantId,
      async (client) => {
        await failJob(client, job.id, failure, now);
      },
    );
  }
}
