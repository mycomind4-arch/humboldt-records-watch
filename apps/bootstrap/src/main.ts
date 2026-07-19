import { createPool, migrate } from "@records-watch/database";
import {
  bootstrapRecordsWatch,
  type BootstrapRole,
} from "./bootstrap.js";
import { provisionRuntimeDatabaseRole } from "./runtime-role.js";

const roles = new Set<BootstrapRole>([
  "viewer",
  "analyst",
  "approver",
  "source_admin",
  "tenant_admin",
  "system_operator",
]);

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function migrationDatabaseUrl(): string {
  return process.env.MIGRATION_DATABASE_URL?.trim() || required("DATABASE_URL");
}

function roleFromEnvironment(): BootstrapRole {
  const role = required("BOOTSTRAP_USER_ROLE") as BootstrapRole;
  if (!roles.has(role)) throw new Error("BOOTSTRAP_USER_ROLE is invalid");
  return role;
}

async function main(): Promise<void> {
  const pool = createPool(migrationDatabaseUrl());
  try {
    await migrate(pool);
    await provisionRuntimeDatabaseRole(pool, required("DATABASE_APP_PASSWORD"));
    const result = await bootstrapRecordsWatch(pool, {
      tenantName: required("BOOTSTRAP_TENANT_NAME"),
      oidcSubject: required("BOOTSTRAP_OIDC_SUBJECT"),
      email: required("BOOTSTRAP_USER_EMAIL"),
      displayName: required("BOOTSTRAP_USER_DISPLAY_NAME"),
      role: roleFromEnvironment(),
    });
    console.log(JSON.stringify({ event: "bootstrap.completed", ...result }));
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1]?.endsWith("main.js") ||
  process.argv[1]?.endsWith("main.ts")
) {
  await main();
}
