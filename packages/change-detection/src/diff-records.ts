import { createHash } from "node:crypto";
import type {
  ChangeEvent,
  CoverageClassification,
  FieldDifference,
} from "@records-watch/shared-types";

export type ChangeType = ChangeEvent["changeType"];

export interface ComparableRecord {
  normalizedData: Record<string, unknown>;
  normalizedHash: string;
  coverage: CoverageClassification;
}

function canonicalValue(value: unknown, path: string): unknown {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`non-finite number at ${path}`);
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item, index) => canonicalValue(item, `${path}[${index}]`));
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalValue(item, `${path}.${key}`)]);
    return Object.fromEntries(entries);
  }

  throw new Error(`unsupported value at ${path}`);
}

export function canonicalize(value: unknown): string {
  return JSON.stringify(canonicalValue(value, "$"));
}

export function canonicalHash(value: unknown): string {
  return createHash("sha256").update(canonicalize(value), "utf8").digest("hex");
}

function equivalent(left: unknown, right: unknown): boolean {
  return canonicalize(left) === canonicalize(right);
}

export function diffRecords(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
): FieldDifference[] {
  const fields = new Set([...Object.keys(previous), ...Object.keys(current)]);
  return [...fields]
    .sort((left, right) => left.localeCompare(right))
    .flatMap((field): FieldDifference[] => {
      const previousValue = Object.hasOwn(previous, field)
        ? previous[field]
        : null;
      const currentValue = Object.hasOwn(current, field) ? current[field] : null;
      if (equivalent(previousValue, currentValue)) return [];
      return [{ field, previousValue, currentValue }];
    });
}

const coverageRank: Record<CoverageClassification, number> = {
  failed: 0,
  unknown: 1,
  partial: 2,
  complete_with_limitations: 3,
  complete: 4,
};

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function versionMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

export function classifyChange(
  previous: ComparableRecord | null,
  current: ComparableRecord,
  differences: FieldDifference[],
): ChangeType | null {
  if (!previous) return "new_record";

  if (coverageRank[current.coverage] < coverageRank[previous.coverage]) {
    return "coverage_reduced";
  }

  if (previous.normalizedHash === current.normalizedHash) return null;

  const previousVersions = versionMap(
    previous.normalizedData.documentVersions,
  );
  const currentVersions = versionMap(current.normalizedData.documentVersions);
  const replaced = Object.keys(previousVersions).some(
    (url) =>
      currentVersions[url] !== undefined &&
      currentVersions[url] !== previousVersions[url],
  );
  if (replaced) return "document_replaced";

  const previousUrls = new Set(
    stringArray(previous.normalizedData.documentUrls),
  );
  const currentUrls = stringArray(current.normalizedData.documentUrls);
  if (currentUrls.some((url) => !previousUrls.has(url))) {
    return "attachment_added";
  }

  if (
    differences.some(
      (difference) =>
        difference.field === "status" &&
        difference.previousValue !== difference.currentValue,
    )
  ) {
    return "status_changed";
  }

  return differences.length > 0 ? "field_changed" : null;
}
