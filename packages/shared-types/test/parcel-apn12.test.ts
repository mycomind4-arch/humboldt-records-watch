import { describe, expect, it } from "vitest";
import { Apn12Schema } from "../src/index.js";

describe("APN_12 contract", () => {
  it("accepts exactly 12 digits and preserves leading zeroes", () => {
    expect(Apn12Schema.parse("001234567890")).toBe("001234567890");
  });

  it("rejects 9-digit primary APNs and formatted values", () => {
    expect(() => Apn12Schema.parse("001234567")).toThrow();
    expect(() => Apn12Schema.parse("001-234-567-890")).toThrow();
  });
});
