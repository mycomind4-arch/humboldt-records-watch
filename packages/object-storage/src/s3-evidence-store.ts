import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { EvidenceStore, PromoteValidatedInput, PutQuarantineInput, PutRawInput, StoredObject } from "./evidence-store.js";
import { quarantineKey, rawKey, validatedKey } from "./evidence-store.js";
import { readBody } from "./read-body.js";

function isPreconditionFailure(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (("name" in error && error.name === "PreconditionFailed") || ("$metadata" in error && (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 412)));
}

export class S3EvidenceStore implements EvidenceStore {
  constructor(private readonly client: S3Client, private readonly bucket: string) {}

  async putRaw(input: PutRawInput): Promise<StoredObject> {
    const body = await readBody(input.body);
    const actualHash = createHash("sha256").update(body).digest("hex");
    if (actualHash !== input.sha256) throw new Error("raw capture hash mismatch");
    const key = rawKey(input);
    try {
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, IfNoneMatch: "*", Metadata: { sha256: input.sha256, state: "raw" } }));
    } catch (error) {
      if (!isPreconditionFailure(error)) throw error;
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      if (head.Metadata?.sha256 !== input.sha256 || head.Metadata?.state !== "raw") throw new Error("raw key collision");
    }
    return { key, sha256: input.sha256, byteSize: body.byteLength, state: "raw" };
  }

  async putQuarantine(input: PutQuarantineInput): Promise<StoredObject> {
    const key = quarantineKey(input);
    const body = await readBody(input.body);
    const sha256 = createHash("sha256").update(body).digest("hex");
    try {
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, IfNoneMatch: "*", Metadata: { sha256, state: "quarantine" } }));
    } catch (error) {
      if (isPreconditionFailure(error)) throw new Error("immutable object already exists");
      throw error;
    }
    return { key, sha256, byteSize: body.byteLength, state: "quarantine" };
  }

  async promoteValidated(input: PromoteValidatedInput): Promise<StoredObject> {
    const source = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: input.quarantineKey }));
    if (!source.Body) throw new Error("quarantine object has no body");
    const bytes = Buffer.from(await source.Body.transformToByteArray());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== input.expectedSha256) throw new Error("quarantine hash mismatch");
    const key = validatedKey({ tenantId: input.tenantId, sourceId: input.sourceId, sha256: input.expectedSha256, extension: input.extension });
    try {
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, IfNoneMatch: "*", Metadata: { sha256, state: "validated" } }));
    } catch (error) {
      if (!isPreconditionFailure(error)) throw error;
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      if (head.Metadata?.sha256 !== sha256 || head.Metadata?.state !== "validated") throw new Error("validated key collision");
    }
    return { key, sha256, byteSize: bytes.byteLength, state: "validated" };
  }

  async getStream(key: string): Promise<Readable> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!result.Body) throw new Error("object has no body");
    return Readable.from(Buffer.from(await result.Body.transformToByteArray()));
  }

  async hasValidated(sha256: string): Promise<boolean> {
    if (!/^[a-f0-9]{64}$/.test(sha256)) return false;
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: "validated/", ContinuationToken: continuationToken }));
      if (page.Contents?.some((object) => object.Key?.includes(`/${sha256}.`))) return true;
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
    return false;
  }

  async createDownloadUrl(key: string, expiresInSeconds = 300): Promise<string> {
    if (!key.startsWith("validated/")) throw new Error("only validated objects can be downloaded");
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: expiresInSeconds });
  }
}
