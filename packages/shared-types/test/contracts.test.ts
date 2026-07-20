import { describe, expect, it } from "vitest";
import {
  CoverageClassificationSchema,
  NormalizedAgendaRecordSchema,
  ParcelChangeSchema,
  ParcelImportSchema,
  ParcelLineageAssertionSchema,
  ParcelRecordSchema,
  RawObservationSchema,
  SearchRunStatusSchema,
  SourceSchema,
} from "../src/index.js";

const id = "5ce7c402-4cf1-4db2-a767-43b93f360d1f";
const secondId = "c07b2340-7012-48bf-89fc-56f13dd1475f";
const hash = "a".repeat(64);

function validParcelRecord() {
  return {
    apn: "001234567",
    apn12: "001234567890",
    sourceApn: "001-234-567",
    oldApn: null,
    transactionDate: "2026-06-01",
    situsAddress: {
      houseNumber: "825",
      houseNumberSuffix: null,
      streetDirection: "N",
      streetName: "Main",
      streetType: "St",
      city: "Eureka",
      postalCode: "95501",
      formatted: "825 N Main St, Eureka, CA 95501",
    },
    planning: {
      generalPlan: ["RL"],
      zoning: ["AE"],
      zoningDate: "2020-01-01",
      communityPlan: null,
      subdivisionCode: null,
      tract: null,
      portionCode: null,
      developmentPlanOnFile: false,
      buildingHold: false,
    },
    parcelCharacteristics: {
      lotSizeValue: 1.25,
      lotSizeUnit: "acres",
      frontageCode: null,
      alley: false,
      publicRoadFrontage: true,
      accessRoadCategory: "public",
      legalDescription: "LOT 1",
    },
    improvements: {
      buildingCount: 1,
      dwellingUnitCount: 1,
      specialAreaSquareFeet: null,
      yearBuilt: 1980,
      publicWaterAvailable: true,
      publicSewerAvailable: true,
    },
    constraints: {
      coastalZone: false,
      coastalJurisdictionCode: null,
      floodZone: false,
      floodRating: null,
      agriculturalPreserve: false,
      alquistPriolo: false,
      geologicReportCode: null,
      slopeStabilityCode: null,
      alternateOwnerBuilderArea: false,
      airportCompatibilityCode: null,
      airportName: null,
      biologicalResourceCode: null,
      stateResponsibilityArea: true,
      stateResponsibilityAreaExempted: false,
      ms4Code: null,
      countyCode333Code: null,
      far77Code: null,
    },
    jurisdiction: { supervisorDistrict: "1" },
    sourceLimitations: ["Planning-grade data; independently verify material use."],
    normalizedHash: hash,
  } as const;
}

function validParcelImport() {
  return {
    id,
    tenantId: id,
    sourceId: id,
    searchRunId: id,
    archiveObservationId: id,
    metadataObservationId: id,
    archiveSha256: hash,
    metadataSha256: hash,
    sourcePublishedDate: "2026-06-01",
    parserVersion: "1.0.0",
    schemaFingerprint: hash,
    status: "completed",
    coverage: "complete",
    rowCounts: {
      total: 3,
      normalized: 2,
      skipped: 0,
      duplicateApn: 1,
      invalidApn: 0,
      malformed: 0,
    },
    limitations: [],
    completedAt: "2026-07-19T12:00:00Z",
    createdAt: "2026-07-19T11:59:00Z",
  } as const;
}

