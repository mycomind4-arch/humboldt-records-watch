import { describe, expect, it } from "vitest";
import {
  analyzeImportRows,
  classifyImportCoverage,
  normalizeLisRow,
  type ImportRowInput,
} from "../src/index.js";

const limitations = ["Planning-grade data; independently verify material use."];

function normalizedRow(
  rowIndex: number,
  apn: string,
  zoning = "AE",
): ImportRowInput {
  return {
    status: "normalized",
    rowIndex,
    record: normalizeLisRow(
      {
        APN: apn,
        OLDAPN: "",
        TRANDATE: "",
        SITHSNBR: "",
        SITHSNBRSF: "",
        SITSTDIR: "",
        SITSTNAME: "Redwood",
        SITSTTYPE: "",
        SITCITY: "",
        SITZIP: "",
        GEN_PLAN: "RL",
        ZONING: zoning,
        AC_SQFT: "",
        LOTSIZE: "",
      },
      { sourceLimitations: limitations },
    ),
  };
}

describe("parcel import row analysis", () => {
  it("accepts one exact duplicate deterministically and accounts for the rest", () => {
    const first = normalizedRow(8, "001234567");
    const second = normalizedRow(3, "001-234-567");

    const result = analyzeImportRows([first, second]);
    const reversed = analyzeImportRows([second, first]);

    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0]?.rowIndex).toBe(3);
    expect(reversed.accepted).toEqual(result.accepted);
    expect(result.conflicts).toEqual([]);
    expect(result.counts).toEqual({
      total: 2,
      normalized: 1,
      skipped: 0,
      duplicateApn: 1,
      invalidApn: 0,
      malformed: 0,
    });
    expect(result.duplicateEvidence).toEqual([
      {
        canonicalApn: "001234567",
        acceptedRowIndex: 3,
        duplicateRowIndexes: [8],
        normalizedHash: second.record.normalizedHash,
      },
    ]);
  });

  it("accepts no row when one APN has conflicting normalized hashes", () => {
    const result = analyzeImportRows([
      normalizedRow(11, "001234567", "AE"),
      normalizedRow(4, "001234567", "TPZ"),
    ]);

    expect(result.accepted).toEqual([]);
    expect(result.counts).toEqual({
      total: 2,
      normalized: 0,
      skipped: 2,
      duplicateApn: 0,
      invalidApn: 0,
      malformed: 0,
    });
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({
      kind: "duplicate_apn_conflict",
      canonicalApn: "001234567",
      rowIndexes: [4, 11],
    });
    expect(result.conflicts[0]?.hashes).toHaveLength(2);
    expect(result.conflicts[0]?.differences).toContainEqual(
      expect.objectContaining({ field: "planning" }),
    );
  });

  it("counts invalid APNs and malformed rows without losing traceability", () => {
    const result = analyzeImportRows([
      normalizedRow(1, "001234567"),
      {
        status: "invalid_apn",
        rowIndex: 2,
        rawApn: "bad-apn",
        error: "APN must normalize to 9 or 12 digits",
      },
      {
        status: "malformed",
        rowIndex: 3,
        rawApn: "001234568",
        error: "YEAR_BUILT must be an integer",
      },
    ]);

    expect(result.accepted).toHaveLength(1);
    expect(result.rejectedRows).toEqual([
      {
        status: "invalid_apn",
        rowIndex: 2,
        rawApn: "bad-apn",
        error: "APN must normalize to 9 or 12 digits",
      },
      {
        status: "malformed",
        rowIndex: 3,
        rawApn: "001234568",
        error: "YEAR_BUILT must be an integer",
      },
    ]);
    expect(result.counts).toEqual({
      total: 3,
      normalized: 1,
      skipped: 2,
      duplicateApn: 0,
      invalidApn: 1,
      malformed: 1,
    });
  });
});

describe("import completeness classification", () => {
  const complete = {
    archiveSafe: true,
    schemaValid: true,
    exhaustiveTraversal: true,
    conflictingApns: 0,
    materialFieldFailures: 0,
    duplicateRows: 0,
    nonMaterialOptionalFieldsMissing: [] as string[],
  };

  it("fails closed for unsafe archives, schema drift, and incomplete traversal", () => {
    expect(classifyImportCoverage({ ...complete, archiveSafe: false })).toEqual({
      status: "safety_failed",
      coverage: "failed",
    });
    expect(classifyImportCoverage({ ...complete, schemaValid: false })).toEqual({
      status: "source_changed",
      coverage: "failed",
    });
    expect(classifyImportCoverage({ ...complete, exhaustiveTraversal: false })).toEqual({
      status: "parser_failed",
      coverage: "failed",
    });
  });

  it("classifies conflicts and material failures as partial", () => {
    expect(classifyImportCoverage({ ...complete, conflictingApns: 1 })).toEqual({
      status: "completed_with_gaps",
      coverage: "partial",
    });
    expect(classifyImportCoverage({ ...complete, materialFieldFailures: 1 })).toEqual({
      status: "completed_with_gaps",
      coverage: "partial",
    });
  });

  it("classifies exact duplicates and optional gaps as complete with limitations", () => {
    expect(classifyImportCoverage({ ...complete, duplicateRows: 2 })).toEqual({
      status: "completed_with_gaps",
      coverage: "complete_with_limitations",
    });
    expect(classifyImportCoverage({
      ...complete,
      nonMaterialOptionalFieldsMissing: ["AIRPORT"],
    })).toEqual({
      status: "completed_with_gaps",
      coverage: "complete_with_limitations",
    });
  });

  it("returns complete only for exhaustive conflict-free imports", () => {
    expect(classifyImportCoverage(complete)).toEqual({
      status: "completed",
      coverage: "complete",
    });
  });
});
