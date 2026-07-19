import { canonicalHash } from "@records-watch/change-detection";
import {
  ParcelRecordSchema,
  type ParcelRecord,
} from "@records-watch/shared-types";
import { canonicalizeApn } from "./apn.js";
import { normalizeSitusAddress, normalizedText } from "./address.js";

export interface NormalizeLisRowOptions {
  sourceLimitations?: readonly string[];
}

type RawLisRow = Record<string, unknown>;

function valueAt(row: RawLisRow, field: string): unknown {
  return row[field];
}

function textField(row: RawLisRow, field: string): string | null {
  try {
    return normalizedText(valueAt(row, field));
  } catch (error) {
    throw new Error(`${field}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseStrictNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${field} must be finite`);
    return value;
  }
  if (typeof value === "string") {
    const source = value.trim();
    if (!source) return null;
    if (!/^-?(?:\d+|\d*\.\d+)$/.test(source)) {
      throw new Error(`${field} must be a strict numeric value`);
    }
    const parsed = Number(source);
    if (!Number.isFinite(parsed)) throw new Error(`${field} must be finite`);
    return parsed;
  }
  throw new Error(`${field} must be numeric`);
}

function nonnegativeNumber(row: RawLisRow, field: string): number | null {
  const value = parseStrictNumber(valueAt(row, field), field);
  if (value !== null && value < 0) throw new Error(`${field} must not be negative`);
  return value;
}

function nonnegativeInteger(row: RawLisRow, field: string): number | null {
  const value = nonnegativeNumber(row, field);
  if (value !== null && !Number.isInteger(value)) {
    throw new Error(`${field} must be an integer`);
  }
  return value;
}

function yearField(row: RawLisRow, field: string): number | null {
  const value = nonnegativeInteger(row, field);
  if (value !== null && (value < 1700 || value > 2200)) {
    throw new Error(`${field} must be between 1700 and 2200`);
  }
  return value;
}

function validCalendarDate(source: string, field: string): string {
  const compact = /^\d{8}$/.test(source)
    ? `${source.slice(0, 4)}-${source.slice(4, 6)}-${source.slice(6, 8)}`
    : source;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(compact)) {
    throw new Error(`${field} must be a calendar date`);
  }
  const parsed = new Date(`${compact}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== compact) {
    throw new Error(`${field} must be a valid calendar date`);
  }
  return compact;
}

function dateField(row: RawLisRow, field: string): string | null {
  const value = valueAt(row, field);
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error(`${field} must be a valid date`);
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const source = value.trim();
    if (!source) return null;
    return validCalendarDate(source, field);
  }
  throw new Error(`${field} must be a date value`);
}

const trueCodes = new Set(["Y", "YES", "T", "TRUE", "1"]);
const falseCodes = new Set(["N", "NO", "F", "FALSE", "0"]);

function logicalField(row: RawLisRow, field: string): boolean | null {
  const value = valueAt(row, field);
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
    throw new Error(`${field} has an unrecognized logical code`);
  }
  if (typeof value === "string") {
    const code = value.trim().toUpperCase();
    if (!code) return null;
    if (trueCodes.has(code)) return true;
    if (falseCodes.has(code)) return false;
  }
  throw new Error(`${field} has an unrecognized logical code`);
}

function codeList(row: RawLisRow, field: string): string[] {
  const value = textField(row, field);
  if (!value) return [];
  return [...new Set(
    value
      .split(";")
      .map((part) => part.trim().replace(/\s+/g, " "))
      .filter(Boolean),
  )].sort((left, right) => left.localeCompare(right));
}

function normalizeLimitations(values: readonly string[] | undefined): string[] {
  return [...new Set(
    (values ?? [])
      .map((value) => value.trim().replace(/\s+/g, " "))
      .filter(Boolean),
  )].sort((left, right) => left.localeCompare(right));
}

function optionalApn(row: RawLisRow, field: string): string | null {
  const value = valueAt(row, field);
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && !value.trim()) return null;
  try {
    return canonicalizeApn(value).canonical;
  } catch (error) {
    throw new Error(`${field}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function apn12(row: RawLisRow): string | null {
  const value = optionalApn(row, "APN_12");
  if (value !== null && value.length !== 12) {
    throw new Error("APN_12 must normalize to exactly 12 digits");
  }
  return value;
}

function lotUnit(row: RawLisRow, lotSizeValue: number | null): "acres" | "square_feet" | null {
  const source = textField(row, "AC_SQFT");
  if (!source) {
    if (lotSizeValue !== null) throw new Error("lot size unit is required when LOTSIZE is present");
    return null;
  }
  const code = source.toUpperCase().replace(/\s+/g, " ");
  if (["A", "AC", "ACRE", "ACRES"].includes(code)) return "acres";
  if (["S", "SF", "SQFT", "SQUARE FEET", "SQUARE_FEET"].includes(code)) {
    return "square_feet";
  }
  throw new Error(`unrecognized lot size unit: ${source}`);
}

function semanticHashInput(
  record: Omit<ParcelRecord, "normalizedHash">,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(
      ([key]) => key !== "sourceApn" && key !== "sourceLimitations",
    ),
  );
}

