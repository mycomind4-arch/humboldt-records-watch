import type { Pool, PoolClient } from "pg";
import { appendAuditEvent } from "@records-watch/audit-log";
import {
  canonicalHash,
  classifyChange,
  diffRecords,
  type ChangeType,
  type ComparableRecord,
} from "@records-watch/change-detection";
import { withTenantTransaction } from "@records-watch/database";
import { completeJob } from "@records-watch/job-queue";
import type {
  CoverageClassification,
  FieldDifference,
} from "@records-watch/shared-types";
import type { NormalizedRecordInput } from "@records-watch/source-contracts";

export interface ProcessingJob {
  id: string;
  tenantId: string;
  sourceId: string;
  observationId: string;
  actorId: string | null;
}

export interface ProcessingObservation {
  id: string;
  tenantId: string;
  sourceId: string;
  retrievedAt: Date;
  parserVersion: string;
  coverage: CoverageClassification;
  responseMetadata: Record<string, unknown>;
  searchRunId?: string;
  externalId?: string | null;
  sourceUrl?: string;
  rawStorageKey?: string;
  rawSha256?: string;
}

export interface ExistingRecord extends ComparableRecord {
  id: string;
  currentObservationId: string;
}

export interface ChangeEventInput {
  tenantId: string;
  recordId: string;
  previousObservationId: string | null;
  currentObservationId: string;
  changeType: ChangeType;
  materiality: "informational" | "notable" | "high";
  differences: FieldDifference[];
  detectedAt: Date;
}

export interface ProcessingTransaction {
  getObservation(observationId: string): Promise<ProcessingObservation | null>;
  getDocumentVersions(observationId: string): Promise<Record<string, string>>;
  lockRecord(
    tenantId: string,
    sourceId: string,
    naturalKey: string,
  ): Promise<ExistingRecord | null>;
  insertRecord(input: {
    tenantId: string;
    sourceId: string;
    externalId: string;
    recordType: NormalizedRecordInput["recordType"];
    naturalKey: string;
    observationId: string;
    normalizedData: Record<string, unknown>;
    normalizedHash: string;
    observedAt: Date;
  }): Promise<string>;
  updateRecord(input: {
    recordId: string;
    observationId: string;
    normalizedData: Record<string, unknown>;
    normalizedHash: string;
    observedAt: Date;
  }): Promise<void>;
  linkObservation(input: {
    tenantId: string;
    recordId: string;
    observationId: string;
    observedAt: Date;
  }): Promise<void>;
  insertChangeEvent(input: ChangeEventInput): Promise<string | null>;
  appendAuditEvent(input: {
    tenantId: string;
    actorId: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    metadata: unknown;
    occurredAt: Date;
  }): Promise<void>;
  completeJob(jobId: string, result: unknown): Promise<void>;
}

export interface ProcessingDependencies {
  adapter: {
    normalize(
      observation: ProcessingObservation,
    ): Promise<NormalizedRecordInput[]>;
  };
  withTransaction<T>(
    tenantId: string,
    work: (transaction: ProcessingTransaction) => Promise<T>,
  ): Promise<T>;
  now: () => Date;
}

export interface ProcessingResult {
  observationId: string;
  recordsProcessed: number;
  changeEventsCreated: number;
}

function documentVersionsForRecord(
  normalizedData: NormalizedRecordInput["normalizedData"],
  versions: Record<string, string>,
): Record<string, string> {
  const selected: Record<string, string> = {};
  for (const url of normalizedData.documentUrls) {
    const version = versions[url];
    if (version) selected[url] = version;
  }
  return selected;
}

function enrichRecord(
  input: NormalizedRecordInput,
  coverage: CoverageClassification,
  documentVersions: Record<string, string>,
): ComparableRecord {
  const selectedVersions = documentVersionsForRecord(
    input.normalizedData,
    documentVersions,
  );
  const normalizedData: Record<string, unknown> =
    Object.keys(selectedVersions).length > 0
      ? { ...input.normalizedData, documentVersions: selectedVersions }
      : input.normalizedData;
  return {
    normalizedData,
    normalizedHash:
      Object.keys(selectedVersions).length > 0
        ? canonicalHash(normalizedData)
        : input.normalizedHash,
    coverage,
  };
}

function materialityFor(
  changeType: ChangeType,
): ChangeEventInput["materiality"] {
  if (changeType === "coverage_reduced") return "high";
  if (changeType === "new_record") return "informational";
  return "notable";
}

