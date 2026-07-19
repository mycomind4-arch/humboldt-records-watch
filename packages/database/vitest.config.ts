import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    name: "database",
    include: ["test/**/*.test.ts"],
    passWithNoTests: true,
    fileParallelism: false,
    maxWorkers: 1,
  },
});
