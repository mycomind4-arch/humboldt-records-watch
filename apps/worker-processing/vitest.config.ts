import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "app-worker-processing", include: ["test/**/*.test.ts"], passWithNoTests: true } });
