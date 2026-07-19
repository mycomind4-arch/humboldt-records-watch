import type { PoolClient } from "pg";
import {
  AUDIT_CANONICALIZATION_VERSION,
  AUDIT_GENESIS_HASH,
  hashAuditEvent,
} from "./canonical-event.js";

export type AuditVerification =
  | { valid: true; eventCount: number }
  | {
      valid: false;
      eventCount: number;
      eventId: string;
      sequence: number;
      reason: "invalid_sequence" | "invalid_genesis" | "invalid_link" | "invalid_hash" | "unsupported_version";
    };

interface VerificationRow {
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

export async function verifyAuditChain(
  client: PoolClient,
  tenantId: string,
): Promise<AuditVerification> {
  const result = await client.query<VerificationRow>(
    "select * from audit_events where tenant_id = $1 order by sequence, id",
    [tenantId],
  );
  let expectedPreviousHash = AUDIT_GENESIS_HASH;
  let expectedSequence = 1;

  for (const row of result.rows) {
    const sequence = Number(row.sequence);
    const invalid = (reason: Exclude<AuditVerification, { valid: true }>["reason"]): AuditVerification => ({
      valid: false,
      eventCount: result.rows.length,
      eventId: row.id,
      sequence,
      reason,
    });
    if (sequence !== expectedSequence) return invalid("invalid_sequence");
    if (row.canonicalization_version !== AUDIT_CANONICALIZATION_VERSION) return invalid("unsupported_version");
    if (sequence === 1 && row.previous_hash !== AUDIT_GENESIS_HASH) return invalid("invalid_genesis");
    if (row.previous_hash !== expectedPreviousHash) return invalid("invalid_link");
    const expectedHash = hashAuditEvent({
      tenantId: row.tenant_id,
      sequence,
      actorId: row.actor_id,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      occurredAt: row.occurred_at,
      previousHash: row.previous_hash,
      metadata: row.metadata,
    });
    if (row.event_hash !== expectedHash) return invalid("invalid_hash");
    expectedPreviousHash = row.event_hash;
    expectedSequence += 1;
  }

  return { valid: true, eventCount: result.rows.length };
}