function assertJobObservation(
  observation: ProcessingObservation | null,
  job: ProcessingJob,
): ProcessingObservation {
  if (!observation) throw new Error("processing observation was not found");
  if (observation.tenantId !== job.tenantId) {
    throw new Error("processing observation belongs to another tenant");
  }
  if (observation.sourceId !== job.sourceId) {
    throw new Error("processing observation belongs to another source");
  }
  return observation;
}

export async function processObservation(
  deps: ProcessingDependencies,
  job: ProcessingJob,
): Promise<ProcessingResult> {
  return deps.withTransaction(job.tenantId, async (transaction) => {
    const observation = assertJobObservation(
      await transaction.getObservation(job.observationId),
      job,
    );
    const [normalizedRecords, documentVersions] = await Promise.all([
      deps.adapter.normalize(observation),
      transaction.getDocumentVersions(observation.id),
    ]);

    let changeEventsCreated = 0;
    for (const input of normalizedRecords) {
      const current = enrichRecord(
        input,
        observation.coverage,
        documentVersions,
      );
      const existing = await transaction.lockRecord(
        job.tenantId,
        job.sourceId,
        input.naturalKey,
      );
      const differences = existing
        ? diffRecords(existing.normalizedData, current.normalizedData)
        : [];
      const changeType = classifyChange(existing, current, differences);
      const recordId = existing
        ? existing.id
        : await transaction.insertRecord({
            tenantId: job.tenantId,
            sourceId: job.sourceId,
            externalId: input.externalId,
            recordType: input.recordType,
            naturalKey: input.naturalKey,
            observationId: observation.id,
            normalizedData: current.normalizedData,
            normalizedHash: current.normalizedHash,
            observedAt: observation.retrievedAt,
          });

      if (existing) {
        await transaction.updateRecord({
          recordId,
          observationId: observation.id,
          normalizedData: current.normalizedData,
          normalizedHash: current.normalizedHash,
          observedAt: observation.retrievedAt,
        });
      }

      await transaction.linkObservation({
        tenantId: job.tenantId,
        recordId,
        observationId: observation.id,
        observedAt: observation.retrievedAt,
      });

      if (changeType) {
        const detectedAt = deps.now();
        const changeEventId = await transaction.insertChangeEvent({
          tenantId: job.tenantId,
          recordId,
          previousObservationId: existing?.currentObservationId ?? null,
          currentObservationId: observation.id,
          changeType,
          materiality: materialityFor(changeType),
          differences,
          detectedAt,
        });
        if (changeEventId) {
          changeEventsCreated += 1;
          await transaction.appendAuditEvent({
            tenantId: job.tenantId,
            actorId: job.actorId,
            action: "normalized_record_changed",
            targetType: "change_event",
            targetId: changeEventId,
            metadata: {
              recordId,
              naturalKey: input.naturalKey,
              changeType,
              observationId: observation.id,
            },
            occurredAt: detectedAt,
          });
        }
      }
    }

    const result: ProcessingResult = {
      observationId: observation.id,
      recordsProcessed: normalizedRecords.length,
      changeEventsCreated,
    };
    await transaction.completeJob(job.id, result);
    return result;
  });
}

interface ObservationRow {
  id: string;
  tenant_id: string;
  source_id: string;
  search_run_id: string;
  external_id: string | null;
  source_url: string;
  retrieved_at: Date;
  raw_storage_key: string;
  raw_sha256: string;
  response_metadata: Record<string, unknown>;
  parser_version: string;
  coverage: CoverageClassification;
}

interface RecordRow {
  id: string;
  current_observation_id: string;
  normalized_data: Record<string, unknown>;
  normalized_hash: string;
  coverage: CoverageClassification;
}

class PostgresProcessingTransaction implements ProcessingTransaction {
  constructor(private readonly client: PoolClient) {}

