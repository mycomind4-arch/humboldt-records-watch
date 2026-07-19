import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "source-contracts", include: ["test/**/*.test.ts"], passWithNoTests: true } });
