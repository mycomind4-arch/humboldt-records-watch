export interface DetectedContentType {
  mimeType: string;
  extension: string;
  confidence: "high" | "medium" | "low";
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

export async function detectContentType(prefix: Uint8Array): Promise<DetectedContentType> {
  if (startsWith(prefix, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { mimeType: "application/pdf", extension: "pdf", confidence: "high" };
  if (startsWith(prefix, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mimeType: "image/png", extension: "png", confidence: "high" };
  if (startsWith(prefix, [0xff, 0xd8, 0xff])) return { mimeType: "image/jpeg", extension: "jpg", confidence: "high" };
  if (startsWith(prefix, [0x50, 0x4b, 0x03, 0x04])) return { mimeType: "application/zip", extension: "zip", confidence: "high" };
  const text = Buffer.from(prefix).toString("utf8").trimStart().toLowerCase();
  if (text.startsWith("<?xml") || text.startsWith("<rss") || text.startsWith("<feed")) return { mimeType: "application/xml", extension: "xml", confidence: "medium" };
  if (text.startsWith("<!doctype html") || text.startsWith("<html")) return { mimeType: "text/html", extension: "html", confidence: "medium" };
  return { mimeType: "application/octet-stream", extension: "bin", confidence: "low" };
}
