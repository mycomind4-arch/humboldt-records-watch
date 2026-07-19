export interface CanonicalizedApn {
  canonical: string;
  source: string;
}

export function canonicalizeApn(value: unknown): CanonicalizedApn {
  if (typeof value !== "string") throw new Error("APN must be text");
  const source = value.trim();
  if (!source) throw new Error("APN must not be empty");
  if (/[^0-9\s-]/.test(source)) {
    throw new Error("APN contains characters other than digits and approved separators");
  }
  const canonical = source.replace(/[\s-]+/g, "");
  if (!/^(?:\d{9}|\d{12})$/.test(canonical)) {
    throw new Error("APN must normalize to 9 or 12 digits");
  }
  return { canonical, source };
}
