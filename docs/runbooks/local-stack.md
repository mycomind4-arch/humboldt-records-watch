# Local Slice 1 stack

This stack is for isolated development and analyst demonstration. **Do not reuse the demo credentials** in staging, production, shared networks, or public deployments.

## Start

```bash
cp .env.example .env
docker compose up --build
```

The first start builds the application image, imports the Keycloak realm, creates the object-storage bucket, applies database migrations, provisions the local analyst, and seeds the official Humboldt Zoning Administrator agenda source.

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

## Reset all local evidence and identity data

```bash
docker compose down -v
```

This deletes the local PostgreSQL, MinIO, ClamAV, and Keycloak volumes. It does not affect county sources or any external FairProcess deployment.

## Production replacement checklist

Before any non-local deployment:

1. Replace every `LOCAL_DEMO_ONLY` value with managed secrets.
2. Use a production OIDC realm and HTTPS issuer/JWKS URLs.
3. Remove public PostgreSQL and MinIO port exposure unless operations require it.
4. Pin every container image by immutable digest in the deployment environment.
5. Configure encrypted volumes, backups, retention, monitoring, and alerting.
6. Provision users through an approved administrative workflow rather than the local realm import.
7. Review source crawl policy, legal-access review, and outbound network restrictions.
