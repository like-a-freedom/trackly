import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // LAN acceptance suites have their own configuration and external prerequisites.
  testIgnore: ["**/upgrade-production.spec.ts", "**/lan-*.spec.ts", "**/live-*.spec.ts", "**/accessibility-live.spec.ts"],
  timeout: 120_000,
  expect: { timeout: 5000 },
  use: {
    baseURL: "http://localhost:81",
    headless: true,
    viewport: { width: 1280, height: 800 },
    actionTimeout: 5000,
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "bun run dev -- --host 127.0.0.1 --port 81 --strictPort",
    url: "http://localhost:81",
    cwd: process.cwd(),
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
