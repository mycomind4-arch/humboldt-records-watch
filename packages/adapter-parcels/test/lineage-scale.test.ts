import { expect, it } from "vitest";
import {
  detectLineageConflicts,
  type LineageAssertion,
} from "../src/index.js";

it(
  "handles a 15,000-edge acyclic lineage chain without recursive stack growth",
  () => {
    const assertions: LineageAssertion[] = Array.from(
      { length: 15_000 },
      (_, index) => ({
        rowIndex: index + 1,
        oldApn: String(index).padStart(9, "0"),
        currentApn: String(index + 1).padStart(9, "0"),
        rawOldApn: String(index).padStart(9, "0"),
        confidenceMethod: "source_declared",
      }),
    );

    expect(detectLineageConflicts(assertions)).toEqual([]);
  },
  10_000,
);
