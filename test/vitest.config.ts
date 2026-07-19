import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "workspace-contract",
    include: ["test/**/*.test.ts"],
  },
});
