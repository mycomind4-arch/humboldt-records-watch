import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const testRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: testRoot,
  test: {
    name: "workspace-contract",
    include: ["workspace-contract.test.ts"],
  },
});
