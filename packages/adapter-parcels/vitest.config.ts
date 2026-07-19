import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "adapter-parcels",
    include: ["test/**/*.test.ts"],
    passWithNoTests: false,
    fileParallelism: false,
    maxWorkers: 1,
  },
});
