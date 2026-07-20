import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractSelectedEntry,
  inspectZip,
  type ArchiveLimits,
} from "../src/index.js";
import { createZipFixture, type ZipFixture } from "./fixture-builder.js";

const limits: ArchiveLimits = {
  maxArchiveBytes: 1_048_576,
  maxExtractedBytes: 1_048_576,
  maxEntries: 8,
  maxEntryBytes: 524_288,
};

const fixtures: ZipFixture[] = [];

async function fixture(
  entries: Parameters<typeof createZipFixture>[0],
  options?: Parameters<typeof createZipFixture>[1],
): Promise<ZipFixture> {
  const value = await createZipFixture(entries, options);
  fixtures.push(value);
  return value;
}

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((value) => value.cleanup()));
});

describe("bounded ZIP inspection", () => {
  it("selects one DBF and reports central-directory sizes", async () => {
    const zip = await fixture([
      { name: "readme.txt", body: "metadata" },
      { name: "data/LIS.DBF", body: "parcel rows" },
    ]);

    const inspection = await inspectZip(zip.path, limits);

    expect(inspection.selectedDbf).toBe("data/LIS.DBF");
    expect(inspection.entries.map((entry) => entry.name)).toEqual([
      "readme.txt",
      "data/LIS.DBF",
    ]);
    expect(inspection.totalUncompressedBytes).toBe(
      Buffer.byteLength("metadata") + Buffer.byteLength("parcel rows"),
    );
  });

  it("rejects paths that traverse outside the archive root", async () => {
    const zip = await fixture(
      [{ name: "xx/evil.dbf", body: "bad" }],
      { replaceNames: [{ from: "xx/evil.dbf", to: "../evil.dbf" }] },
    );

    await expect(inspectZip(zip.path, limits)).rejects.toThrow("unsafe path");
  });

  it("rejects absolute paths and NUL bytes", async () => {
    const absolute = await fixture(
      [{ name: "xx/evil.dbf", body: "bad" }],
      { replaceNames: [{ from: "xx/evil.dbf", to: "/x/evil.dbf" }] },
    );
    await expect(inspectZip(absolute.path, limits)).rejects.toThrow("unsafe path");

    const nul = await fixture(
      [{ name: "safe-name.dbf", body: "bad" }],
      { replaceNames: [{ from: "safe-name.dbf", to: "safe\u0000name.dbf" }] },
    );
    await expect(inspectZip(nul.path, limits)).rejects.toThrow("NUL");
  });

  it("rejects too many entries", async () => {
    const zip = await fixture([
      { name: "one.txt", body: "1" },
      { name: "two.txt", body: "2" },
      { name: "data.dbf", body: "3" },
    ]);

    await expect(inspectZip(zip.path, { ...limits, maxEntries: 2 })).rejects.toThrow(
      "entry limit",
    );
  });

  it("rejects expanded and per-entry byte limits", async () => {
    const zip = await fixture([{ name: "data.dbf", body: Buffer.alloc(64, 1) }]);

    await expect(
      inspectZip(zip.path, { ...limits, maxExtractedBytes: 32 }),
    ).rejects.toThrow("extracted byte limit");
    await expect(
      inspectZip(zip.path, { ...limits, maxEntryBytes: 32 }),
    ).rejects.toThrow("entry byte limit");
  });

  it("rejects an archive larger than the configured compressed limit", async () => {
    const zip = await fixture([{ name: "data.dbf", body: "rows" }]);
    await expect(inspectZip(zip.path, { ...limits, maxArchiveBytes: 1 })).rejects.toThrow(
      "archive byte limit",
    );
  });

  it("rejects zero or multiple DBF candidates", async () => {
    const none = await fixture([{ name: "readme.txt", body: "metadata" }]);
    await expect(inspectZip(none.path, limits)).rejects.toThrow("missing DBF");

    const multiple = await fixture([
      { name: "one.dbf", body: "1" },
      { name: "two.DBF", body: "2" },
    ]);
    await expect(inspectZip(multiple.path, limits)).rejects.toThrow("ambiguous DBF");
  });

  it("rejects encrypted and symlink-like entries", async () => {
    const encrypted = await fixture(
      [{ name: "data.dbf", body: "rows" }],
      { markEncrypted: true },
    );
    await expect(inspectZip(encrypted.path, limits)).rejects.toThrow("encrypted entry");

    const symlink = await fixture([
      { name: "data.dbf", body: "target", mode: 0o120777 },
    ]);
    await expect(inspectZip(symlink.path, limits)).rejects.toThrow("symlink");
  });
});

describe("selected-entry extraction", () => {
  it("streams only the inspected DBF into a private destination", async () => {
    const zip = await fixture([
      { name: "ignore.txt", body: "not extracted" },
      { name: "nested/LIS.DBF", body: "parcel rows" },
    ]);
    const inspection = await inspectZip(zip.path, limits);
    const destination = join(zip.directory, "output");

    const extracted = await extractSelectedEntry(
      zip.path,
      inspection.selectedDbf,
      destination,
      limits,
    );

    expect(extracted.path).toBe(join(destination, "LIS.DBF"));
    expect(extracted.bytes).toBe(Buffer.byteLength("parcel rows"));
    expect(await readFile(extracted.path, "utf8")).toBe("parcel rows");
    expect((await stat(destination)).mode & 0o777).toBe(0o700);
    await expect(readFile(join(destination, "ignore.txt"))).rejects.toThrow();
  });

  it("uses exclusive output creation and removes partial output on failure", async () => {
    const zip = await fixture([{ name: "data.dbf", body: Buffer.alloc(64, 1) }]);
    const destination = join(zip.directory, "output");
    await mkdir(destination, { mode: 0o700 });

    await expect(
      extractSelectedEntry(zip.path, "data.dbf", destination, {
        ...limits,
        maxEntryBytes: 32,
      }),
    ).rejects.toThrow("entry byte limit");
    await expect(readFile(join(destination, "data.dbf"))).rejects.toThrow();

    await extractSelectedEntry(zip.path, "data.dbf", destination, limits);
    await expect(
      extractSelectedEntry(zip.path, "data.dbf", destination, limits),
    ).rejects.toThrow();
  });
});