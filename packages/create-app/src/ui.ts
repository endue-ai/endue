// The files of a new UI app, in the same layout as examples/app-hello-ui: the page, its
// entry script, the app it mounts (apart from the SDK, so its test can run it) and that test.

import type { AppManifest } from "@endue-ai/bridge";
import { checkSection, devSection, heading } from "./readme";
import type { AppOptions } from "./template";

/** Every file of the UI app's folder, keyed by its path relative to the folder. */
export function renderUi(options: AppOptions): Record<string, string> {
  return {
    "app.json": manifest(options),
    "README.md": readme(options),
    "ui/index.html": indexHtml(options),
    "ui/main.js": MAIN_JS,
    "ui/app.js": APP_JS,
    "ui/style.css": STYLE_CSS,
    "tests/app.test.js": APP_TEST,
  };
}

function manifest({ id, name, description }: AppOptions): string {
  const value: AppManifest = {
    id,
    name,
    version: "0.1.0",
    kind: "ui",
    entry: "ui/index.html",
    ...(description === undefined ? {} : { description }),
    // How its window opens (ADR 0226): on the canvas at this size; `opens: "out"` is the other way.
    surfaces: [{ id: "main", title: name, placement: "center", window: WINDOW }],
    contributes: { commands: [{ id: `${id}.count`, title: `${name}: count` }] },
  };
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** The window the new app asks for: a small page on the canvas. */
const WINDOW = { size: { width: 480, height: 360 }, opens: "canvas" } as const;

function readme(options: AppOptions): string {
  return [
    ...heading(options, "An endue UI app."),
    ...devSection(
      [
        "Save any file here and only this surface reloads, within a second. The count stays, because it",
        `lives in app state rather than in the page. \`endue cmd run ${options.id}.count\` counts too.`,
      ].join("\n"),
    ),
    "## Its window",
    "",
    "`app.json` says how the window opens, under the surface's `window`: `size` is the page the",
    "first time (480 × 360 px here), `minSize` the smallest the person can make it, `resizable:",
    'false` keeps its size, and `opens` is where it opens: `"canvas"`, on the desk, or `"out"`, in',
    "an OS window of its own. The page and its calls are the same in both, and the person moves a",
    'window out and back (the palette\'s "Pop out window", Window > Move to endue); each move loads the page',
    `again, so keep what must stay in app state. \`DESK_APP_WINDOWS=${options.id}\` before the`,
    "command above opens it out without changing the manifest, and `DESK_APP_WINDOWS=off` keeps it",
    "on the canvas.",
    "",
    "## Permissions",
    "",
    "None yet. Declare each one in `app.json` `permissions`, ask for it when you need it",
    '(`bridge.call("perm.request", { permission, reason })`), and say here why the app asks.',
    "",
    "## Files",
    "",
    "| File | Purpose |",
    "| --- | --- |",
    "| `app.json` | The manifest (specs/app v0): id, version, kind `ui`, entry, one surface and its window, one command |",
    "| `ui/index.html` | The entry page; its import map points `@endue-ai/app-sdk` and `@endue-ai/ui` at `/_desk/` |",
    "| `ui/main.js` | `defineUiApp(app)`: connects the app to the desk |",
    "| `ui/app.js` | The app's `mount`: state, a button, a command, a bridge call |",
    "| `ui/style.css` | The page's own layout, on the desk's tokens |",
    "| `tests/app.test.js` | Its test, on the SDK's test host |",
    "",
    ...checkSection(
      [
        "`app test` runs `tests/*.test.js` with vitest on the SDK's test host: a desk in memory that",
        "answers the bridge, in a jsdom page. `ui/app.js` imports nothing from the SDK, so the test",
        "imports it as it is.",
      ].join("\n"),
    ),
  ].join("\n");
}

function indexHtml({ name }: AppOptions): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(name)}</title>
    <!-- endue serves these under /_desk/: the design tokens and the base sheet for app pages, the SDK
         and the elements (docs/design-system.md). The import map lets apps import the two by name. -->
    <link rel="stylesheet" href="/_desk/tokens.css" />
    <link rel="stylesheet" href="/_desk/base.css" />
    <script type="importmap">
      { "imports": { "@endue-ai/app-sdk": "/_desk/app-sdk.js", "@endue-ai/ui": "/_desk/ui.js" } }
    </script>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <h1>${escapeHtml(name)}</h1>
    <p data-testid="bridge">bridge: waiting</p>
    <p>
      <desk-button variant="primary">Count</desk-button>
      <span data-testid="count">0</span>
    </p>
    <script type="module" src="./main.js"></script>
  </body>
