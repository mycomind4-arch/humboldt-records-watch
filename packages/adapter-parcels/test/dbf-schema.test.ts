import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DBFFile, type FieldDescriptor } from "dbffile";
import { afterEach, describe, expect, it } from "vitest";
import {
  LIS_OPTIONAL_FIELDS,
  LIS_REQUIRED_FIELDS,
  readLisRows,
  schemaFingerprint,
  validateLisSchema,
} from "../src/index.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

function descriptor(name: string, overrides: Partial<FieldDescriptor> = {}): FieldDescriptor {
  return { name, type: "C", size: 40, decimalPlaces: 0, ...overrides };
}

function requiredDescriptors(): FieldDescriptor[] {
  return LIS_REQUIRED_FIELDS.map((name) => descriptor(name));
}

describe("Humboldt LIS schema validation", () => {
  it("accepts the required schema and records optional and unknown fields", () => {
    const fields = [
      ...requiredDescriptors(),
      descriptor(LIS_OPTIONAL_FIELDS[0]!),
      descriptor("OWNER1"),
    ];

    const result = validateLisSchema(fields);

    expect(result.status).toBe("valid");
    expect(result.missingRequired).toEqual([]);
    expect(result.optionalPresent).toEqual([LIS_OPTIONAL_FIELDS[0]]);
    expect(result.unknownFields).toEqual(["OWNER1"]);
  });

  it("fails closed when a required field is missing or duplicated", () => {
    const missing = validateLisSchema(
      requiredDescriptors().filter((field) => field.name !== "APN"),
    );
    expect(missing).toMatchObject({ status: "source_changed", missingRequired: ["APN"] });

    const duplicate = validateLisSchema([
      ...requiredDescriptors(),
      descriptor("APN"),
    ]);
    expect(duplicate.status).toBe("source_changed");
    expect(duplicate.duplicateFields).toEqual(["APN"]);
  });

  it("fingerprints sorted descriptors including duplicate tie-breakers", () => {
    const left = [
      descriptor("APN", { size: 12 }),
      descriptor("LOTSIZE", { type: "N", size: 12, decimalPlaces: 2 }),
    ];
    const right = [...left].reverse();

    expect(schemaFingerprint(left)).toBe(schemaFingerprint(right));
    expect(schemaFingerprint([
      descriptor("APN", { size: 12 }),
      descriptor("LOTSIZE", { type: "N", size: 12, decimalPlaces: 3 }),
    ])).not.toBe(schemaFingerprint(left));

    const duplicateDescriptors = [
      descriptor("APN", { type: "C", size: 9 }),
      descriptor("APN", { type: "N", size: 12, decimalPlaces: 0 }),
    ];
    expect(schemaFingerprint(duplicateDescriptors)).toBe(
      schemaFingerprint([...duplicateDescriptors].reverse()),
    );
  });
});

describe("bounded strict DBF reading", () => {
  it("returns stable one-based row indexes across bounded batches", async () => {
    const directory = await mkdtemp(join(tmpdir(), "records-watch-dbf-"));
    directories.push(directory);
    const path = join(directory, "sample.dbf");
    const dbf = await DBFFile.create(path, [
      descriptor("APN", { size: 12 }),
      descriptor("ZONING", { size: 30 }),
    ]);
    await dbf.appendRecords([
      { APN: "001234567", ZONING: "AE" },
      { APN: "001234568", ZONING: "TPZ" },
      { APN: "001234569", ZONING: "RL" },
    ]);

    const rows = [];
    for await (const row of readLisRows(path, 2)) rows.push(row);

    expect(rows.map((row) => row.rowIndex)).toEqual([1, 2, 3]);
    expect(rows.map((row) => row.record.APN)).toEqual([
      "001234567",
      "001234568",
      "001234569",
    ]);
  });
});