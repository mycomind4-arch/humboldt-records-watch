import type { EvidenceStore, StoredObject } from "@records-watch/object-storage";
import type { MalwareScanner, ScanResult } from "./clamav-client.js";

export type PromotionResult =
  | { status: "clean"; object: StoredObject }
  | Exclude<ScanResult, { status: "clean" }>;

export async function promoteCleanObject(input: {
  store: EvidenceStore;
  scanner: MalwareScanner;
  quarantineKey: string;
  tenantId: string;
  sourceId: string;
  expectedSha256: string;
  extension: string;
}): Promise<PromotionResult> {
  const stream = await input.store.getStream(input.quarantineKey);
  const scan = await input.scanner.scan(stream);
  if (scan.status !== "clean") return scan;
  const object = await input.store.promoteValidated({
    tenantId: input.tenantId,
    sourceId: input.sourceId,
    quarantineKey: input.quarantineKey,
    expectedSha256: input.expectedSha256,
    extension: input.extension,
  });
  return { status: "clean", object };
}
