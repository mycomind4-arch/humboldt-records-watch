import { describe, expect, it } from "vitest";
import {
  buildLineageAssertions,
  detectLineageConflicts,
  type LineageAssertion,
} from "../src/index.js";

function assertion(
  rowIndex: number,
  oldApn: string,
  currentApn: string,
): LineageAssertion {
  return {
    rowIndex,
    oldApn,
    currentApn,
    rawOldApn: oldApn,
    confidenceMethod: "source_declared",
  };
}

describe("source-declared APN lineage", () => {
  it("builds distinct valid assertions and ignores blank OLDAPN values", () => {
    const result = buildLineageAssertions([
      { rowIndex: 1, currentApn: "001234567", rawOldApn: "001-234-566" },
      { rowIndex: 2, currentApn: "001234568", rawOldApn: "   " },
      { rowIndex: 3, currentApn: "001234569", rawOldApn: null },
    ]);

    expect(result.assertions).toEqual([
      {
        rowIndex: 1,
        oldApn: "001234566",
        currentApn: "001234567",
        rawOldApn: "001-234-566",
        confidenceMethod: "source_declared",
      },
    ]);
    expect(result.conflicts).toEqual([]);
  });

  it("surfaces malformed lineage and self-links without creating assertions", () => {
    const result = buildLineageAssertions([
      { rowIndex: 8, currentApn: "001234567", rawOldApn: "bad-old-apn" },
      { rowIndex: 9, currentApn: "001234568", rawOldApn: "001-234-568" },
    ]);

    expect(result.assertions).toEqual([]);
    expect(result.conflicts).toEqual([
      {
        kind: "malformed_lineage",
        apns: ["001234567"],
        rowIndexes: [8],
        evidence: {
          currentApn: "001234567",
          rawOldApn: "bad-old-apn",
          reason: expect.stringContaining("approved separators"),
        },
      },
      {
        kind: "self_link",
        apns: ["001234568"],
        rowIndexes: [9],
        evidence: {
          currentApn: "001234568",
          oldApn: "001234568",
          rawOldApn: "001-234-568",
        },
      },
    ]);
  });
});

describe("lineage graph conflicts", () => {
  it("detects one old APN pointing to multiple current APNs", () => {
    expect(detectLineageConflicts([
      assertion(2, "001234500", "001234501"),
      assertion(7, "001234500", "001234502"),
    ])).toContainEqual({
      kind: "old_to_multiple_current",
      apns: ["001234500", "001234501", "001234502"],
      rowIndexes: [2, 7],
      evidence: {
        oldApn: "001234500",
        currentApns: ["001234501", "001234502"],
      },
    });
  });

  it("detects one current APN with multiple old APNs", () => {
    expect(detectLineageConflicts([
      assertion(4, "001234500", "001234599"),
      assertion(3, "001234501", "001234599"),
    ])).toContainEqual({
      kind: "current_from_multiple_old",
      apns: ["001234500", "001234501", "001234599"],
      rowIndexes: [3, 4],
      evidence: {
        currentApn: "001234599",
        oldApns: ["001234500", "001234501"],
      },
    });
  });

  it("detects deterministic cycles without labeling a split, merge, or fraud", () => {
    const conflicts = detectLineageConflicts([
      assertion(12, "009876543", "001234567"),
      assertion(10, "001234567", "009876543"),
    ]);

    expect(conflicts).toContainEqual({
      kind: "cycle",
      apns: ["001234567", "009876543"],
      rowIndexes: [10, 12],
      evidence: { cycleApns: ["001234567", "009876543"] },
    });
    expect(JSON.stringify(conflicts)).not.toMatch(/split|merge|fraud|illegal/i);
  });

  it("deduplicates repeated assertions and remains order-independent", () => {
    const values = [
      assertion(3, "001234500", "001234501"),
      assertion(8, "001234500", "001234501"),
    ];
    expect(detectLineageConflicts(values)).toEqual([]);
    expect(detectLineageConflicts([...values].reverse())).toEqual([]);
  });
});
