import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finished } from "node:stream/promises";
import { ZipFile } from "yazl";

export interface ZipFixtureEntry {
  name: string;
  body: string | Uint8Array;
  mode?: number;
}

export interface ZipFixtureOptions {
  replaceNames?: Array<{ from: string; to: string }>;
  markEncrypted?: boolean;
}

export interface ZipFixture {
  directory: string;
  path: string;
  cleanup(): Promise<void>;
}

function replaceEvery(buffer: Buffer, from: Buffer, to: Buffer): void {
  if (from.length !== to.length) throw new Error("fixture filename replacements must preserve byte length");
  let offset = 0;
  while (offset < buffer.length) {
    const index = buffer.indexOf(from, offset);
    if (index < 0) break;
    to.copy(buffer, index);
    offset = index + to.length;
  }
}

function setEncryptedFlags(buffer: Buffer): void {
  for (let offset = 0; offset <= buffer.length - 10; offset += 1) {
    const signature = buffer.readUInt32LE(offset);
    if (signature === 0x04034b50) {
      buffer.writeUInt16LE(buffer.readUInt16LE(offset + 6) | 0x0001, offset + 6);
    } else if (signature === 0x02014b50) {
      buffer.writeUInt16LE(buffer.readUInt16LE(offset + 8) | 0x0001, offset + 8);
    }
  }
}

export async function createZipFixture(
  entries: ZipFixtureEntry[],
  options: ZipFixtureOptions = {},
): Promise<ZipFixture> {
  const directory = await mkdtemp(join(tmpdir(), "records-watch-zip-"));
  const path = join(directory, "fixture.zip");
  const zip = new ZipFile();

  for (const entry of entries) {
    const body = typeof entry.body === "string" ? Buffer.from(entry.body) : Buffer.from(entry.body);
    zip.addBuffer(body, entry.name, entry.mode === undefined ? undefined : { mode: entry.mode });
  }

  const output = createWriteStream(path, { flags: "wx", mode: 0o600 });
  zip.outputStream.pipe(output);
  zip.end();
  await finished(output);

  if ((options.replaceNames?.length ?? 0) > 0 || options.markEncrypted) {
    const bytes = await readFile(path);
    for (const replacement of options.replaceNames ?? []) {
      replaceEvery(bytes, Buffer.from(replacement.from), Buffer.from(replacement.to));
    }
    if (options.markEncrypted) setEncryptedFlags(bytes);
    await writeFile(path, bytes, { mode: 0o600 });
  }

  return {
    directory,
    path,
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}