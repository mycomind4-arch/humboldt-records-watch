import { createHash } from "node:crypto";
import { DBFFile, type FieldDescriptor } from "dbffile";

export const LIS_REQUIRED_FIELDS = [
  "APN",
  "OLDAPN",
  "TRANDATE",
  "SITHSNBR",
  "SITHSNBRSF",
  "SITSTDIR",
  "SITSTNAME",
  "SITSTTYPE",
  "SITCITY",
  "SITZIP",
  "GEN_PLAN",
  "ZONING",
  "AC_SQFT",
  "LOTSIZE",
] as const;

export const LIS_OPTIONAL_FIELDS = [
  "SBDVNCODE",
  "PORTION",
  "TRACT",
  "ZONEDATE",
  "FRONTAGE",
  "ALLEY",
  "DEVPLAN",
  "CZ",
  "CJ",
  "FZ",
  "FR",
  "SUSPENSE",
  "BLDGS",
  "DWELL_UNIT",
  "WATER",
  "SEWER",
  "SP_AREA",
  "YEAR_BUILT",
  "AGPRES",
  "AQ",
  "GEORPT",
  "SS",
  "AOB",
  "AIRPORT",
  "BIO_RES",
  "SRA",
  "SRAEXMPTD",
  "ACCESS",
  "PUBLICRD",
  "MULTI_SIT",
  "SUPD_DIST",
  "LEGAL",
  "APN_12",
  "COMMPLAN",
  "MS4",
  "CC_333",
  "FAR77",
  "APRT_NAME",
] as const;

const requiredSet = new Set<string>(LIS_REQUIRED_FIELDS);
const optionalSet = new Set<string>(LIS_OPTIONAL_FIELDS);

export interface LisSchemaValidation {
  status: "valid" | "source_changed";
  missingRequired: string[];
  duplicateFields: string[];
  optionalPresent: string[];
  unknownFields: string[];
}

function canonicalFieldName(name: string): string {
  return name.trim().toUpperCase();
}

export function validateLisSchema(fields: readonly FieldDescriptor[]): LisSchemaValidation {
  const counts = new Map<string, number>();
  for (const field of fields) {
    const name = canonicalFieldName(field.name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  const missingRequired = [...requiredSet]
    .filter((name) => !counts.has(name))
    .sort();
  const duplicateFields = [...counts]
    .filter(([, count]) => count > 1)
    .map(([name]) => name)
    .sort();
  const optionalPresent = [...counts.keys()]
    .filter((name) => optionalSet.has(name))
    .sort();
  const unknownFields = [...counts.keys()]
    .filter((name) => !requiredSet.has(name) && !optionalSet.has(name))
    .sort();

  return {
    status:
      missingRequired.length === 0 && duplicateFields.length === 0
        ? "valid"
        : "source_changed",
    missingRequired,
    duplicateFields,
    optionalPresent,
    unknownFields,
  };
}

export function schemaFingerprint(fields: readonly FieldDescriptor[]): string {
  const descriptors = fields
    .map((field) => ({
      name: canonicalFieldName(field.name),
      type: field.type,
      size: field.size,
      decimalPlaces: field.decimalPlaces ?? 0,
    }))
    .sort(
      (left, right) =>
        left.name.localeCompare(right.name) ||
        left.type.localeCompare(right.type) ||
        left.size - right.size ||
        left.decimalPlaces - right.decimalPlaces,
    );
  return createHash("sha256")
    .update(JSON.stringify(descriptors), "utf8")
    .digest("hex");
}

export interface IndexedLisRow {
  rowIndex: number;
  record: Record<string, unknown>;
}

export async function* readLisRows(
  path: string,
  batchSize = 1000,
): AsyncGenerator<IndexedLisRow> {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 10_000) {
    throw new Error("DBF batch size must be an integer between 1 and 10000");
  }
  const dbf = await DBFFile.open(path, { readMode: "strict" });
  let rowIndex = 1;
  let remaining = dbf.recordCount;
  while (remaining > 0) {
    const requested = Math.min(batchSize, remaining);
    const records = await dbf.readRecords(requested);
    if (records.length === 0) {
      throw new Error("DBF traversal ended before the declared record count");
    }
    for (const record of records) {
      yield { rowIndex, record };
      rowIndex += 1;
    }
    remaining -= records.length;
  }
  if (rowIndex - 1 !== dbf.recordCount) {
    throw new Error("DBF traversal count does not match the declared record count");
  }
}
