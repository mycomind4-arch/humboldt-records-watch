import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AuthenticationRequiredError,
  PrincipalNotProvisionedError,
  permissionsForRole,
  type AccessTokenVerifier,
  type AuthenticatedPrincipal,
} from "@records-watch/auth";
import {
  buildApp,
  type ApiRepository,
} from "../src/app.js";

const tenantA = "11111111-1111-4111-8111-111111111111";
const tenantB = "22222222-2222-4222-8222-222222222222";
const sourceA = "33333333-3333-4333-8333-333333333333";
const sourceB = "44444444-4444-4444-8444-444444444444";
const jobId = "55555555-5555-4555-8555-555555555555";

function principal(
  role: AuthenticatedPrincipal["role"],
): AuthenticatedPrincipal {
  return {
    subject: `oidc|${role}`,
    userId: "66666666-6666-4666-8666-666666666666",
    tenantId: tenantA,
    role,
    email: `${role}@example.test`,
    displayName: role,
    permissions: permissionsForRole(role),
  };
}

class FakeVerifier implements AccessTokenVerifier {
  async verify(token: string): Promise<AuthenticatedPrincipal> {
    if (token === "viewer") return principal("viewer");
    if (token === "analyst") return principal("analyst");
    if (token === "unprovisioned") {
      throw new PrincipalNotProvisionedError("subject is not provisioned");
    }
    throw new AuthenticationRequiredError("invalid bearer token");
  }
}

class FakeRepository implements ApiRepository {
  readonly manualRuns: Array<{ tenantId: string; sourceId: string }> = [];

  async isReady(): Promise<boolean> {
    return true;
  }

  async listSources(principal: AuthenticatedPrincipal): Promise<unknown[]> {
    return [{ id: sourceA, tenantId: principal.tenantId, name: "Agenda source" }];
  }

  async listSearchRuns(): Promise<unknown[]> {
    return [];
  }

  async getSearchRun(): Promise<unknown | null> {
    return null;
  }

  async listChanges(): Promise<unknown[]> {
    return [];
  }

  async enqueueManualRun(
    principal: AuthenticatedPrincipal,
    sourceId: string,
  ): Promise<{ jobId: string; created: boolean } | null> {
    if (sourceId !== sourceA) return null;
    this.manualRuns.push({ tenantId: principal.tenantId, sourceId });
    return { jobId, created: true };
  }
}

describe("authenticated monitoring API", () => {
  let repository: FakeRepository;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    repository = new FakeRepository();
    app = buildApp({
      verifier: new FakeVerifier(),
      repository,
      now: () => new Date("2026-07-19T15:00:00.000Z"),
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it("returns 401 when the bearer token is missing", async () => {
    const response = await app.inject({ method: "GET", url: "/api/sources" });
    expect(response.statusCode).toBe(401);
  });

  it("returns 401 when the bearer token is invalid", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/sources",
      headers: { authorization: "Bearer invalid" },
    });
    expect(response.statusCode).toBe(401);
  });

  it("returns 403 for a valid but unprovisioned subject", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/sources",
      headers: { authorization: "Bearer unprovisioned" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("returns provisioned session context from the verified principal", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/session",
      headers: { authorization: "Bearer analyst" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      subject: "oidc|analyst",
      tenantId: tenantA,
      role: "analyst",
      email: "analyst@example.test",
      displayName: "analyst",
    });
  });

  it("ignores x-tenant-id and keeps another tenant source invisible", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/sources/${sourceB}/run`,
      headers: {
        authorization: "Bearer analyst",
        "x-tenant-id": tenantB,
      },
    });
    expect(response.statusCode).toBe(404);
    expect(repository.manualRuns).toEqual([]);
  });

  it("does not allow a viewer to run a source", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/sources/${sourceA}/run`,
      headers: { authorization: "Bearer viewer" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("queues one idempotent source run for an analyst", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/sources/${sourceA}/run`,
      headers: { authorization: "Bearer analyst" },
    });
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({
      jobId,
      created: true,
      status: "queued",
    });
    expect(repository.manualRuns).toEqual([{ tenantId: tenantA, sourceId: sourceA }]);
  });
});
