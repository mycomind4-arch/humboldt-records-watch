import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

async function text(path: string): Promise<string> {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

describe("local deployment contract", () => {
  it("defines the complete Slice 1 service topology", async () => {
    const compose = await text("compose.yaml");
    for (const service of [
      "postgres:",
      "minio:",
      "minio-init:",
      "clamav:",
      "keycloak:",
      "bootstrap:",
      "api:",
      "scheduler:",
      "worker-http:",
      "worker-processing:",
      "web:",
    ]) {
      expect(compose).toContain(service);
    }
    expect(compose).toContain("condition: service_healthy");
    expect(compose).toContain("condition: service_completed_successfully");
  });

  it("pins the identity provider and imports a deterministic development realm", async () => {
    const compose = await text("compose.yaml");
    const realm = await text("infra/keycloak/records-watch-realm.json");
    expect(compose).toContain("quay.io/keycloak/keycloak:26.7.0");
    expect(compose).toContain("--import-realm");
    expect(realm).toContain('"realm": "records-watch"');
    expect(realm).toContain('"clientId": "records-watch-web"');
    expect(realm).toContain('"clientId": "records-watch-api"');
    expect(realm).toContain('"clientId": "records-watch-smoke"');
    expect(realm).toContain('"username": "analyst"');
  });

  it("builds one non-root application image and selects runtime processes explicitly", async () => {
    const dockerfile = await text("Dockerfile");
    const entrypoint = await text("infra/docker/entrypoint.sh");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).toContain("HEALTHCHECK NONE");
    for (const processName of [
      "api",
      "scheduler",
      "worker-http",
      "worker-processing",
      "web",
      "bootstrap",
    ]) {
      expect(entrypoint).toContain(`${processName})`);
    }
  });

  it("keeps database ownership out of long-running application services", async () => {
    const compose = await text("compose.yaml");
    const environment = await text(".env.example");
    const runbook = await text("docs/runbooks/local-stack.md");
    const runtimeFiles = await Promise.all([
      text("apps/api/src/server.ts"),
      text("apps/scheduler/src/main.ts"),
      text("apps/worker-http/src/main.ts"),
      text("apps/worker-processing/src/main.ts"),
    ]);

    expect(compose).toContain("postgresql://records_watch_app:");
    expect(compose).toContain("MIGRATION_DATABASE_URL: postgresql://records_watch:");
    expect(compose).toContain("DATABASE_APP_PASSWORD:");
    expect(environment).toContain("POSTGRES_APP_PASSWORD=LOCAL_DEMO_ONLY");
    expect(runbook).toContain("non-owner `DATABASE_URL`");
    expect(runbook).toContain("row-level security applies");
    for (const runtime of runtimeFiles) {
      expect(runtime).not.toMatch(/\bmigrate\s*\(/);
    }
  });

  it("keeps local demo secrets explicit and documents production replacement", async () => {
    const environment = await text(".env.example");
    const runbook = await text("docs/runbooks/local-stack.md");
    expect(environment).toContain("LOCAL_DEMO_ONLY");
    expect(runbook).toContain("Do not reuse the demo credentials");
    expect(runbook).toContain("docker compose up --build");
    expect(runbook).toContain("analyst");
  });

  it("smoke-tests real identity, provisioning, tenant API reads, source data, and web protection", async () => {
    const smoke = await text("infra/smoke/local-stack-smoke.sh");
    const workflow = await text(".github/workflows/local-stack-smoke.yml");
    expect(smoke).toContain("records-watch-smoke");
    expect(smoke).toContain("/api/session");
    expect(smoke).toContain("/api/sources");
    expect(smoke).toContain("Expected unauthenticated web redirect");
    expect(workflow).toContain("docker compose up --detach --build api web");
    expect(workflow).toContain("local-stack-smoke.sh");
  });
});
