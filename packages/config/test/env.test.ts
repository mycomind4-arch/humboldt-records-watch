import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/index.js";

const valid = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/records_watch_test",
  S3_ENDPOINT: "http://localhost:9000",
  S3_ACCESS_KEY_ID: "minio",
  S3_SECRET_ACCESS_KEY: "minio-secret",
  S3_BUCKET: "records-watch",
  S3_FORCE_PATH_STYLE: "true",
  CLAMAV_HOST: "localhost",
  CLAMAV_PORT: "3310",
  OIDC_ISSUER: "https://identity.example.test",
  OIDC_AUDIENCE: "records-watch-api",
  OIDC_JWKS_URI: "https://identity.example.test/protocol/openid-connect/certs",
};

describe("loadEnv", () => {
  it("fails closed when a required secret is absent", () => {
    const { S3_SECRET_ACCESS_KEY: _, ...missingSecret } = valid;
    expect(() => loadEnv(missingSecret)).toThrow();
  });

  it("fails closed when the OIDC key endpoint is absent", () => {
    const { OIDC_JWKS_URI: _, ...missingJwks } = valid;
    expect(() => loadEnv(missingJwks)).toThrow();
  });

  it("coerces ports and path-style configuration", () => {
    const env = loadEnv(valid);
    expect(env.API_PORT).toBe(3001);
    expect(env.CLAMAV_PORT).toBe(3310);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });
});
