import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, migrate } from "@records-watch/database";
import {
  provisionRuntimeDatabaseRole,
  RUNTIME_DATABASE_ROLE,
} from "../src/runtime-role.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for bootstrap tests");
const ownerPool = createPool(databaseUrl);

beforeAll(async () => {
  await migrate(ownerPool);
});

afterAll(async () => {
  await ownerPool.end();
});

describe("runtime database role", () => {
  it("uses a non-owner login constrained by RLS with a narrow identity lookup", async () => {
    const password = `runtime-role-test-${Date.now()}-secure`;
    await provisionRuntimeDatabaseRole(ownerPool, password);

    const suffix = Date.now().toString(36);
    const subject = `runtime-subject-${suffix}`;
    const tenantA = (
      await ownerPool.query<{ id: string }>(
        "insert into tenants(name) values ($1) returning id",
        [`Runtime Tenant A ${suffix}`],
      )
    ).rows[0]!.id;
    const tenantB = (
      await ownerPool.query<{ id: string }>(
        "insert into tenants(name) values ($1) returning id",
        [`Runtime Tenant B ${suffix}`],
      )
    ).rows[0]!.id;

    const provisioned = (
      await ownerPool.query<{ id: string }>(
        `insert into users(
           tenant_id, oidc_subject, email, display_name, role
         ) values ($1,$2,$3,$4,'analyst')
         returning id`,
        [tenantA, subject, `analyst-${suffix}@example.test`, "Runtime Analyst"],
      )
    ).rows[0]!;

    await ownerPool.query(
      `insert into sources(
         tenant_id,name,agency,source_type,base_url,adapter_id,adapter_version,
         access_level,health_status,crawl_policy
       ) values
         ($1,$3,'County','agenda','https://example.test/a','civicplus-agenda-rss','1.0.0','public','healthy','{}'),
         ($2,$4,'County','agenda','https://example.test/b','civicplus-agenda-rss','1.0.0','public','healthy','{}')`,
      [tenantA, tenantB, `A source ${suffix}`, `B source ${suffix}`],
    );

    const runtimeUrl = new URL(databaseUrl);
    runtimeUrl.username = RUNTIME_DATABASE_ROLE;
    runtimeUrl.password = password;
    const runtimePool = createPool(runtimeUrl.toString());
    const client = await runtimePool.connect();
    try {
      const resolved = await client.query<{
        id: string;
        tenant_id: string;
        oidc_subject: string;
        role: string;
      }>("select * from public.resolve_provisioned_user($1)", [subject]);
      expect(resolved.rows).toEqual([
        expect.objectContaining({
          id: provisioned.id,
          tenant_id: tenantA,
          oidc_subject: subject,
          role: "analyst",
        }),
      ]);

      await client.query("begin");
      await client.query("select set_config('app.tenant_id', $1, true)", [tenantA]);

      const identity = await client.query<{
        current_user: string;
        rolsuper: boolean;
        owns_sources: boolean;
      }>(
        `select current_user,
                role.rolsuper,
                source.relowner = role.oid as owns_sources
           from pg_roles role
           join pg_class source on source.relname = 'sources'
          where role.rolname = current_user`,
      );
      expect(identity.rows[0]).toMatchObject({
        current_user: RUNTIME_DATABASE_ROLE,
        rolsuper: false,
        owns_sources: false,
      });

      const visible = await client.query<{ name: string }>(
        "select name from sources order by name",
      );
      expect(visible.rows.map((row) => row.name)).toEqual([`A source ${suffix}`]);

      const crossTenantUpdate = await client.query(
        "update sources set health_status = 'degraded' where tenant_id = $1",
        [tenantB],
      );
      expect(crossTenantUpdate.rowCount).toBe(0);
      await client.query("rollback");
    } finally {
      client.release();
      await runtimePool.end();
    }
  });
});
