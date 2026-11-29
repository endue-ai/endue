import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // The library apps as apps import them: the desk serves apps/formats/lib/ at
    // /endue.formats/lib/, and each consumer's page maps @endue-ai/formats/ there (#181);
    // endue.owners the same way (#848).
    alias: [
      {
        find: "@endue-ai/app-sdk/testing/theme",
        replacement: fileURLToPath(
          new URL("./packages/app-sdk/src/testing/theme.ts", import.meta.url),
        ),
      },
      {
        find: "@endue-ai/ui/elements",
        replacement: fileURLToPath(new URL("./packages/ui/src/elements/index.ts", import.meta.url)),
      },
      {
        find: /^@endue-ai\/formats\//,
        replacement: fileURLToPath(new URL("./apps/formats/lib/", import.meta.url)),
      },
      {
        find: /^@endue-ai\/owners\//,
        replacement: fileURLToPath(new URL("./apps/owners/lib/", import.meta.url)),
      },
    ],
  },
  test: {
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
