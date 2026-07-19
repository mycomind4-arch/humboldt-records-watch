export type UserRole =
  | "viewer"
  | "analyst"
  | "approver"
  | "source_admin"
  | "tenant_admin"
  | "system_operator";

export type Permission =
  | "source:read"
  | "run:read"
  | "change:read"
  | "source:run";

export interface AuthenticatedPrincipal {
  subject: string;
  userId: string;
  tenantId: string;
  role: UserRole;
  email: string | null;
  displayName: string | null;
  permissions: Permission[];
}

const readPermissions: Permission[] = [
  "source:read",
  "run:read",
  "change:read",
];

export function permissionsForRole(role: UserRole): Permission[] {
  if (
    role === "analyst" ||
    role === "source_admin" ||
    role === "tenant_admin" ||
    role === "system_operator"
  ) {
    return [...readPermissions, "source:run"];
  }
  return [...readPermissions];
}

export class AuthenticationRequiredError extends Error {
  readonly statusCode = 401;

  constructor(message = "authentication is required") {
    super(message);
    this.name = "AuthenticationRequiredError";
  }
}

export class PrincipalNotProvisionedError extends Error {
  readonly statusCode = 403;

  constructor(message = "authenticated subject is not provisioned") {
    super(message);
    this.name = "PrincipalNotProvisionedError";
  }
}

export class AuthorizationDeniedError extends Error {
  readonly statusCode = 403;

  constructor(message = "permission denied") {
    super(message);
    this.name = "AuthorizationDeniedError";
  }
}

export function requirePermission(
  principal: AuthenticatedPrincipal,
  permission: Permission,
): void {
  if (!principal.permissions.includes(permission)) {
    throw new AuthorizationDeniedError(`missing permission: ${permission}`);
  }
}
