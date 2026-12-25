// The SDK's test host for one app folder, which `endue app test <dir>` runs with vitest:
// the folder is the root, its `tests/*.test.{js,ts}` the tests, in a jsdom page.
// `@endue-ai/app-sdk` and `@endue-ai/app-sdk/testing` resolve to this package, and `@endue-ai/ui`
// to its DOM-free part (`fillRange`, `productText`; no element is defined), so an app anywhere
// imports them as its page does. Caches stay in this checkout, not in the app's folder.
// No module cache on disk: vitest keys it by the lockfile nearest the root, the checkout's for an
// app inside it and none for one outside, so each change of key cleared the folder runs share,
// and a run clearing it while another wrote there failed with ENOTEMPTY (#139). Without it a run
// takes about 0.1 s longer and nothing grows with each new folder tested.
//
//   DESK_APP_DIR=<folder> node node_modules/vitest/vitest.mjs run --config <this file>

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const dir = process.env.DESK_APP_DIR;
if (!dir) throw new Error("DESK_APP_DIR names the app folder to test");
// The folder by its real name: under a Windows 8.3 short name (C:\Users\RUNNER~1\...) the resolver
// sees the test files by another name than the root and cannot load them.
const root = realpathSync.native(dir);

export default defineConfig({
  root,
  cacheDir: here("../../node_modules/.vite/app-test"),
  resolve: {
    alias: [
      { find: /^@endue-ai\/app-sdk\/testing$/, replacement: here("./src/testing/index.ts") },
      { find: "@endue-ai/app-sdk/testing/theme", replacement: here("./src/testing/theme.ts") },
      { find: /^@endue-ai\/app-sdk$/, replacement: here("./src/index.ts") },
      { find: /^@endue-ai\/ui$/, replacement: here("../ui/src/index.ts") },
    ],
  },
  test: {
    include: ["tests/**/*.test.{js,ts}"],
    environment: "jsdom",
    fsModuleCache: false,
  },
});
