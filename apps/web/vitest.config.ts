import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  test: {
    name: "app-web",
    include: ["test/**/*.test.{ts,tsx}"],
    passWithNoTests: true,
  },
});
