import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3210);
/** Set E2E_BASE_URL to run the suite against an already running server (e.g. a production build). */
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: external ?? `http://localhost:${PORT}`,
    // Uses the locally installed Google Chrome; run `npx playwright install chromium` and drop `channel` to use the bundled one.
    ...devices["Desktop Chrome"],
    channel: process.env.E2E_CHANNEL ?? "chrome",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  webServer: external
    ? undefined
    : {
        // Starts with an empty Turbopack dev cache: a cache left over from a previous run can put
        // the dev server into a loop of "compiled → full page reload" that breaks the tests.
        command: `node -e "require('node:fs').rmSync('.next/dev/cache/turbopack',{recursive:true,force:true})" && npx tsx server.ts`,
        url: `http://localhost:${PORT}/api/health`,
        timeout: 180_000,
        reuseExistingServer: false,
        env: {
          PORT: String(PORT),
          ROOMORA_URL: `http://localhost:${PORT}`,
          // A fresh embedded database per run.
          PGLITE_DIR: path.join(os.tmpdir(), `roomora-e2e-${Date.now()}`),
          DATABASE_URL: "",
        },
      },
});
