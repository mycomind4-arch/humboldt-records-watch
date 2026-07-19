import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const requiredWorkspaces = [
  "apps/api",
  "apps/scheduler",
  "apps/web",
  "apps/worker-http",
  "apps/worker-processing",
  "packages/auth",
  "packages/audit-log",
  "packages/adapter-agendas",
  "packages/change-detection",
  "packages/config",
  "packages/database",
  "packages/document-safety",
  "packages/job-queue",
  "packages/object-storage",
  "packages/source-contracts",
  "packages/source-registry",
  "packages/shared-types",
];

describe("workspace contract", () => {
  it("declares every Slice 1 workspace", async () => {
    const yaml = await readFile("pnpm-workspace.yaml", "utf8");
    for (const workspace of requiredWorkspaces) {
      expect(yaml).toContain(workspace);
    }
  });
});
