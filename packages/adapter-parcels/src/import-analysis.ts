import { diffRecords } from "@records-watch/change-detection";
import type {
  FieldDifference,
  ParcelImport,
  ParcelRecord,
} from "@records-watch/shared-types";

export interface NormalizedImportRow {
  status: "normalized";
  rowIndex: number;
  record: ParcelRecord;
}

export interface InvalidApnImportRow {
  status: "invalid_apn";
  rowIndex: number;
  rawApn: unknown;
  error: string;
}

export interface MalformedImportRow {
  status: "malformed";
  rowIndex: number;
  rawApn: unknown;
  error: string;
}

export type RejectedImportRow = InvalidApnImportRow | MalformedImportRow;
export type ImportRowInput = NormalizedImportRow | RejectedImportRow;

export interface DuplicateRowEvidence {
  canonicalApn: string;
  acceptedRowIndex: number;
  duplicateRowIndexes: number[];
  normalizedHash: string;
}

export interface DuplicateApnConflict {
  kind: "duplicate_apn_conflict";
  canonicalApn: string;
  rowIndexes: number[];
  hashes: string[];
  differences: FieldDifference[];
}

export interface ImportRowCounts {
  total: number;
  normalized: number;
  skipped: number;
  duplicateApn: number;
  invalidApn: number;
  malformed: number;
}

export interface ImportRowAnalysis {
  accepted: NormalizedImportRow[];
  rejectedRows: RejectedImportRow[];
  duplicateEvidence: DuplicateRowEvidence[];
  conflicts: DuplicateApnConflict[];
  counts: ImportRowCounts;
}

function assertRowIndex(rowIndex: number): void {
  if (!Number.isSafeInteger(rowIndex) || rowIndex < 1) {
    throw new Error("rowIndex must be a positive safe integer");
  }
}

function recordObject(record: ParcelRecord): Record<string, unknown> {
  return { ...record };
}

function deterministicDifferences(rowsByHash: Map<string, NormalizedImportRow[]>): FieldDifference[] {
  const representatives = [...rowsByHash.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, rows]) => [...rows].sort((left, right) => left.rowIndex - right.rowIndex)[0]!)
    .filter((row): row is NormalizedImportRow => row !== undefined);
  const baseline = representatives[0];
  if (!baseline) return [];

  const byField = new Map<string, FieldDifference>();
  for (const candidate of representatives.slice(1)) {
    for (const difference of diffRecords(
      recordObject(baseline.record),
      recordObject(candidate.record),
    )) {
      const key = JSON.stringify([
        difference.field,
        difference.previousValue,
        difference.currentValue,
      ]);
      byField.set(key, difference);
    }
  }
  return [...byField.values()].sort(
    (left, right) =>
      left.field.localeCompare(right.field) ||
      JSON.stringify(left.previousValue).localeCompare(JSON.stringify(right.previousValue)) ||
      JSON.stringify(left.currentValue).localeCompare(JSON.stringify(right.currentValue)),
  );
}

export function analyzeImportRows(rows: readonly ImportRowInput[]): ImportRowAnalysis {
  const ordered = [...rows].sort((left, right) => left.rowIndex - right.rowIndex);
  const seenRowIndexes = new Set<number>();
  for (const row of ordered) {
    assertRowIndex(row.rowIndex);
    if (seenRowIndexes.has(row.rowIndex)) {
      throw new Error(`duplicate rowIndex: ${row.rowIndex}`);
    }
    seenRowIndexes.add(row.rowIndex);
  }

  const rejectedRows = ordered.filter(
    (row): row is RejectedImportRow => row.status !== "normalized",
  );
  const normalizedRows = ordered.filter(
    (row): row is NormalizedImportRow => row.status === "normalized",
  );
  const byApn = new Map<string, NormalizedImportRow[]>();
  for (const row of normalizedRows) {
    const existing = byApn.get(row.record.apn) ?? [];
    existing.push(row);
    byApn.set(row.record.apn, existing);
  }

  const accepted: NormalizedImportRow[] = [];
  const duplicateEvidence: DuplicateRowEvidence[] = [];
  const conflicts: DuplicateApnConflict[] = [];
  let duplicateApn = 0;
  let conflictingRows = 0;

  for (const [canonicalApn, apnRows] of [...byApn.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const orderedApnRows = [...apnRows].sort((left, right) => left.rowIndex - right.rowIndex);
    const byHash = new Map<string, NormalizedImportRow[]>();
    for (const row of orderedApnRows) {
      const existing = byHash.get(row.record.normalizedHash) ?? [];
      existing.push(row);
      byHash.set(row.record.normalizedHash, existing);
    }

    if (byHash.size === 1) {
      const acceptedRow = orderedApnRows[0];
      if (!acceptedRow) continue;
      accepted.push(acceptedRow);
      const duplicates = orderedApnRows.slice(1).map((row) => row.rowIndex);
      if (duplicates.length > 0) {
        duplicateApn += duplicates.length;
        duplicateEvidence.push({
          canonicalApn,
          acceptedRowIndex: acceptedRow.rowIndex,
          duplicateRowIndexes: duplicates,
          normalizedHash: acceptedRow.record.normalizedHash,
        });
      }
      continue;
    }

    conflictingRows += orderedApnRows.length;
    conflicts.push({
      kind: "duplicate_apn_conflict",
      canonicalApn,
      rowIndexes: orderedApnRows.map((row) => row.rowIndex),
      hashes: [...byHash.keys()].sort(),
      differences: deterministicDifferences(byHash),
    });
  }

  const invalidApn = rejectedRows.filter((row) => row.status === "invalid_apn").length;
  const malformed = rejectedRows.filter((row) => row.status === "malformed").length;
  const skipped = rejectedRows.length + conflictingRows;

  return {
    accepted,
    rejectedRows,
    duplicateEvidence,
    conflicts,
    counts: {
      total: ordered.length,
      normalized: accepted.length,
      skipped,
      duplicateApn,
      invalidApn,
      malformed,
    },
  };
}

export interface ImportEvidence {
  archiveSafe: boolean;
  schemaValid: boolean;
  exhaustiveTraversal: boolean;
  conflictingApns: number;
  materialFieldFailures: number;
  duplicateRows: number;
  nonMaterialOptionalFieldsMissing: readonly string[];
}

export interface ImportClassification {
  status: ParcelImport["status"];
  coverage: ParcelImport["coverage"];
}

export function classifyImportCoverage(evidence: ImportEvidence): ImportClassification {
  if (!evidence.archiveSafe) {
    return { status: "safety_failed", coverage: "failed" };
  }
  if (!evidence.schemaValid) {
    return { status: "source_changed", coverage: "failed" };
  }
  if (!evidence.exhaustiveTraversal) {
    return { status: "parser_failed", coverage: "failed" };
  }
  if (evidence.conflictingApns > 0 || evidence.materialFieldFailures > 0) {
    return { status: "completed_with_gaps", coverage: "partial" };
  }
  if (
    evidence.duplicateRows > 0 ||
    evidence.nonMaterialOptionalFieldsMissing.length > 0
  ) {
    return {
      status: "completed_with_gaps",
      coverage: "complete_with_limitations",
    };
  }
  return { status: "completed", coverage: "complete" };
}
