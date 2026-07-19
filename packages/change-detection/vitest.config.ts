import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "change-detection", include: ["test/**/*.test.ts"], passWithNoTests: true } });
