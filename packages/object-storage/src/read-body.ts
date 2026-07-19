import { Readable } from "node:stream";
import { DEFAULT_MAX_CAPTURE_BYTES } from "./evidence-store.js";

export async function readBody(
  body: Uint8Array | Readable,
  maxBytes = DEFAULT_MAX_CAPTURE_BYTES,
): Promise<Buffer> {
  if (body instanceof Uint8Array && !(body instanceof Readable)) {
    if (body.byteLength > maxBytes) throw new Error("capture exceeds maximum byte limit");
    return Buffer.from(body);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.byteLength;
    if (total > maxBytes) throw new Error("capture exceeds maximum byte limit");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}
