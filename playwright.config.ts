import { defineConfig } from "@playwright/test";
const base = process.env.PAGES_BASE || "/";
const baseURL = "http://127.0.0.1:4173" + base;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  workers: 2,
  expect: { timeout: 12000 },
  webServer: {
    env: { PAGES_BASE: base },
    command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: baseURL,
  },
  use: { baseURL, screenshot: "only-on-failure" },
  projects: (["chromium", "webkit"] as const).flatMap((browserName) =>
    [1440, 390].map((width) => ({
      name: browserName + "-" + width,
      use: {
        browserName,
        viewport: { width, height: 900 },
        hasTouch: width === 390,
        isMobile: width === 390,
      },
    })),
  ),
});
