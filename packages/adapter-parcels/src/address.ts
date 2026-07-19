export interface SitusAddressInput {
  SITHSNBR?: unknown;
  SITHSNBRSF?: unknown;
  SITSTDIR?: unknown;
  SITSTNAME?: unknown;
  SITSTTYPE?: unknown;
  SITCITY?: unknown;
  SITZIP?: unknown;
}

export interface NormalizedSitusAddress {
  houseNumber: string | null;
  houseNumberSuffix: string | null;
  streetDirection: string | null;
  streetName: string | null;
  streetType: string | null;
  city: string | null;
  postalCode: string | null;
  formatted: string | null;
}

export function normalizedText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("address value must be finite");
    return String(value);
  }
  if (typeof value !== "string") throw new Error("address value must be text or number");
  const normalized = value.trim().replace(/\s+/g, " ");
  return normalized || null;
}

export function normalizeSitusAddress(input: SitusAddressInput): NormalizedSitusAddress {
  const houseNumber = normalizedText(input.SITHSNBR);
  const houseNumberSuffix = normalizedText(input.SITHSNBRSF);
  const streetDirection = normalizedText(input.SITSTDIR);
  const streetName = normalizedText(input.SITSTNAME);
  const streetType = normalizedText(input.SITSTTYPE);
  const city = normalizedText(input.SITCITY);
  const postalCode = normalizedText(input.SITZIP);

  const street = [
    houseNumber,
    houseNumberSuffix,
    streetDirection,
    streetName,
    streetType,
  ].filter((value): value is string => value !== null).join(" ");
  const locality = [city, postalCode]
    .filter((value): value is string => value !== null)
    .join(" ");
  const formatted = street && locality
    ? `${street}, ${locality}`
    : street || locality || null;

  return {
    houseNumber,
    houseNumberSuffix,
    streetDirection,
    streetName,
    streetType,
    city,
    postalCode,
    formatted,
  };
}
