import { defineConfig } from "vitest/config";
export default defineConfig({ test: { name: "adapter-agendas", include: ["test/**/*.test.ts"], passWithNoTests: true } });
