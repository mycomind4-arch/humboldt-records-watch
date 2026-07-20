import { z } from "zod";
import { FieldDifferenceSchema } from "./change-event.js";
import { SearchLimitationSchema } from "./search-run.js";

const HashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const DateSchema = z.string().date();
const DateTimeSchema = z.string().datetime({ offset: true });
const NullableTextSchema = z.string().nullable();
const NullableBooleanSchema = z.boolean().nullable();
const NullableNonnegativeIntegerSchema = z.number().int().nonnegative().nullable();

export const CanonicalApnSchema = z.string().regex(/^(?:\d{9}|\d{12})$/);
export const Apn12Schema = z.string().regex(/^\d{12}$/);

export const ParcelPlanningSchema = z.object({
  generalPlan: z.array(z.string()),
  zoning: z.array(z.string()),
  zoningDate: DateSchema.nullable(),
  communityPlan: NullableTextSchema,
  subdivisionCode: NullableTextSchema,
  tract: NullableTextSchema,
  portionCode: NullableTextSchema,
  developmentPlanOnFile: NullableBooleanSchema,
  buildingHold: NullableBooleanSchema,
}).strict();

export const ParcelCharacteristicsSchema = z.object({
  lotSizeValue: z.number().nonnegative().nullable(),
  lotSizeUnit: z.enum(["acres", "square_feet"]).nullable(),
  frontageCode: NullableTextSchema,
  alley: NullableBooleanSchema,
  publicRoadFrontage: NullableBooleanSchema,
  accessRoadCategory: NullableTextSchema,
  legalDescription: NullableTextSchema,
}).strict();

export const ParcelImprovementsSchema = z.object({
  buildingCount: NullableNonnegativeIntegerSchema,
  dwellingUnitCount: NullableNonnegativeIntegerSchema,
  specialAreaSquareFeet: z.number().nonnegative().nullable(),
  yearBuilt: z.number().int().min(1700).max(2200).nullable(),
  publicWaterAvailable: NullableBooleanSchema,
  publicSewerAvailable: NullableBooleanSchema,
}).strict();

export const ParcelConstraintsSchema = z.object({
  coastalZone: NullableBooleanSchema,
  coastalJurisdictionCode: NullableTextSchema,
  floodZone: NullableBooleanSchema,
  floodRating: NullableTextSchema,
  agriculturalPreserve: NullableBooleanSchema,
  alquistPriolo: NullableBooleanSchema,
  geologicReportCode: NullableTextSchema,
  slopeStabilityCode: NullableTextSchema,
  alternateOwnerBuilderArea: NullableBooleanSchema,
  airportCompatibilityCode: NullableTextSchema,
  airportName: NullableTextSchema,
  biologicalResourceCode: NullableTextSchema,
  stateResponsibilityArea: NullableBooleanSchema,
  stateResponsibilityAreaExempted: NullableBooleanSchema,
  ms4Code: NullableTextSchema,
  countyCode333Code: NullableTextSchema,
  far77Code: NullableTextSchema,
}).strict();

export const ParcelRecordSchema = z.object({
  apn: CanonicalApnSchema,
  apn12: Apn12Schema.nullable(),
  sourceApn: z.string().min(1),
  oldApn: CanonicalApnSchema.nullable(),
  transactionDate: DateSchema.nullable(),
  situsAddress: z.object({
    houseNumber: NullableTextSchema,
    houseNumberSuffix: NullableTextSchema,
    streetDirection: NullableTextSchema,
    streetName: NullableTextSchema,
    streetType: NullableTextSchema,
    city: NullableTextSchema,
    postalCode: NullableTextSchema,
    formatted: NullableTextSchema,
  }).strict(),
  planning: ParcelPlanningSchema,
  parcelCharacteristics: ParcelCharacteristicsSchema,
  improvements: ParcelImprovementsSchema,
  constraints: ParcelConstraintsSchema,
  jurisdiction: z.object({ supervisorDistrict: NullableTextSchema }).strict(),
  sourceLimitations: z.array(z.string()),
  normalizedHash: HashSchema,
}).strict();

