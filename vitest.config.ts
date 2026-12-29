import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/leaks/**", "node_modules/**"],
    globalSetup: "tests/global-setup.ts",
    fileParallelism: false, // database tests share one test database
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://club:club@localhost:5432/club_test" },
  },
});
