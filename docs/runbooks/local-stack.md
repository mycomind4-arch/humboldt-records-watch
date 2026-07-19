# Local Slice 1 stack

This stack is for isolated development and analyst demonstration. **Do not reuse the demo credentials** in staging, production, shared networks, or public deployments.

## Start

```bash
cp .env.example .env
docker compose up --build
```

The first start builds the application image, imports the Keycloak realm, creates the object-storage bucket, applies database migrations, provisions a restricted `records_watch_app` database login, provisions the local analyst, and seeds the official Humboldt Zoning Administrator agenda source. Migrations and bootstrap use the owner-only `MIGRATION_DATABASE_URL`; API, scheduler, and worker processes use the non-owner `DATABASE_URL`, so PostgreSQL row-level security applies to the shipped runtime stack.

Open `http://localhost:3000` and sign in with:

- Username: `analyst`
- Password: `records-watch-local`

Supporting services:

- Analyst web: `http://localhost:3000`
- API health: `http://localhost:3001/health/ready`
- Keycloak: `http://identity.localhost:8080`
- MinIO console: `http://localhost:9001`

## Verify service state

```bash
docker compose ps
docker compose logs bootstrap
docker compose logs api scheduler worker-http worker-processing web
```

`bootstrap` and `minio-init` should exit successfully. PostgreSQL, MinIO, ClamAV, Keycloak, API, scheduler, both workers, and web should remain running or healthy.

To confirm the application processes are not using the owner login:

```bash
docker compose exec postgres psql -U records_watch -d records_watch -c \
  "select rolname, rolsuper, rolcreaterole, rolcreatedb from pg_roles where rolname in ('records_watch','records_watch_app') order by rolname;"
```

`records_watch_app` must exist with `rolsuper`, `rolcreaterole`, and `rolcreatedb` all false.

## Reset all local evidence and identity data

```bash
docker compose down -v
```

This deletes the local PostgreSQL, MinIO, ClamAV, and Keycloak volumes. It does not affect county sources or any external FairProcess deployment.

## Production replacement checklist

Before any non-local deployment:

1. Replace every `LOCAL_DEMO_ONLY` value with managed secrets, including separate owner and runtime database passwords.
2. Keep migration/bootstrap credentials out of API, scheduler, worker, and web environments; those services must connect through a non-owner role subject to RLS.
3. Use a production OIDC realm and HTTPS issuer/JWKS URLs.
4. Remove public PostgreSQL and MinIO port exposure unless operations require it.
5. Pin every container image by immutable digest in the deployment environment.
6. Configure encrypted volumes, backups, retention, monitoring, and alerting.
7. Provision users through an approved administrative workflow rather than the local realm import.
8. Review source crawl policy, legal-access review, and outbound network restrictions.
