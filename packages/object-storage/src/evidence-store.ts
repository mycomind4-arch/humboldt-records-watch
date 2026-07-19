import type { Readable } from "node:stream";

export const DEFAULT_MAX_CAPTURE_BYTES = 50 * 1024 * 1024;

export interface StoredObject {
  key: string;
  sha256: string;
  byteSize: number;
  state: "quarantine" | "validated";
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
  putQuarantine(input: PutQuarantineInput): Promise<StoredObject>;
  promoteValidated(input: PromoteValidatedInput): Promise<StoredObject>;
  getStream(key: string): Promise<Readable>;
  hasValidated(sha256: string): Promise<boolean>;
  createDownloadUrl(key: string, expiresInSeconds?: number): Promise<string>;
}

export function quarantineKey(input: { tenantId: string; sourceId: string; captureId: string }): string {
  const identifiers = [input.tenantId, input.sourceId, input.captureId];
  for (const value of identifiers) {
    if (!/^[a-zA-Z0-9-]+$/.test(value)) throw new Error("storage identifiers must be opaque IDs");
  }
  return `quarantine/${input.tenantId}/${input.sourceId}/${input.captureId}`;
}

export function validatedKey(input: {
  tenantId: string;
  sourceId: string;
  sha256: string;
  extension: string;
}): string {
  if (!/^[a-f0-9]{64}$/.test(input.sha256)) throw new Error("invalid SHA-256");
  const extension = input.extension.toLowerCase().replace(/^\./, "");
  if (!/^[a-z0-9]{1,10}$/.test(extension)) throw new Error("invalid extension");
  return `validated/${input.tenantId}/${input.sourceId}/${input.sha256.slice(0, 2)}/${input.sha256}.${extension}`;
}