export function normalizeLisRow(
  row: RawLisRow,
  options: NormalizeLisRowOptions = {},
): ParcelRecord {
  const primaryApn = canonicalizeApn(valueAt(row, "APN"));
  const lotSizeValue = nonnegativeNumber(row, "LOTSIZE");

  const base: Omit<ParcelRecord, "normalizedHash"> = {
    apn: primaryApn.canonical,
    apn12: apn12(row),
    sourceApn: primaryApn.source,
    oldApn: optionalApn(row, "OLDAPN"),
    transactionDate: dateField(row, "TRANDATE"),
    situsAddress: normalizeSitusAddress(row),
    planning: {
      generalPlan: codeList(row, "GEN_PLAN"),
      zoning: codeList(row, "ZONING"),
      zoningDate: dateField(row, "ZONEDATE"),
      communityPlan: textField(row, "COMMPLAN"),
      subdivisionCode: textField(row, "SBDVNCODE"),
      tract: textField(row, "TRACT"),
      portionCode: textField(row, "PORTION"),
      developmentPlanOnFile: logicalField(row, "DEVPLAN"),
      buildingHold: logicalField(row, "SUSPENSE"),
    },
    parcelCharacteristics: {
      lotSizeValue,
      lotSizeUnit: lotUnit(row, lotSizeValue),
      frontageCode: textField(row, "FRONTAGE"),
      alley: logicalField(row, "ALLEY"),
      publicRoadFrontage: logicalField(row, "PUBLICRD"),
      accessRoadCategory: textField(row, "ACCESS"),
      legalDescription: textField(row, "LEGAL"),
    },
    improvements: {
      buildingCount: nonnegativeInteger(row, "BLDGS"),
      dwellingUnitCount: nonnegativeInteger(row, "DWELL_UNIT"),
      specialAreaSquareFeet: nonnegativeNumber(row, "SP_AREA"),
      yearBuilt: yearField(row, "YEAR_BUILT"),
      publicWaterAvailable: logicalField(row, "WATER"),
      publicSewerAvailable: logicalField(row, "SEWER"),
    },
    constraints: {
      coastalZone: logicalField(row, "CZ"),
      coastalJurisdictionCode: textField(row, "CJ"),
      floodZone: logicalField(row, "FZ"),
      floodRating: textField(row, "FR"),
      agriculturalPreserve: logicalField(row, "AGPRES"),
      alquistPriolo: logicalField(row, "AQ"),
      geologicReportCode: textField(row, "GEORPT"),
      slopeStabilityCode: textField(row, "SS"),
      alternateOwnerBuilderArea: logicalField(row, "AOB"),
      airportCompatibilityCode: textField(row, "AIRPORT"),
      airportName: textField(row, "APRT_NAME"),
      biologicalResourceCode: textField(row, "BIO_RES"),
      stateResponsibilityArea: logicalField(row, "SRA"),
      stateResponsibilityAreaExempted: logicalField(row, "SRAEXMPTD"),
      ms4Code: textField(row, "MS4"),
      countyCode333Code: textField(row, "CC_333"),
      far77Code: textField(row, "FAR77"),
    },
    jurisdiction: {
      supervisorDistrict: textField(row, "SUPD_DIST"),
    },
    sourceLimitations: normalizeLimitations(options.sourceLimitations),
  };

  return ParcelRecordSchema.parse({
    ...base,
    normalizedHash: canonicalHash(semanticHashInput(base)),
  });
}
