import { defineConfig } from "@playwright/test";

// Independent browser check of the running build (see .github/workflows/browser-check.yml).
// It targets a server started from the exact PR head SHA, so it has no webServer.
export default defineConfig({
  testDir: "./acceptance",
  workers: 1,
  forbidOnly: !!process.env.CI,
  outputDir: "../browser-check/test-results",
  reporter: [["list"], ["html", { outputFolder: "../browser-check/report", open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL,
    trace: "on",
    screenshot: "on",
  },
});
