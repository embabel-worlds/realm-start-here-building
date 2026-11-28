import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: /app\.spec\.mjs/,
  timeout: 30_000,
  use: { headless: true, viewport: { width: 1280, height: 900 } },
  reporter: [["list"]],
});
