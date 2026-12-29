import path from "node:path";
import { defineConfig } from "vitest/config";
/** Checks the real, built site. Run `npm run build` first. */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/leaks/**/*.test.ts"], globalSetup: "tests/global-setup.ts", hookTimeout: 30_000, testTimeout: 20_000,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://club:club@localhost:5432/club_test" },
  },
});
