import { defineWorkspace } from "vitest/config";

export default defineWorkspace([
  "test/vitest.config.ts",
  "apps/*/vitest.config.ts",
  "packages/*/vitest.config.ts",
]);
