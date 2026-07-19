import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "app-web",
    include: ["test/**/*.test.{ts,tsx}"],
    passWithNoTests: true,
  },
});
