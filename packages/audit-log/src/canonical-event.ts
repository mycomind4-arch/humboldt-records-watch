import { createHash } from "node:crypto";

export const AUDIT_CANONICALIZATION_VERSION = "records-watch-audit-v1";
export const AUDIT_GENESIS_HASH = "0".repeat(64);

export interface AuditEventHashInput {
  tenantId: string;
  sequence: number;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  occurredAt: Date;
  previousHash: string;
  metadata: unknown;
}

function sortKeysRecursively(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysRecursively);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortKeysRecursively(item)]),
    );
  }
  return value;
}

export function canonicalEvent(input: AuditEventHashInput): string {
  return JSON.stringify({
    version: AUDIT_CANONICALIZATION_VERSION,
    tenantId: input.tenantId,
    sequence: input.sequence,
    actorId: input.actorId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    occurredAt: input.occurredAt.toISOString(),
    previousHash: input.previousHash,
    metadata: sortKeysRecursively(input.metadata),
  });
}

export function hashAuditEvent(input: AuditEventHashInput): string {
  return createHash("sha256").update(canonicalEvent(input), "utf8").digest("hex");
}
