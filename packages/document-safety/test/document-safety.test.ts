import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryEvidenceStore } from "@records-watch/object-storage";
import { ClamAvClient, detectContentType, promoteCleanObject } from "../src/index.js";

const tenantId = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";
const sourceId = "9fa9d413-fbac-4ea9-a555-a2a2562b60bd";
const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))); });

async function scannerServer(reply: string): Promise<number> {
  const server = createServer((socket) => {
    socket.on("data", () => undefined);
    socket.on("end", () => socket.end(reply));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server did not bind");
  return address.port;
}

describe("document safety", () => {
  it("detects content from bytes rather than headers", async () => {
    expect(await detectContentType(Buffer.from("%PDF-1.7"))).toEqual({ mimeType: "application/pdf", extension: "pdf", confidence: "high" });
    expect((await detectContentType(Buffer.from("unknown"))).mimeType).toBe("application/octet-stream");
  });

  it("keeps an object quarantined when the scanner is unavailable", async () => {
    const store = new InMemoryEvidenceStore();
    const body = Buffer.from("%PDF fixture");
    const sha256 = createHash("sha256").update(body).digest("hex");
    const captured = await store.putQuarantine({ tenantId, sourceId, captureId: "scan-failed", body });
    const result = await promoteCleanObject({
      store,
      scanner: { scan: async () => ({ status: "scan_failed", error: "unavailable" }) },
      quarantineKey: captured.key,
      tenantId,
      sourceId,
      expectedSha256: sha256,
      extension: "pdf",
    });
    expect(result.status).toBe("scan_failed");
    expect(await store.hasValidated(sha256)).toBe(false);
  });

  it("promotes only a clean object", async () => {
    const store = new InMemoryEvidenceStore();
    const body = Buffer.from("%PDF fixture");
    const sha256 = createHash("sha256").update(body).digest("hex");
    const captured = await store.putQuarantine({ tenantId, sourceId, captureId: "clean", body });
    const result = await promoteCleanObject({
      store,
      scanner: { scan: async () => ({ status: "clean" }) },
      quarantineKey: captured.key,
      tenantId,
      sourceId,
      expectedSha256: sha256,
      extension: "pdf",
    });
    expect(result.status).toBe("clean");
    expect(await store.hasValidated(sha256)).toBe(true);
  });

  it("implements ClamAV INSTREAM clean and infected responses", async () => {
    const cleanPort = await scannerServer("stream: OK\0");
    const clean = await new ClamAvClient({ host: "127.0.0.1", port: cleanPort }).scan(Readable.from("safe"));
    expect(clean).toEqual({ status: "clean" });

    const infectedPort = await scannerServer("stream: Test.Signature FOUND\0");
    const infected = await new ClamAvClient({ host: "127.0.0.1", port: infectedPort }).scan(Readable.from("bad"));
    expect(infected).toEqual({ status: "infected", signature: "Test.Signature" });
  });
});
