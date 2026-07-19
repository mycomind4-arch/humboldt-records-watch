import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InMemoryEvidenceStore, validatedKey } from "../src/index.js";

const tenantId = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";
const sourceId = "9fa9d413-fbac-4ea9-a555-a2a2562b60bd";
const body = Buffer.from("%PDF-1.7\nfixture");
const sha256 = createHash("sha256").update(body).digest("hex");

describe("EvidenceStore contract", () => {
  it("does not overwrite a quarantine capture", async () => {
    const store = new InMemoryEvidenceStore();
    const input = { tenantId, sourceId, captureId: "capture-1", body };
    await store.putQuarantine(input);
    await expect(store.putQuarantine(input)).rejects.toThrow(/already exists/);
  });

  it("uses hash-addressed validated keys", () => {
    expect(validatedKey({ tenantId, sourceId, sha256, extension: "pdf" })).toBe(
      `validated/${tenantId}/${sourceId}/${sha256.slice(0, 2)}/${sha256}.pdf`,
    );
  });

  it("deduplicates identical validated content", async () => {
    const store = new InMemoryEvidenceStore();
    const first = await store.putQuarantine({ tenantId, sourceId, captureId: "first", body });
    const second = await store.putQuarantine({ tenantId, sourceId, captureId: "second", body });
    const promotedFirst = await store.promoteValidated({ tenantId, sourceId, quarantineKey: first.key, expectedSha256: sha256, extension: "pdf" });
    const promotedSecond = await store.promoteValidated({ tenantId, sourceId, quarantineKey: second.key, expectedSha256: sha256, extension: "pdf" });
    expect(promotedSecond.key).toBe(promotedFirst.key);
    expect(await store.hasValidated(sha256)).toBe(true);
  });

  it("never signs quarantine objects", async () => {
    const store = new InMemoryEvidenceStore();
    const captured = await store.putQuarantine({ tenantId, sourceId, captureId: "private", body });
    await expect(store.createDownloadUrl(captured.key)).rejects.toThrow(/validated/);
  });
});
