import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "document-safety", include: ["test/**/*.test.ts"], passWithNoTests: true } });