export const ParcelImportRowCountsSchema = z.object({
  total: z.number().int().nonnegative(),
  normalized: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  duplicateApn: z.number().int().nonnegative(),
  invalidApn: z.number().int().nonnegative(),
  malformed: z.number().int().nonnegative(),
}).strict().superRefine((value, context) => {
  if (value.total !== value.normalized + value.skipped + value.duplicateApn) {
    context.addIssue({
      code: "custom",
      path: ["total"],
      message: "total must equal normalized + skipped + duplicateApn",
    });
  }
  if (value.invalidApn + value.malformed > value.skipped) {
    context.addIssue({
      code: "custom",
      path: ["skipped"],
      message: "invalidApn and malformed counts must be included in skipped",
    });
  }
});

export const ParcelImportSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  sourceId: z.string().uuid(),
  searchRunId: z.string().uuid(),
  archiveObservationId: z.string().uuid(),
  metadataObservationId: z.string().uuid(),
  archiveSha256: HashSchema,
  metadataSha256: HashSchema,
  sourcePublishedDate: DateSchema.nullable(),
  parserVersion: z.string().min(1),
  schemaFingerprint: HashSchema,
  status: z.enum([
    "processing",
    "completed",
    "completed_with_gaps",
    "source_changed",
    "parser_failed",
    "safety_failed",
  ]),
  coverage: z.enum(["complete", "complete_with_limitations", "partial", "failed"]),
  rowCounts: ParcelImportRowCountsSchema,
  limitations: z.array(SearchLimitationSchema),
  completedAt: DateTimeSchema.nullable(),
  createdAt: DateTimeSchema,
}).strict();

export const ParcelChangeTypeSchema = z.enum([
  "parcel_new",
  "parcel_field_changed",
  "parcel_address_changed",
  "parcel_zoning_changed",
  "parcel_general_plan_changed",
  "parcel_constraint_changed",
  "parcel_improvement_changed",
  "parcel_lineage_changed",
  "parcel_not_returned",
  "parcel_coverage_reduced",
]);

export const ParcelChangeSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  parcelRecordId: z.string().uuid(),
  previousSnapshotId: z.string().uuid().nullable(),
  currentSnapshotId: z.string().uuid().nullable(),
  previousImportId: z.string().uuid().nullable(),
  currentImportId: z.string().uuid(),
  changeType: ParcelChangeTypeSchema,
  materiality: z.enum(["informational", "notable", "high"]),
  differences: z.array(FieldDifferenceSchema),
  ruleVersion: z.string().min(1),
  sourceLimitations: z.array(z.string()),
  detectedAt: DateTimeSchema,
}).strict();

export const ParcelLineageAssertionSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  parcelRecordId: z.string().uuid(),
  parcelImportId: z.string().uuid(),
  sourceObservationId: z.string().uuid(),
  oldApn: CanonicalApnSchema,
  currentApn: CanonicalApnSchema,
  rawOldApn: z.string().min(1),
  confidenceMethod: z.literal("source_declared"),
  reviewStatus: z.enum(["unreviewed", "confirmed", "rejected"]),
  firstObservedAt: DateTimeSchema,
  lastObservedAt: DateTimeSchema,
}).strict().superRefine((value, context) => {
  if (value.oldApn === value.currentApn) {
    context.addIssue({
      code: "custom",
      path: ["oldApn"],
      message: "oldApn must differ from currentApn",
    });
  }
});

export type CanonicalApn = z.infer<typeof CanonicalApnSchema>;
export type Apn12 = z.infer<typeof Apn12Schema>;
export type ParcelRecord = z.infer<typeof ParcelRecordSchema>;
export type ParcelImport = z.infer<typeof ParcelImportSchema>;
export type ParcelChange = z.infer<typeof ParcelChangeSchema>;
export type ParcelChangeType = z.infer<typeof ParcelChangeTypeSchema>;
export type ParcelLineageAssertion = z.infer<typeof ParcelLineageAssertionSchema>;
