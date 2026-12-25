import { defineConfig } from "@playwright/test";
import { e2eGuard } from "../../scripts/e2e/guard.mjs";
import { chromium, chromiumSetup } from "./e2e/chromium";
import { baseURL, webServer } from "./e2e/port";

const ci = Boolean(process.env.CI);
// Run through `just test-e2e` only: on macOS this refuses a Playwright the runner did not start, and it
// caps the workers everywhere (ADR 0018, ADR 0144).
const guard = e2eGuard();

export default defineConfig({
  testDir: "e2e",
  // Render trees are OS-independent, so one snapshot per test serves every platform.
  snapshotPathTemplate: "{testDir}/__snapshots__/{testFileName}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 2 : 0,
  reporter: ci ? [["github"], ["list"]] : "list",
  ...(guard.workers ? { workers: guard.workers } : {}),
  use: {
    baseURL,
    // A record of every test takes a third of a run's processor time: here a failed one is run again with
    // `--trace on`, and on a runner, where nobody can, the failed ones' are kept (ADR 0938).
    trace: ci ? "retain-on-failure" : "off",
  },
  // The engine the desk ships on every OS (ADR 0140), its own build, headless (ADR 0144).
  projects: [
    {
      name: "chromium",
      use: chromium,
    },
  ],
  globalSetup: chromiumSetup,
  webServer,
});
