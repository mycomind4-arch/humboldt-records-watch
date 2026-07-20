import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "archive-safety",
    include: ["test/**/*.test.ts"],
    passWithNoTests: false,
    fileParallelism: false,
    maxWorkers: 1,
  },
});