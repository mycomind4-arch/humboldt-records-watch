import type { Pool } from "pg";

export const RUNTIME_DATABASE_ROLE = "records_watch_app";
const MINIMUM_PASSWORD_LENGTH = 24;

export async function provisionRuntimeDatabaseRole(
  pool: Pool,
  password: string,
): Promise<void> {
  if (password.length < MINIMUM_PASSWORD_LENGTH) {
    throw new Error(
      `DATABASE_APP_PASSWORD must contain at least ${MINIMUM_PASSWORD_LENGTH} characters`,
    );
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      "select pg_advisory_xact_lock(hashtextextended('records-watch-runtime-role', 0))",
    );
    await client.query(
      "select set_config('records_watch.runtime_password', $1, true)",
      [password],
    );
    await client.query(`
      do $$
      declare
        configured_password text := current_setting('records_watch.runtime_password');
      begin
        if exists (select 1 from pg_roles where rolname = '${RUNTIME_DATABASE_ROLE}') then
          execute format(
            'alter role ${RUNTIME_DATABASE_ROLE} with login password %L nosuperuser nocreatedb nocreaterole noinherit',
            configured_password
          );
        else
          execute format(
            'create role ${RUNTIME_DATABASE_ROLE} with login password %L nosuperuser nocreatedb nocreaterole noinherit',
            configured_password
          );
        end if;
      end
      $$;
    `);
    await client.query(`
      do $$
      begin
        execute format(
          'grant connect on database %I to ${RUNTIME_DATABASE_ROLE}',
          current_database()
        );
      end
      $$;
    `);
    await client.query(`grant usage on schema public to ${RUNTIME_DATABASE_ROLE}`);
    await client.query(
      `grant select, insert, update, delete on all tables in schema public to ${RUNTIME_DATABASE_ROLE}`,
    );
    await client.query(
      `grant usage, select, update on all sequences in schema public to ${RUNTIME_DATABASE_ROLE}`,
    );
    for (const signature of [
      "public.resolve_provisioned_user(text)",
      "public.list_schedulable_tenants()",
      "public.list_queue_tenants(text)",
    ]) {
      await client.query(
        `grant execute on function ${signature} to ${RUNTIME_DATABASE_ROLE}`,
      );
    }
    await client.query(
      `alter default privileges in schema public grant select, insert, update, delete on tables to ${RUNTIME_DATABASE_ROLE}`,
    );
    await client.query(
      `alter default privileges in schema public grant usage, select, update on sequences to ${RUNTIME_DATABASE_ROLE}`,
    );
    await client.query(`revoke create on schema public from ${RUNTIME_DATABASE_ROLE}`);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
