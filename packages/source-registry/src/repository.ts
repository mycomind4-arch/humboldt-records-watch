import type { PoolClient } from "pg";
import { SourceSchema, type Source } from "@records-watch/shared-types";

interface SourceRow {
  id: string;
  tenant_id: string;
  name: string;
  agency: string;
  source_type: Source["sourceType"];
  base_url: string;
  feed_url: string | null;
  adapter_id: Source["adapterId"];
  adapter_version: string;
  enabled: boolean;
  access_level: Source["accessLevel"];
  health_status: Source["healthStatus"];
  crawl_policy: Source["crawlPolicy"];
  known_limitations: string[];
}

function mapSource(row: SourceRow): Source {
  return SourceSchema.parse({
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    agency: row.agency,
    sourceType: row.source_type,
    baseUrl: row.base_url,
    feedUrl: row.feed_url,
    adapterId: row.adapter_id,
    adapterVersion: row.adapter_version,
    enabled: row.enabled,
    accessLevel: row.access_level,
    healthStatus: row.health_status,
    crawlPolicy: row.crawl_policy,
    knownLimitations: row.known_limitations,
  });
}

export type SourceInput = Omit<Source, "id">;

export async function upsertSource(client: PoolClient, source: SourceInput): Promise<Source> {
  const result = await client.query<SourceRow>(
    `insert into sources (
       tenant_id, name, agency, source_type, base_url, feed_url, adapter_id, adapter_version,
       enabled, access_level, health_status, crawl_policy, known_limitations
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb)
     on conflict (tenant_id, name) do update set
       agency = excluded.agency, source_type = excluded.source_type, base_url = excluded.base_url,
       feed_url = excluded.feed_url, adapter_id = excluded.adapter_id,
       adapter_version = excluded.adapter_version, enabled = excluded.enabled,
       access_level = excluded.access_level, health_status = excluded.health_status,
       crawl_policy = excluded.crawl_policy, known_limitations = excluded.known_limitations,
       updated_at = now()
     returning *`,
    [source.tenantId, source.name, source.agency, source.sourceType, source.baseUrl, source.feedUrl,
      source.adapterId, source.adapterVersion, source.enabled, source.accessLevel, source.healthStatus,
      JSON.stringify(source.crawlPolicy), JSON.stringify(source.knownLimitations)],
  );
  const row = result.rows[0];
  if (!row) throw new Error("source upsert returned no row");
  return mapSource(row);
}

export async function getSourceByName(client: PoolClient, tenantId: string, name: string): Promise<Source | null> {
  const result = await client.query<SourceRow>("select * from sources where tenant_id = $1 and name = $2", [tenantId, name]);
  return result.rows[0] ? mapSource(result.rows[0]) : null;
}

export async function getSourceById(client: PoolClient, tenantId: string, sourceId: string): Promise<Source | null> {
  const result = await client.query<SourceRow>("select * from sources where tenant_id = $1 and id = $2", [tenantId, sourceId]);
  return result.rows[0] ? mapSource(result.rows[0]) : null;
}

export async function getEnabledSourcesDue(client: PoolClient, now: Date): Promise<Source[]> {
  const result = await client.query<SourceRow>(
    `select * from sources where enabled = true and health_status <> 'blocked'
      and (last_successful_run_at is null or last_successful_run_at + make_interval(mins => (crawl_policy->>'intervalMinutes')::integer) <= $1)
      order by name`,
    [now],
  );
  return result.rows.map(mapSource);
}
