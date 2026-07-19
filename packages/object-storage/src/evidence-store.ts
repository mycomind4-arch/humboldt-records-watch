import type { Readable } from "node:stream";

export const DEFAULT_MAX_CAPTURE_BYTES = 50 * 1024 * 1024;

export interface StoredObject {
  key: string;
  sha256: string;
  byteSize: number;
  state: "raw" | "quarantine" | "validated";
}

export interface PutRawInput {
  tenantId: string;
  sourceId: string;
  capturedAt: Date;
  sha256: string;
  extension: string;
  body: Uint8Array | Readable;
}

export interface PutQuarantineInput {
  tenantId: string;
  sourceId: string;
  captureId: string;
  body: Uint8Array | Readable;
}

export interface PromoteValidatedInput {
  tenantId: string;
  sourceId: string;
  quarantineKey: string;
  expectedSha256: string;
  extension: string;
}

export interface EvidenceStore {
  putRaw(input: PutRawInput): Promise<StoredObject>;
  putQuarantine(input: PutQuarantineInput): Promise<StoredObject>;
  promoteValidated(input: PromoteValidatedInput): Promise<StoredObject>;
  getStream(key: string): Promise<Readable>;
  hasValidated(sha256: string): Promise<boolean>;
  createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string>;
}

function assertOpaqueIdentifiers(values: readonly string[]): void {
  for (const value of values) {
    if (!/^[a-zA-Z0-9-]+$/.test(value)) throw new Error("storage identifiers must be opaque IDs");
  }
}

function normalizeExtension(value: string): string {
  const extension = value.toLowerCase().replace(/^\./, "");
  if (!/^[a-z0-9]{1,10}$/.test(extension)) throw new Error("invalid extension");
  return extension;
}

export function rawKey(input: {
  tenantId: string;
  sourceId: string;
  capturedAt: Date;
  sha256: string;
  extension: string;
}): string {
  assertOpaqueIdentifiers([input.tenantId, input.sourceId]);
  if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw new Error("invalid SHA-256");
  const year = input.capturedAt.getUTCFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new Error("invalid capture year");
  return `raw/${input.tenantId}/${input.sourceId}/${year}/${input.sha256}.${normalizeExtension(input.extension)}`;
}

export function quarantineKey(input: { tenantId: string; sourceId: string; captureId: string }): string {
  assertOpaqueIdentifiers([input.tenantId, input.sourceId, input.captureId]);
  return `quarantine/${input.tenantId}/${input.sourceId}/${input.captureId}`;
}

export function validatedKey(input: {
  tenantId: string;
  sourceId: string;
  sha256: string;
  extension: string;
}): string {
  assertOpaqueIdentifiers([input.tenantId, input.sourceId]);
  if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw new Error("invalid SHA-256");
  const extension = normalizeExtension(input.extension);
  return `validated/${input.tenantId}/${input.sourceId}/${input.sha256.slice(0, 2)}/${input.sha256}.${extension}`;
}
