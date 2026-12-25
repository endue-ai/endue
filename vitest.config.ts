import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Match the import maps used by app pages. The desk serves apps/formats/lib/ under
    // /endue.formats/lib/ for @endue-ai/formats/ (#181), and serves endue.owners the same way (#848).
    alias: [
      {
        find: "@endue-ai/app-sdk/testing/theme",
        replacement: fileURLToPath(
          new URL("./packages/app-sdk/src/testing/theme.ts", import.meta.url),
        ),
      },
      // App pages import the SDK by its bare name (`/_desk/app-sdk.js`); their modules do in tests too.
      {
        find: /^@endue-ai\/app-sdk$/,
        replacement: fileURLToPath(new URL("./packages/app-sdk/src/index.ts", import.meta.url)),
      },
      {
        find: "@endue-ai/ui/elements",
        replacement: fileURLToPath(new URL("./packages/ui/src/elements/index.ts", import.meta.url)),
      },
      // An app page's bare `@endue-ai/ui` (`/_desk/ui.js`): in tests its DOM-free part, as the
      // workspace packages resolve it, so no element is defined on import.
      {
        find: /^@endue-ai\/ui$/,
        replacement: fileURLToPath(new URL("./packages/ui/src/index.ts", import.meta.url)),
      },
      {
        find: /^@endue-ai\/formats\//,
        replacement: fileURLToPath(new URL("./apps/formats/lib/", import.meta.url)),
      },
      // The first run imports the Eris app's page modules as `eris/` (apps/onboarding/ui/index.html).
      {
        find: /^eris\//,
        replacement: fileURLToPath(new URL("./apps/eris/ui/", import.meta.url)),
      },
      {
        find: /^@endue-ai\/owners\//,
        replacement: fileURLToPath(new URL("./apps/owners/lib/", import.meta.url)),
      },
    ],
  },
  test: {
    // For a test that hangs: on a busy computer one that runs git took 6 seconds instead of half a one.
    testTimeout: 20_000,
    // The window manager the runtime's tests run, built as WebAssembly when it is stale (#83).
    globalSetup: ["./scripts/desk-wm-wasm.mjs"],
    include: [
      "packages/*/src/**/*.test.ts",
      "desktop/*/src/**/*.test.ts",
      // The CEF shell's page scripts (#134, `web_host/frame_asks.js`).
      "desktop/desk/shell/src/**/*.test.ts",
      "apps/*/tests/**/*.test.ts",
      "examples/*/tests/**/*.test.ts",
      "e2e/perf/lib/*.test.ts",
      "e2e/support/*.test.ts",
    ],
  },
});
