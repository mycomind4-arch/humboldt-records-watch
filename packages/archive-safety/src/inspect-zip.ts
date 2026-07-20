import { stat } from "node:fs/promises";
import * as yauzl from "yauzl";
import type { Entry, ZipFile } from "yauzl";
import type {
  ArchiveLimits,
  ZipEntryEvidence,
  ZipInspection,
} from "./types.js";

function validateLimits(limits: ArchiveLimits): void {
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${name} must be a positive safe integer`);
    }
  }
}

function normalizeZipError(error: unknown): Error {
  const source = error instanceof Error ? error : new Error(String(error));
  if (/invalid relative path|absolute path/i.test(source.message)) {
    return new Error(`unsafe path: ${source.message}`);
  }
  if (/null|nul|invalid character/i.test(source.message)) {
    return new Error(`ZIP entry contains NUL or invalid filename bytes: ${source.message}`);
  }
  return source;
}

function safeEntryName(name: string): string {
  if (name.includes("\u0000")) throw new Error("ZIP entry contains NUL byte");
  const normalizedSeparators = name.replaceAll("\\", "/");
  if (!normalizedSeparators) throw new Error("unsafe path: empty ZIP entry name");
  if (
    normalizedSeparators.startsWith("/") ||
    /^[A-Za-z]:\//.test(normalizedSeparators)
  ) {
    throw new Error(`unsafe path: ${name}`);
  }
  const segments = normalizedSeparators.split("/");
  for (const [index, segment] of segments.entries()) {
    if (segment === "..") throw new Error(`unsafe path: ${name}`);
    if (segment === "" && index !== segments.length - 1) {
      throw new Error(`unsafe path: ${name}`);
    }
  }
  return normalizedSeparators;
}

function isDirectory(entry: Entry): boolean {
  return entry.fileName.endsWith("/");
}

function isSymlink(entry: Entry): boolean {
  const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
  return (unixMode & 0o170000) === 0o120000;
}

function inspectEntry(
  entry: Entry,
  limits: ArchiveLimits,
): { evidence: ZipEntryEvidence; dbfCandidate: string | null } {
  const safeName = safeEntryName(entry.fileName);
  if ((entry.generalPurposeBitFlag & 0x0001) !== 0) {
    throw new Error(`encrypted entry is not supported: ${safeName}`);
  }
  if (isSymlink(entry)) throw new Error(`symlink entry is not allowed: ${safeName}`);
  if (entry.uncompressedSize > limits.maxEntryBytes) {
    throw new Error(`entry byte limit exceeded: ${safeName}`);
  }
  return {
    evidence: {
      name: safeName,
      compressedBytes: entry.compressedSize,
      uncompressedBytes: entry.uncompressedSize,
    },
    dbfCandidate:
      !isDirectory(entry) && safeName.toLowerCase().endsWith(".dbf")
        ? safeName
        : null,
  };
}

function openZip(path: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (error, zip) => {
      if (error) reject(normalizeZipError(error));
      else if (!zip) reject(new Error("ZIP open returned no file"));
      else resolve(zip);
    });
  });
}

export async function inspectZip(
  path: string,
  limits: ArchiveLimits,
): Promise<ZipInspection> {
  validateLimits(limits);
  const archive = await stat(path);
  if (!archive.isFile()) throw new Error("archive path must be a regular file");
  if (archive.size > limits.maxArchiveBytes) {
    throw new Error("archive byte limit exceeded");
  }

  const zip = await openZip(path);
  const entries: ZipEntryEvidence[] = [];
  const dbfCandidates: string[] = [];
  let totalUncompressedBytes = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: unknown): void => {
        if (settled) return;
        settled = true;
        reject(normalizeZipError(error));
      };
      zip.once("error", fail);
      zip.on("entry", (entry: Entry) => {
        try {
          if (entries.length + 1 > limits.maxEntries) {
            throw new Error("entry limit exceeded");
          }
          const inspected = inspectEntry(entry, limits);
          entries.push(inspected.evidence);
          totalUncompressedBytes += inspected.evidence.uncompressedBytes;
          if (totalUncompressedBytes > limits.maxExtractedBytes) {
            throw new Error("extracted byte limit exceeded");
          }
          if (inspected.dbfCandidate) dbfCandidates.push(inspected.dbfCandidate);
          zip.readEntry();
        } catch (error) {
          fail(error);
        }
      });
      zip.once("end", () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }

  if (dbfCandidates.length === 0) throw new Error("missing DBF candidate");
  if (dbfCandidates.length > 1) throw new Error("ambiguous DBF candidates");
  const selectedDbf = dbfCandidates[0];
  if (!selectedDbf) throw new Error("missing DBF candidate");

  return { entries, selectedDbf, totalUncompressedBytes };
}
