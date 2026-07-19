import type { Pool } from "pg";
import { createRemoteJWKSet, jwtVerify } from "jose";
import {
  AuthenticationRequiredError,
  PrincipalNotProvisionedError,
  permissionsForRole,
  type AuthenticatedPrincipal,
  type UserRole,
} from "./authorization.js";

export interface AccessTokenVerifier {
  verify(token: string): Promise<AuthenticatedPrincipal>;
}

interface ProvisionedUserRow {
  id: string;
  tenant_id: string;
  oidc_subject: string;
  email: string | null;
  display_name: string | null;
  role: string;
}

const userRoles = new Set<UserRole>([
  "viewer",
  "analyst",
  "approver",
  "source_admin",
  "tenant_admin",
  "system_operator",
]);

function assertRole(value: string): UserRole {
  if (!userRoles.has(value as UserRole)) {
    throw new PrincipalNotProvisionedError("provisioned user has an invalid role");
  }
  return value as UserRole;
}

export class OidcAccessTokenVerifier implements AccessTokenVerifier {
  private readonly keySet: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    private readonly pool: Pool,
    private readonly issuer: string,
    private readonly audience: string,
  ) {
    const normalizedIssuer = issuer.replace(/\/$/, "");
    this.keySet = createRemoteJWKSet(
      new URL(`${normalizedIssuer}/.well-known/jwks.json`),
    );
  }

  async verify(token: string): Promise<AuthenticatedPrincipal> {
    let subject: string;
    try {
      const result = await jwtVerify(token, this.keySet, {
        issuer: this.issuer,
        audience: this.audience,
      });
      if (!result.payload.sub) {
        throw new AuthenticationRequiredError("access token is missing sub");
      }
      subject = result.payload.sub;
    } catch (error) {
      if (error instanceof AuthenticationRequiredError) throw error;
      throw new AuthenticationRequiredError("bearer token verification failed");
    }

    const users = await this.pool.query<ProvisionedUserRow>(
      `select id, tenant_id, oidc_subject, email, display_name, role
         from users
        where oidc_subject = $1
        order by tenant_id
        limit 2`,
      [subject],
    );
    if (users.rowCount === 0) {
      throw new PrincipalNotProvisionedError();
    }
    if ((users.rowCount ?? 0) > 1) {
      throw new PrincipalNotProvisionedError(
        "OIDC subject maps to more than one tenant",
      );
    }

    const user = users.rows[0];
    if (!user) throw new PrincipalNotProvisionedError();
    const role = assertRole(user.role);
    return {
      subject: user.oidc_subject,
      userId: user.id,
      tenantId: user.tenant_id,
      role,
      email: user.email,
      displayName: user.display_name,
      permissions: permissionsForRole(role),
    };
  }
}
