import type { PoolClient, QueryResultRow } from "pg";

export interface TenantRepository<T extends QueryResultRow> {
  insert(values: Record<string, unknown>): Promise<T>;
  list(): Promise<T[]>;
}

function assertIdentifier(value: string): string {
  if (!/^[a-z_]+$/.test(value)) throw new Error("unsafe SQL identifier");
  return value;
}

export function createTenantRepository<T extends QueryResultRow>(
  client: PoolClient,
  tableName: string,
  columns: readonly string[],
): TenantRepository<T> {
  const table = assertIdentifier(tableName);
  const safeColumns = columns.map(assertIdentifier);
  return {
    async insert(values) {
      const selected = safeColumns.filter((column) => values[column] !== undefined);
      if (selected.length === 0) throw new Error("at least one value is required");
      const placeholders = selected.map((_, index) => `$${index + 1}`);
      const result = await client.query<T>(
        `insert into ${table} (${selected.join(",")}) values (${placeholders.join(",")}) returning *`,
        selected.map((column) => values[column]),
      );
      const row = result.rows[0];
      if (!row) throw new Error(`insert into ${table} returned no row`);
      return row;
    },
    async list() {
      const result = await client.query<T>(`select * from ${table} order by created_at desc`);
      return result.rows;
    },
  };
}

export function createRepositories(client: PoolClient) {
  return {
    sources: createTenantRepository(client, "sources", ["tenant_id","name","agency","source_type","base_url","feed_url","adapter_id","adapter_version","access_level","health_status","enabled","crawl_policy","known_limitations"]),
    jobs: createTenantRepository(client, "search_jobs", ["tenant_id","source_id","queue_name","normalized_query","schedule_occurrence","idempotency_key","status","available_at"]),
    runs: createTenantRepository(client, "search_runs", ["tenant_id","job_id","source_id","adapter_version","started_at","status","requested_parameters","coverage"]),
    observations: createTenantRepository(client, "raw_observations", ["tenant_id","source_id","search_run_id","external_id","source_url","retrieved_at","raw_storage_key","raw_sha256","response_metadata","parser_version"]),
    documents: createTenantRepository(client, "document_captures", ["tenant_id","source_id","observation_id","source_url","detected_mime_type","byte_size","sha256","storage_key","malware_status","captured_at"]),
    normalizedRecords: createTenantRepository(client, "normalized_records", ["tenant_id","source_id","record_type","natural_key","current_observation_id","normalized_data","normalized_hash","first_observed_at","last_observed_at"]),
    changes: createTenantRepository(client, "change_events", ["tenant_id","normalized_record_id","current_observation_id","change_type","materiality","differences","detected_at"]),
    auditEvents: createTenantRepository(client, "audit_events", ["tenant_id","actor_id","action","target_type","target_id","metadata","occurred_at"]),
  };
}