</html>
`;
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const MAIN_JS = `// The page's entry: it connects the app to the desk. endue serves the SDK and the elements under
// /_desk/, and the page's import map lets this file import them by name.
import { defineUiApp } from "@endue-ai/app-sdk";
// The elements define themselves on import; the page uses <desk-button>.
import "@endue-ai/ui";
import { app } from "./app.js";

defineUiApp(app);
`;

const APP_JS = `// The app: what it does once the desk mounts it. It imports nothing from the SDK, so its test
// runs it on the SDK's test host. While endue runs this folder as a dev app, saving a file reloads
// only this surface, and the count comes back because it lives in app state, not in the page.
export const app = {
  async mount(ctx) {
    const count = document.querySelector("[data-testid=count]");
    let value = ctx.state.get()?.count ?? 0;
    count.textContent = String(value);
    const add = () => {
      value += 1;
      ctx.state.set({ count: value });
      count.textContent = String(value);
      return value;
    };
    document.querySelector("desk-button").addEventListener("click", add);
    // The command app.json contributes: the palette lists it, and keys and \`endue cmd run\` run it.
    ctx.commands.on(\`\${ctx.appId}.count\`, add);

    // perm.query needs no permission, so this round trip works before you declare any.
    const { grants } = await ctx.bridge.call("perm.query", {});
    document.querySelector("[data-testid=bridge]").textContent =
      \`bridge: ok, \${grants.length} grants\`;
  },
};
`;

const STYLE_CSS = `/* The page's own layout. Colours, type and spacing come from the desk's tokens (/_desk/tokens.css)
   over the base sheet (/_desk/base.css), so the theme in force restyles this page too. */
body {
  padding: var(--desk-space-3);
}

h1 {
  margin: 0 0 var(--desk-space-2);
  font-size: var(--desk-text-base);
}

p {
  margin: var(--desk-space-1) 0;
  color: var(--desk-text-muted);
}
`;

const APP_TEST = `// The app on the SDK's test host: a desk in memory that answers the bridge, no app or browser.
// \`endue app test <this folder>\` runs it with vitest, in a jsdom page.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defineUiApp } from "@endue-ai/app-sdk";
import { createTestHost } from "@endue-ai/app-sdk/testing";
import { expect, it } from "vitest";
import { app } from "../ui/app.js";

// The app's own files, by their path in the folder.
const read = (path) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const manifest = JSON.parse(read("app.json"));

it("counts on a click and on its command, into app state", async () => {
  document.documentElement.innerHTML = read("ui/index.html");
  // A reload: the desk hands the app the state it saved.
  const host = createTestHost({ appId: manifest.id, state: { count: 2 } });
  // The desk registers the commands app.json contributes when it mounts the app.
  for (const { id, title } of manifest.contributes.commands) {
    await host.call("cmd.register", { id, title }, manifest.id);
  }
  await defineUiApp(app, host.transport);
  await host.settle();

  const count = document.querySelector("[data-testid=count]");
  expect(count.textContent).toBe("2");
  document.querySelector("desk-button").click();
  expect(count.textContent).toBe("3");
  expect(await host.invoke(\`\${manifest.id}.count\`)).toBe(4);
  expect(host.state).toEqual({ count: 4 });
  expect(document.querySelector("[data-testid=bridge]").textContent).toBe("bridge: ok, 0 grants");
});
`;