  async getObservation(
    observationId: string,
  ): Promise<ProcessingObservation | null> {
    const result = await this.client.query<ObservationRow>(
      `select ro.id, ro.tenant_id, ro.source_id, ro.search_run_id,
              ro.external_id, ro.source_url, ro.retrieved_at,
              ro.raw_storage_key, ro.raw_sha256, ro.response_metadata,
              ro.parser_version, sr.coverage
         from raw_observations ro
         join search_runs sr on sr.id = ro.search_run_id
        where ro.id = $1`,
      [observationId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      tenantId: row.tenant_id,
      sourceId: row.source_id,
      searchRunId: row.search_run_id,
      externalId: row.external_id,
      sourceUrl: row.source_url,
      retrievedAt: row.retrieved_at,
      rawStorageKey: row.raw_storage_key,
      rawSha256: row.raw_sha256,
      responseMetadata: row.response_metadata,
      parserVersion: row.parser_version,
      coverage: row.coverage,
    };
  }

  async getDocumentVersions(
    observationId: string,
  ): Promise<Record<string, string>> {
    const result = await this.client.query<{
      source_url: string;
      sha256: string;
    }>(
      `select distinct on (source_url) source_url, sha256
         from document_captures
        where observation_id = $1
        order by source_url, captured_at desc`,
      [observationId],
    );
    return Object.fromEntries(
      result.rows.map((row) => [row.source_url, row.sha256]),
    );
  }

  async lockRecord(
    tenantId: string,
    sourceId: string,
    naturalKey: string,
  ): Promise<ExistingRecord | null> {
    const result = await this.client.query<RecordRow>(
      `select nr.id, nr.current_observation_id, nr.normalized_data,
              nr.normalized_hash, coalesce(sr.coverage, 'unknown') as coverage
         from normalized_records nr
         left join raw_observations ro on ro.id = nr.current_observation_id
         left join search_runs sr on sr.id = ro.search_run_id
        where nr.tenant_id = $1 and nr.source_id = $2 and nr.natural_key = $3
        for update of nr`,
      [tenantId, sourceId, naturalKey],
    );
    const row = result.rows[0];
    return row
      ? {
          id: row.id,
          currentObservationId: row.current_observation_id,
          normalizedData: row.normalized_data,
          normalizedHash: row.normalized_hash,
          coverage: row.coverage,
        }
      : null;
  }

  async insertRecord(
    input: Parameters<ProcessingTransaction["insertRecord"]>[0],
  ): Promise<string> {
    const result = await this.client.query<{ id: string }>(
      `insert into normalized_records (
         tenant_id, source_id, external_id, record_type, natural_key,
         current_observation_id, normalized_data, normalized_hash,
         first_observed_at, last_observed_at
       ) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$9)
       returning id`,
      [
        input.tenantId,
        input.sourceId,
        input.externalId,
        input.recordType,
        input.naturalKey,
        input.observationId,
        JSON.stringify(input.normalizedData),
        input.normalizedHash,
        input.observedAt,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("normalized record insert returned no row");
    return row.id;
  }

  async updateRecord(
    input: Parameters<ProcessingTransaction["updateRecord"]>[0],
  ): Promise<void> {
    const result = await this.client.query(
      `update normalized_records
          set current_observation_id = $2,
              normalized_data = $3::jsonb,
              normalized_hash = $4,
              last_observed_at = $5
        where id = $1`,
      [
        input.recordId,
        input.observationId,
        JSON.stringify(input.normalizedData),
        input.normalizedHash,
        input.observedAt,
      ],
    );
    if (result.rowCount !== 1) throw new Error("normalized record update failed");
  }

  async linkObservation(
    input: Parameters<ProcessingTransaction["linkObservation"]>[0],
  ): Promise<void> {
    await this.client.query(
      `insert into record_observations (
         tenant_id, normalized_record_id, observation_id, observed_at
       ) values ($1,$2,$3,$4)
       on conflict do nothing`,
      [input.tenantId, input.recordId, input.observationId, input.observedAt],
    );
  }

  async insertChangeEvent(input: ChangeEventInput): Promise<string | null> {
    const result = await this.client.query<{ id: string }>(
      `insert into change_events (
         tenant_id, normalized_record_id, previous_observation_id,
         current_observation_id, change_type, materiality,
         differences, detected_at
       ) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
       on conflict (tenant_id, normalized_record_id, current_observation_id, change_type)
       do nothing
       returning id`,
      [
        input.tenantId,
        input.recordId,
        input.previousObservationId,
        input.currentObservationId,
        input.changeType,
        input.materiality,
        JSON.stringify(input.differences),
        input.detectedAt,
      ],
    );
    return result.rows[0]?.id ?? null;
  }

  async appendAuditEvent(
    input: Parameters<ProcessingTransaction["appendAuditEvent"]>[0],
  ): Promise<void> {
    await appendAuditEvent(this.client, input);
  }

  async completeJob(jobId: string, result: unknown): Promise<void> {
    await completeJob(this.client, jobId, result);
  }
}

export function createPostgresProcessingDependencies(
  pool: Pool,
  adapter: ProcessingDependencies["adapter"],
  now: () => Date = () => new Date(),
): ProcessingDependencies {
  return {
    adapter,
    now,
    withTransaction: (tenantId, work) =>
      withTenantTransaction(pool, tenantId, (client) =>
        work(new PostgresProcessingTransaction(client)),
      ),
  };
}
