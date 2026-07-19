import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "app-worker-http", include: ["test/**/*.test.ts"], passWithNoTests: true } });
