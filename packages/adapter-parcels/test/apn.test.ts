import { describe, expect, it } from "vitest";
import { canonicalizeApn, normalizeSitusAddress } from "../src/index.js";

describe("APN canonicalization", () => {
  it("preserves leading zeroes while removing approved separators", () => {
    expect(canonicalizeApn(" 001-234-567 ")).toEqual({
      canonical: "001234567",
      source: "001-234-567",
    });
    expect(canonicalizeApn("001 234 567 890")).toEqual({
      canonical: "001234567890",
      source: "001 234 567 890",
    });
  });

  it("rejects numeric, malformed, and ambiguous APNs", () => {
    expect(() => canonicalizeApn(123456789)).toThrow("APN must be text");
    expect(() => canonicalizeApn("12345678")).toThrow("9 or 12 digits");
    expect(() => canonicalizeApn("123.456.789")).toThrow("approved separators");
    expect(() => canonicalizeApn("12345678A")).toThrow("approved separators");
  });
});

describe("situs address normalization", () => {
  it("trims and collapses source whitespace without inventing parts", () => {
    expect(normalizeSitusAddress({
      SITHSNBR: "  825 ",
      SITHSNBRSF: " A ",
      SITSTDIR: "  N ",
      SITSTNAME: " Main   Street ",
      SITSTTYPE: " Rd ",
      SITCITY: " McKinleyville ",
      SITZIP: "95519",
    })).toEqual({
      houseNumber: "825",
      houseNumberSuffix: "A",
      streetDirection: "N",
      streetName: "Main Street",
      streetType: "Rd",
      city: "McKinleyville",
      postalCode: "95519",
      formatted: "825 A N Main Street Rd, McKinleyville 95519",
    });
  });

  it("leaves absent parts null and does not add a state or geocode", () => {
    expect(normalizeSitusAddress({ SITSTNAME: "Redwood" })).toEqual({
      houseNumber: null,
      houseNumberSuffix: null,
      streetDirection: null,
      streetName: "Redwood",
      streetType: null,
      city: null,
      postalCode: null,
      formatted: "Redwood",
    });
  });
});