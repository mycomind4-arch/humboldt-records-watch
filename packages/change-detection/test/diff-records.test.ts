import { describe, expect, it } from "vitest";
import {
  canonicalHash,
  canonicalize,
  classifyChange,
  diffRecords,
  type ComparableRecord,
} from "../src/index.js";

function record(
  normalizedData: Record<string, unknown>,
  coverage: ComparableRecord["coverage"] = "complete",
): ComparableRecord {
  return {
    normalizedData,
    normalizedHash: canonicalHash(normalizedData),
    coverage,
  };
}

describe("deterministic record comparison", () => {
  it("canonicalizes object keys recursively while preserving array order", () => {
    const first = { z: 1, nested: { b: 2, a: 1 }, list: ["b", "a"] };
    const second = { list: ["b", "a"], nested: { a: 1, b: 2 }, z: 1 };

    expect(canonicalize(first)).toBe(canonicalize(second));
    expect(canonicalHash(first)).toBe(canonicalHash(second));
    expect(canonicalHash({ ...second, list: ["a", "b"] })).not.toBe(
      canonicalHash(first),
    );
  });

  it("rejects non-finite numeric values", () => {
    expect(() => canonicalize({ score: Number.NaN })).toThrow(
      "non-finite",
    );
    expect(() => canonicalize({ score: Number.POSITIVE_INFINITY })).toThrow(
      "non-finite",
    );
  });

  it("classifies a first observation as a new record", () => {
    const current = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: [],
    });

    expect(classifyChange(null, current, [])).toBe("new_record");
  });

  it("classifies a title modification as a field change", () => {
    const previous = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: [],
    });
    const current = record({
      title: "July hearing — amended title",
      status: "scheduled",
      documentUrls: [],
    });
    const differences = diffRecords(
      previous.normalizedData,
      current.normalizedData,
    );

    expect(differences).toEqual([
      {
        field: "title",
        previousValue: "July hearing",
        currentValue: "July hearing — amended title",
      },
    ]);
    expect(classifyChange(previous, current, differences)).toBe(
      "field_changed",
    );
  });

  it("classifies an added packet URL as an attachment addition", () => {
    const previous = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: ["https://humboldtgov.org/agenda.pdf"],
    });
    const current = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: [
        "https://humboldtgov.org/agenda.pdf",
        "https://humboldtgov.org/packet.pdf",
      ],
    });
    const differences = diffRecords(
      previous.normalizedData,
      current.normalizedData,
    );

    expect(classifyChange(previous, current, differences)).toBe(
      "attachment_added",
    );
  });

  it("classifies changed bytes at the same document URL as a replacement", () => {
    const url = "https://humboldtgov.org/agenda.pdf";
    const previous = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: [url],
      documentVersions: { [url]: "a".repeat(64) },
    });
    const current = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: [url],
      documentVersions: { [url]: "b".repeat(64) },
    });
    const differences = diffRecords(
      previous.normalizedData,
      current.normalizedData,
    );

    expect(classifyChange(previous, current, differences)).toBe(
      "document_replaced",
    );
  });

  it("emits no change for an identical normalized hash", () => {
    const previous = record({
      title: "July hearing",
      status: "scheduled",
      documentUrls: [],
    });
    const current = { ...previous };

    expect(diffRecords(previous.normalizedData, current.normalizedData)).toEqual(
      [],
    );
    expect(classifyChange(previous, current, [])).toBeNull();
  });

  it("classifies reduced source coverage before field-level changes", () => {
    const previous = record(
      { title: "July hearing", status: "scheduled", documentUrls: [] },
      "complete",
    );
    const current = record(
      { title: "July hearing", status: "scheduled", documentUrls: [] },
      "partial",
    );

    expect(classifyChange(previous, current, [])).toBe("coverage_reduced");
  });
});
