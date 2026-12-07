import { defineConfig, devices } from "@playwright/test";
const live = process.env.BASE_URL;
export default defineConfig({
  testDir: "e2e", workers: 2, timeout: 120000, retries: 0, reporter: "line",
  use: { baseURL: live ?? "http://127.0.0.1:3924", trace: "retain-on-failure", launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal"] : [] } },
  webServer: live ? undefined : { command: "node scripts/serve.mjs", url: "http://127.0.0.1:3924", reuseExistingServer: true },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
});
