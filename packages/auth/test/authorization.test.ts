import { describe, expect, it } from "vitest";
import {
  AuthorizationDeniedError,
  permissionsForRole,
  requirePermission,
  type AuthenticatedPrincipal,
} from "../src/index.js";

function principal(role: AuthenticatedPrincipal["role"]): AuthenticatedPrincipal {
  return {
    subject: "oidc|analyst",
    userId: "11111111-1111-4111-8111-111111111111",
    tenantId: "22222222-2222-4222-8222-222222222222",
    role,
    email: "analyst@example.test",
    displayName: "Records Analyst",
    permissions: permissionsForRole(role),
  };
}

describe("role authorization", () => {
  it("does not grant source execution to a viewer", () => {
    const viewer = principal("viewer");
    expect(viewer.permissions).not.toContain("source:run");
    expect(() => requirePermission(viewer, "source:run")).toThrow(
      AuthorizationDeniedError,
    );
  });

  it("grants source execution to an analyst", () => {
    const analyst = principal("analyst");
    expect(analyst.permissions).toContain("source:run");
    expect(() => requirePermission(analyst, "source:run")).not.toThrow();
  });

  it("keeps read permissions explicit for every provisioned role", () => {
    for (const role of [
      "viewer",
      "analyst",
      "approver",
      "source_admin",
      "tenant_admin",
      "system_operator",
    ] as const) {
      expect(permissionsForRole(role)).toEqual(
        expect.arrayContaining(["source:read", "run:read", "change:read"]),
      );
    }
  });
});
