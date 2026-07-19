import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "app-scheduler", include: ["test/**/*.test.ts"], passWithNoTests: true } });