describe("domain contracts", () => {
  it("rejects an unsupported run state", () => {
    expect(() => SearchRunStatusSchema.parse("successish")).toThrow();
  });

  it("accepts the complete coverage classification", () => {
    expect(CoverageClassificationSchema.parse("complete")).toBe("complete");
  });

  it("requires an adapter version and tenant", () => {
    expect(() => SourceSchema.parse({ name: "Zoning" })).toThrow();
  });

  it("rejects malformed observation hashes", () => {
    expect(() => RawObservationSchema.parse({ rawSha256: "bad" })).toThrow();
  });

  it("validates a normalized agenda record", () => {
    expect(NormalizedAgendaRecordSchema.parse({
      id,
      tenantId: id,
      sourceId: id,
      naturalKey: "zoning:2026-07-16",
      currentObservationId: id,
      title: "Zoning Administrator",
      meetingBody: "Zoning Administrator",
      meetingDate: "2026-07-16",
      datePrecision: "day",
      status: "scheduled",
      sourceUrl: "https://humboldtgov.org/AgendaCenter",
      documentUrls: [],
      normalizedHash: hash,
      firstObservedAt: "2026-07-16T12:00:00Z",
      lastObservedAt: "2026-07-16T12:00:00Z",
    }).naturalKey).toBe("zoning:2026-07-16");
  });

  it("accepts parcel-export sources without weakening agenda sources", () => {
    const parcelSource = SourceSchema.parse({
      id,
      tenantId: id,
      name: "Humboldt Land Information System",
      agency: "Humboldt County Planning and Building Department",
      sourceType: "parcel_export",
      baseUrl: "https://humboldtgov.org/276/GIS-Data-Download",
      feedUrl: null,
      metadataUrl: "https://humboldtgov.org/DocumentCenter/View/567",
      adapterId: "humboldt-lis-dbf",
      adapterVersion: "1.0.0",
      enabled: true,
      accessLevel: "public",
      healthStatus: "healthy",
      crawlPolicy: { intervalMinutes: 1440, requestsPerMinute: 2, timeoutMs: 120000 },
      knownLimitations: ["Planning-grade data; independently verify material use."],
    });
    expect(parcelSource.sourceType).toBe("parcel_export");

    const agendaSource = SourceSchema.parse({
      id,
      tenantId: id,
      name: "Humboldt Zoning Administrator Agenda Center",
      agency: "Humboldt County Planning and Building Department",
      sourceType: "agenda",
      baseUrl: "https://humboldtgov.org/AgendaCenter",
      feedUrl: "https://humboldtgov.org/RSSFeed.aspx?CID=Zoning-Administrator-22&ModID=65",
      adapterId: "civicplus-agenda-rss",
      adapterVersion: "1.0.0",
      enabled: true,
      accessLevel: "public",
      healthStatus: "healthy",
      crawlPolicy: { intervalMinutes: 60, requestsPerMinute: 2, timeoutMs: 30000 },
      knownLimitations: [],
    });
    expect(agendaSource.sourceType).toBe("agenda");
  });

  it("rejects ownership fields from normalized parcel records", () => {
    const value = validParcelRecord();
    expect(() => ParcelRecordSchema.parse({ ...value, ownerName: "Excluded" })).toThrow();
  });

  it("requires complete row accounting", () => {
    const value = validParcelImport();
    expect(ParcelImportSchema.parse(value).rowCounts.total).toBe(
      value.rowCounts.normalized + value.rowCounts.skipped + value.rowCounts.duplicateApn,
    );
    expect(() => ParcelImportSchema.parse({
      ...value,
      rowCounts: { ...value.rowCounts, total: 4 },
    })).toThrow();
  });

  it("validates typed parcel changes and lineage assertions", () => {
    expect(ParcelChangeSchema.parse({
      id,
      tenantId: id,
      parcelRecordId: id,
      previousSnapshotId: id,
      currentSnapshotId: secondId,
      previousImportId: id,
      currentImportId: secondId,
      changeType: "parcel_zoning_changed",
      materiality: "notable",
      differences: [{ field: "planning.zoning", previousValue: ["TPZ"], currentValue: ["AE"] }],
      ruleVersion: "1.0.0",
      sourceLimitations: [],
      detectedAt: "2026-07-19T12:00:00Z",
    }).changeType).toBe("parcel_zoning_changed");

    expect(ParcelLineageAssertionSchema.parse({
      id,
      tenantId: id,
      parcelRecordId: id,
      parcelImportId: id,
      sourceObservationId: id,
      oldApn: "001234566",
      currentApn: "001234567",
      rawOldApn: "001-234-566",
      confidenceMethod: "source_declared",
      reviewStatus: "unreviewed",
      firstObservedAt: "2026-07-19T12:00:00Z",
      lastObservedAt: "2026-07-19T12:00:00Z",
    }).oldApn).toBe("001234566");
  });
});