import { describe, expect, it } from "vitest";
import { normalizeLisRow } from "../src/index.js";

const limitations = ["Planning-grade data; independently verify material use."];

function validRow(): Record<string, unknown> {
  return {
    APN: "001-234-567",
    APN_12: "001234567890",
    OLDAPN: "001-234-566",
    TRANDATE: new Date("2026-06-01T00:00:00.000Z"),
    SITHSNBR: "825",
    SITHSNBRSF: "A",
    SITSTDIR: "N",
    SITSTNAME: "Main Street",
    SITSTTYPE: "Rd",
    SITCITY: "McKinleyville",
    SITZIP: "95519",
    GEN_PLAN: "RL; AG;RL",
    ZONING: "AE ; TPZ;AE",
    AC_SQFT: "A",
    LOTSIZE: 1.25,
    SBDVNCODE: "SUB-1",
    PORTION: "P",
    TRACT: "T-7",
    ZONEDATE: new Date("2020-01-02T00:00:00.000Z"),
    FRONTAGE: "F",
    ALLEY: "N",
    DEVPLAN: "Y",
    CZ: false,
    CJ: "AP",
    FZ: "N",
    FR: "X",
    SUSPENSE: "N",
    BLDGS: 2,
    DWELL_UNIT: 1,
    WATER: "Y",
    SEWER: "N",
    SP_AREA: 400,
    YEAR_BUILT: 1984,
    AGPRES: "N",
    AQ: "Y",
    GEORPT: "G1",
    SS: "S2",
    AOB: "N",
    AIRPORT: "C",
    APRT_NAME: "Murray Field",
    BIO_RES: "B1",
    SRA: "Y",
    SRAEXMPTD: "N",
    ACCESS: "PUBLIC",
    PUBLICRD: "Y",
    SUPD_DIST: "5",
    LEGAL: "LOT 1 BLOCK 2",
    COMMPLAN: "McKinleyville",
    MS4: "M1",
    CC_333: "C3",
    FAR77: "F7",
    OWNER1: "Excluded Person",
    OWNER2: "Excluded Second Person",
    PCTOWN: 100,
    MAILADDR: "Excluded Mailing Address",
  };
}

describe("allowlisted LIS row normalization", () => {
  it("maps approved fields deterministically and excludes ownership data", () => {
    const normalized = normalizeLisRow(validRow(), { sourceLimitations: limitations });

    expect(normalized).toMatchObject({
      apn: "001234567",
      apn12: "001234567890",
      sourceApn: "001-234-567",
      oldApn: "001234566",
      transactionDate: "2026-06-01",
      situsAddress: {
        formatted: "825 A N Main Street Rd, McKinleyville 95519",
      },
      planning: {
        generalPlan: ["AG", "RL"],
        zoning: ["AE", "TPZ"],
        zoningDate: "2020-01-02",
        developmentPlanOnFile: true,
        buildingHold: false,
      },
      parcelCharacteristics: {
        lotSizeValue: 1.25,
        lotSizeUnit: "acres",
        alley: false,
        publicRoadFrontage: true,
      },
      improvements: {
        buildingCount: 2,
        dwellingUnitCount: 1,
        publicWaterAvailable: true,
        publicSewerAvailable: false,
      },
      constraints: {
        coastalZone: false,
        floodZone: false,
        alquistPriolo: true,
        stateResponsibilityArea: true,
        stateResponsibilityAreaExempted: false,
      },
      jurisdiction: { supervisorDistrict: "5" },
      sourceLimitations: limitations,
    });
    expect(normalized.normalizedHash).toMatch(/^[a-f0-9]{64}$/);
    const serialized = JSON.stringify(normalized);
    expect(serialized).not.toContain("Excluded Person");
    expect(serialized).not.toContain("Excluded Mailing Address");
    expect(normalized).not.toHaveProperty("OWNER1");
    expect(normalized).not.toHaveProperty("PCTOWN");
  });

  it("uses the source lot-size unit without guessing", () => {
    const normalized = normalizeLisRow(
      { ...validRow(), AC_SQFT: "S", LOTSIZE: 43560 },
      { sourceLimitations: limitations },
    );
    expect(normalized.parcelCharacteristics).toMatchObject({
      lotSizeValue: 43560,
      lotSizeUnit: "square_feet",
    });

    expect(() => normalizeLisRow(
      { ...validRow(), AC_SQFT: "UNKNOWN", LOTSIZE: 5 },
      { sourceLimitations: limitations },
    )).toThrow("lot size unit");
  });

  it("does not guess unrecognized logical codes", () => {
    expect(() => normalizeLisRow(
      { ...validRow(), WATER: "MAYBE" },
      { sourceLimitations: limitations },
    )).toThrow("logical code");
  });

  it("returns the same hash for semantically identical source spacing", () => {
    const first = normalizeLisRow(validRow(), { sourceLimitations: limitations });
    const second = normalizeLisRow(
      {
        ...validRow(),
        GEN_PLAN: " AG ; RL ",
        ZONING: "TPZ; AE",
        SITSTNAME: "  Main   Street ",
      },
      { sourceLimitations: limitations },
    );
    expect(second.normalizedHash).toBe(first.normalizedHash);
  });

  it("rejects invalid numeric and date values rather than silently coercing them", () => {
    expect(() => normalizeLisRow(
      { ...validRow(), YEAR_BUILT: 12.5 },
      { sourceLimitations: limitations },
    )).toThrow("YEAR_BUILT");
    expect(() => normalizeLisRow(
      { ...validRow(), TRANDATE: "June sometime" },
      { sourceLimitations: limitations },
    )).toThrow("TRANDATE");
  });
});