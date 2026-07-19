import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type {
  EvidenceStore,
  PromoteValidatedInput,
  PutQuarantineInput,
  PutRawInput,
  StoredObject,
} from "./evidence-store.js";
import { quarantineKey, rawKey, validatedKey } from "./evidence-store.js";
import { readBody } from "./read-body.js";

interface Entry extends StoredObject { body: Buffer }

export class InMemoryEvidenceStore implements EvidenceStore {
  readonly #objects = new Map<string, Entry>();

  async putRaw(input: PutRawInput): Promise<StoredObject> {
    const body = await readBody(input.body);
    const actualHash = createHash("sha256").update(body).digest("hex");
    if (actualHash !== input.sha256) throw new Error("raw capture hash mismatch");
    const key = rawKey(input);
    const existing = this.#objects.get(key);
    if (existing) {
      if (existing.sha256 !== input.sha256 || existing.state !== "raw") throw new Error("raw key collision");
      return { key, sha256: existing.sha256, byteSize: existing.byteSize, state: "raw" };
    }
    const entry: Entry = { key, sha256: input.sha256, byteSize: body.byteLength, state: "raw", body };
    this.#objects.set(key, entry);
    return { key, sha256: entry.sha256, byteSize: entry.byteSize, state: "raw" };
  }

  async putQuarantine(input: PutQuarantineInput): Promise<StoredObject> {
    const key = quarantineKey(input);
    if (this.#objects.has(key)) throw new Error("immutable object already exists");
    const body = await readBody(input.body);
    const sha256 = createHash("sha256").update(body).digest("hex");
    const entry: Entry = { key, sha256, byteSize: body.byteLength, state: "quarantine", body };
    this.#objects.set(key, entry);
    return { key, sha256, byteSize: body.byteLength, state: "quarantine" };
  }

  async promoteValidated(input: PromoteValidatedInput): Promise<StoredObject> {
    const quarantine = this.#objects.get(input.quarantineKey);
    if (!quarantine || quarantine.state !== "quarantine") throw new Error("quarantine object not found");
    if (quarantine.sha256 !== input.expectedSha256) throw new Error("quarantine hash mismatch");
    const key = validatedKey({ tenantId: input.tenantId, sourceId: input.sourceId, sha256: input.expectedSha256, extension: input.extension });
    const existing = this.#objects.get(key);
    if (existing) {
      if (existing.sha256 !== input.expectedSha256 || existing.state !== "validated") throw new Error("validated key collision");
      return { key, sha256: existing.sha256, byteSize: existing.byteSize, state: "validated" };
    }
    const entry: Entry = { ...quarantine, key, state: "validated", body: Buffer.from(quarantine.body) };
    this.#objects.set(key, entry);
    return { key, sha256: entry.sha256, byteSize: entry.byteSize, state: "validated" };
  }

  async getStream(key: string): Promise<Readable> {
    const entry = this.#objects.get(key);
    if (!entry) throw new Error("object not found");
    return Readable.from(entry.body);
  }

  async hasValidated(sha256: string): Promise<boolean> {
    return [...this.#objects.values()].some((entry) => entry.state === "validated" && entry.sha256 === sha256);
  }

  async createDownloadUrl(key: string): Promise<string> {
    const entry = this.#objects.get(key);
    if (!entry || entry.state !== "validated") throw new Error("only validated objects can be downloaded");
    return `memory://${encodeURIComponent(key)}`;
  }
}
