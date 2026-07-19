import type { Pool, PoolClient } from "pg";
import { appendAuditEvent } from "@records-watch/audit-log";
import { withTenantTransaction } from "@records-watch/database";
import { seedHumboldtAgendaSource } from "@records-watch/source-registry";

export type BootstrapRole =
  | "viewer"
  | "analyst"
  | "approver"
  | "source_admin"
  | "tenant_admin"
  | "system_operator";

export interface BootstrapInput {
  tenantName: string;
  oidcSubject: string;
  email: string;
  displayName: string;
  role: BootstrapRole;
}

export interface BootstrapResult {
  tenantId: string;
  userId: string;
  sourceId: string;
  createdTenant: boolean;
  createdUser: boolean;
}

async function findOrCreateTenant(
  client: PoolClient,
  tenantName: string,
): Promise<{ tenantId: string; created: boolean }> {
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `bootstrap-tenant:${tenantName}`,
  ]);
  const existing = await client.query<{ id: string }>(
    "select id from tenants where name = $1 order by created_at limit 1",
    [tenantName],
  );
  const tenant = existing.rows[0];
  if (tenant) return { tenantId: tenant.id, created: false };

  const inserted = await client.query<{ id: string }>(
    "insert into tenants(name) values ($1) returning id",
    [tenantName],
  );
  const row = inserted.rows[0];
  if (!row) throw new Error("tenant bootstrap insert returned no row");
  return { tenantId: row.id, created: true };
}

async function upsertUser(
  client: PoolClient,
  tenantId: string,
  input: BootstrapInput,
): Promise<{ userId: string; created: boolean }> {
  const existing = await client.query<{ id: string }>(
    "select id from users where tenant_id = $1 and oidc_subject = $2",
    [tenantId, input.oidcSubject],
  );
  const user = existing.rows[0];
  if (user) {
    await client.query(
      `update users
          set email = $3, display_name = $4, role = $5, updated_at = now()
        where tenant_id = $1 and oidc_subject = $2`,
      [tenantId, input.oidcSubject, input.email, input.displayName, input.role],
    );
    return { userId: user.id, created: false };
  }

  const inserted = await client.query<{ id: string }>(
    `insert into users (
       tenant_id, oidc_subject, email, display_name, role
     ) values ($1,$2,$3,$4,$5)
     returning id`,
    [tenantId, input.oidcSubject, input.email, input.displayName, input.role],
  );
  const row = inserted.rows[0];
  if (!row) throw new Error("user bootstrap insert returned no row");
  return { userId: row.id, created: true };
}

export async function bootstrapRecordsWatch(
  pool: Pool,
  input: BootstrapInput,
): Promise<BootstrapResult> {
  const tenant = await pool.connect();
  let tenantResult: { tenantId: string; created: boolean };
  try {
    await tenant.query("begin");
    tenantResult = await findOrCreateTenant(tenant, input.tenantName);
    await tenant.query("commit");
  } catch (error) {
    await tenant.query("rollback");
    throw error;
  } finally {
    tenant.release();
  }

  return withTenantTransaction(pool, tenantResult.tenantId, async (client) => {
    const user = await upsertUser(client, tenantResult.tenantId, input);
    const source = await seedHumboldtAgendaSource(client, tenantResult.tenantId);
    if (tenantResult.created || user.created) {
      await appendAuditEvent(client, {
        tenantId: tenantResult.tenantId,
        actorId: user.userId,
        action: "tenant_bootstrapped",
        targetType: "tenant",
        targetId: tenantResult.tenantId,
        metadata: {
          sourceId: source.id,
          oidcSubject: input.oidcSubject,
          role: input.role,
        },
      });
    }
    return {
      tenantId: tenantResult.tenantId,
      userId: user.userId,
      sourceId: source.id,
      createdTenant: tenantResult.created,
      createdUser: user.created,
    };
  });
}
