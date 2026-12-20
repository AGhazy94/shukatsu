import { defineConfig, devices } from "@playwright/test";

// Each spec starts its own `shukatsu open` on a free port with a scratch data folder (tests/app.ts).
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  globalSetup: "./global-setup.ts",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "375", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 } } },
  ],
});
