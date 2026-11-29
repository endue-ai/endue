import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // The library plugins as plugins import them: the desk serves plugins/formats/lib/ at
    // /endue.formats/lib/, and each consumer's page maps @endue-ai/formats/ there (#181);
    // endue.owners the same way (#848).
    alias: [
      {
        find: "@endue-ai/plugin-sdk/testing/theme",
        replacement: fileURLToPath(
          new URL("./packages/plugin-sdk/src/testing/theme.ts", import.meta.url),
        ),
      },
      {
        find: "@endue-ai/ui/elements",
        replacement: fileURLToPath(new URL("./packages/ui/src/elements/index.ts", import.meta.url)),
      },
      {
        find: /^@endue-ai\/formats\//,
        replacement: fileURLToPath(new URL("./plugins/formats/lib/", import.meta.url)),
      },
      {
        find: /^@endue-ai\/owners\//,
        replacement: fileURLToPath(new URL("./plugins/owners/lib/", import.meta.url)),
      },
    ],
  },
  test: {
    // The window manager the runtime's tests run, built as WebAssembly when it is stale (#83).
    globalSetup: ["./scripts/desk-wm-wasm.mjs"],
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/*/src/**/*.test.ts",
      // The CEF shell's page scripts (#134, `web_host/frame_asks.js`).
      "apps/desk/shell/src/**/*.test.ts",
      "plugins/*/tests/**/*.test.ts",
      "examples/*/tests/**/*.test.ts",
      "e2e/perf/lib/*.test.ts",
      "e2e/support/*.test.ts",
    ],
  },
});
