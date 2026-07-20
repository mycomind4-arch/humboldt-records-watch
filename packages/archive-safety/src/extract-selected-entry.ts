import { type WriteStream } from "node:fs";
import { chmod, mkdir, open, rm, type FileHandle } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as yauzl from "yauzl";
import type { Entry, ZipFile } from "yauzl";
import { inspectZip } from "./inspect-zip.js";
import type { ArchiveLimits, ExtractedEntry } from "./types.js";

function openZip(path: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (error, zip) => {
      if (error) reject(error);
      else if (!zip) reject(new Error("ZIP open returned no file"));
      else resolve(zip);
    });
  });
}

function openEntryStream(zip: ZipFile, selectedName: string): Promise<Readable> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    zip.once("error", fail);
    zip.on("entry", (entry: Entry) => {
      if (settled) return;
      if (entry.fileName !== selectedName) {
        zip.readEntry();
        return;
      }
      zip.openReadStream(entry, (error, stream) => {
        if (error) fail(error);
        else if (!stream) fail(new Error("ZIP entry stream was not returned"));
        else {
          settled = true;
          resolve(stream);
        }
      });
    });
    zip.once("end", () => {
      if (!settled) fail(new Error(`selected entry not found: ${selectedName}`));
    });
    zip.readEntry();
  });
}

async function closeQuietly(handle: FileHandle | null): Promise<void> {
  if (!handle) return;
  try {
    await handle.close();
  } catch {
    // The stream may already have closed the underlying descriptor.
  }
}

export async function extractSelectedEntry(
  archivePath: string,
  entryName: string,
  destination: string,
  limits: ArchiveLimits,
): Promise<ExtractedEntry> {
  const inspection = await inspectZip(archivePath, limits);
  if (entryName !== inspection.selectedDbf) {
    throw new Error("selected entry does not match inspected DBF");
  }

  await mkdir(destination, { recursive: true, mode: 0o700 });
  await chmod(destination, 0o700);
  const outputName = basename(entryName.replaceAll("\\", "/"));
  if (!outputName || outputName === "." || outputName === "..") {
    throw new Error("selected entry has no safe output filename");
  }
  const outputPath = join(destination, outputName);
  const zip = await openZip(archivePath);
  let outputHandle: FileHandle | null = null;
  let output: WriteStream | null = null;
  let input: Readable | null = null;
  let createdOutput = false;
  let bytes = 0;
  const effectiveLimit = Math.min(limits.maxEntryBytes, limits.maxExtractedBytes);
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > effectiveLimit) {
        callback(new Error("entry byte limit exceeded during extraction"));
      } else {
        callback(null, chunk);
      }
    },
  });

  try {
    input = await openEntryStream(zip, entryName);
    outputHandle = await open(outputPath, "wx", 0o600);
    createdOutput = true;
    output = outputHandle.createWriteStream({ autoClose: true });
    await pipeline(input, counter, output);
    const evidence = inspection.entries.find((entry) => entry.name === entryName);
    if (!evidence) throw new Error("selected entry evidence is missing");
    if (bytes !== evidence.uncompressedBytes) {
      throw new Error("extracted byte count does not match central directory");
    }
    return { name: outputName, path: outputPath, bytes };
  } catch (error) {
    input?.destroy();
    output?.destroy();
    await closeQuietly(outputHandle);
    if (createdOutput) await rm(outputPath, { force: true });
    throw error;
  } finally {
    await closeQuietly(outputHandle);
    zip.close();
  }
}
