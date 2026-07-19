import type { PoolClient } from "pg";
import {
  AUDIT_CANONICALIZATION_VERSION,
  AUDIT_GENESIS_HASH,
  hashAuditEvent,
} from "./canonical-event.js";

export interface AppendAuditEventInput {
  tenantId: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: unknown;
  occurredAt?: Date;
}

export interface AuditEvent {
  id: string;
  tenantId: string;
  sequence: number;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: unknown;
  occurredAt: Date;
  previousHash: string;
  eventHash: string;
  canonicalizationVersion: string;
}

interface AuditEventRow {
  id: string;
  tenant_id: string;
  sequence: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: unknown;
  occurred_at: Date;
  previous_hash: string;
  event_hash: string;
  canonicalization_version: string;
}

function mapRow(row: AuditEventRow): AuditEvent {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    sequence: Number(row.sequence),
    actorId: row.actor_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    metadata: row.metadata,
    occurredAt: row.occurred_at,
    previousHash: row.previous_hash,
    eventHash: row.event_hash,
    canonicalizationVersion: row.canonicalization_version,
  };
}

export async function appendAuditEvent(
  client: PoolClient,
  input: AppendAuditEventInput,
): Promise<AuditEvent> {
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [input.tenantId]);
  const predecessor = await client.query<{ sequence: string; event_hash: string }>(
    `select sequence, event_hash
       from audit_events
      where tenant_id = $1
      order by sequence desc
      limit 1`,
    [input.tenantId],
  );
  const prior = predecessor.rows[0];
  const sequence = prior ? Number(prior.sequence) + 1 : 1;
  const previousHash = prior?.event_hash ?? AUDIT_GENESIS_HASH;
  const occurredAt = input.occurredAt ?? new Date();
  const eventHash = hashAuditEvent({
    tenantId: input.tenantId,
    sequence,
    actorId: input.actorId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    occurredAt,
    previousHash,
    metadata: input.metadata,
  });

  const result = await client.query<AuditEventRow>(
    `insert into audit_events (
       tenant_id, sequence, actor_id, action, target_type, target_id, metadata,
       occurred_at, previous_hash, event_hash, canonicalization_version
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     returning *`,
    [
      input.tenantId,
      sequence,
      input.actorId,
      input.action,
      input.targetType,
      input.targetId,
      input.metadata,
      occurredAt,
      previousHash,
      eventHash,
      AUDIT_CANONICALIZATION_VERSION,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("audit event insert returned no row");
  return mapRow(row);
}
