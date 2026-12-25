import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type ViteDevServer } from "vite";
import { deskWmWasm } from "../../../scripts/desk-wm-wasm.mjs";
import { joinSheets } from "../../ui/src/sheets";
import { bundles } from "./bundles";
import { largePng } from "./perf/large-png.mjs";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const repo = here("../../../");

// What the core serves over desk-app-surface:// in the app, the fixture serves over plain HTTP.
const apps: Record<string, string> = {
  "example.hello-ui": join(repo, "examples/app-hello-ui"),
  "example.hello-answer": join(repo, "examples/app-hello-answer"),
  "test.counter": here("./fixture/apps/test-counter"),
  "test.echo": here("./fixture/apps/test-echo"),
  "test.worker": here("./fixture/apps/test-worker"),
  // Fails to start every time (safe-mode.html, ADR 0061).
  "test.throws": here("./fixture/apps/test-throws"),
  // Stops answering the desk on command (shell.html?hang=1, #39).
  "test.hang": here("./fixture/apps/test-hang"),
  "test.theme": here("./themes/test-theme"),
  // Another provider of role:dock on the edges page (ADR 0104) is the counter under another id.
  "test.dock": here("./fixture/apps/test-counter"),
  // The autoload opener of the desk page is the echo app under another id.
  "test.lazy": here("./fixture/apps/test-echo"),
  // The shell page's terminal (?apps=1) is the counter under the terminal's id.
  "endue.terminal": here("./fixture/apps/test-counter"),
  // The real terminal on its own page (terminal.html), under an id of its own (issue 319).
  "test.terminal": join(repo, "apps/terminal"),
  "desk.palette": join(repo, "apps/palette"),
  "desk.views": join(repo, "apps/views"),
  "desk.universal": join(repo, "apps/universal"),
  "endue.eris": join(repo, "apps/eris"),
  "endue.onboarding": join(repo, "apps/onboarding"),
  "endue.sidebar": join(repo, "apps/sidebar"),
  "endue.toolbar": join(repo, "apps/toolbar"),
  "endue.notes": join(repo, "apps/notes"),
  "endue.image-studio": join(repo, "apps/image-studio"),
  "endue.images": join(repo, "apps/images"),
  "endue.player": join(repo, "apps/player"),
  "endue.explorer": join(repo, "apps/explorer"),
  // The bottom dock is no built-in app (#276): the edges page keeps it as its bottom-edge fixture.
  "endue.dock": join(repo, "e2e/fixtures/built-in/dock"),
  "endue.agents": join(repo, "apps/agents"),
  "endue.local-agents": join(repo, "apps/local-agents"),
  "endue.astronomy": join(repo, "apps/astronomy"),
  "endue.android-emulator": join(repo, "apps/android-emulator"),
  "endue.memory": join(repo, "apps/memory"),
  "endue.routines": join(repo, "apps/routines"),
  "endue.database": join(repo, "apps/database"),
  "endue.git-studio": join(repo, "apps/git-studio"),
  "endue.mail": join(repo, "apps/mail"),
  "endue.social-studio": join(repo, "apps/social-studio"),
  "endue.projects": join(repo, "apps/projects"),
  "endue.docs": join(repo, "apps/docs"),
  "endue.sheets": join(repo, "apps/sheets"),
  "endue.slides": join(repo, "apps/slides"),
  "endue.data": join(repo, "apps/data"),
  "endue.web": join(repo, "apps/web"),
  "endue.archives": join(repo, "apps/archives"),
  "endue.day": join(repo, "apps/day"),
  "endue.formats": join(repo, "apps/formats"),
};
/** The shell page's ?many=<n> windows (#37): the hello-ui page under test.many-1, test.many-2 … */
/** Each fixture app's manifest `imports` by its app label: whose files its surfaces may load. */
let importsByLabel: Map<string, string[]> | undefined;
function importsOf(label: string): string[] {
  importsByLabel ??= new Map(
    Object.entries(apps).map(([id, dir]) => [appLabel(id), manifestImports(dir)]),
  );
  return importsByLabel.get(label) ?? [];
}

function manifestImports(dir: string): string[] {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, "app.json"), "utf8"));
    return Array.isArray(manifest.imports) ? manifest.imports : [];
  } catch {
    return [];
  }
}

const many = (id: string) =>
  /^test\.many-\d+$/.test(id) ? join(repo, "examples/app-hello-ui") : undefined;
const sdk = join(repo, "packages/app-sdk/src/index.ts");
const ui = join(repo, "packages/ui/src/bundle.ts");
const baseSheet = join(repo, "packages/ui/src/base.css");
/** What the app serves under /_desk/ (the SDK, elements and shared sheets), from their sources. */
const desk: Record<string, string> = {
  "/_desk/app-sdk.js": sdk,
  "/_desk/ui.js": ui,
  "/_desk/tokens.css": join(repo, "packages/ui/src/tokens.css"),
  "/_desk/base.css": baseSheet,
};
/**
 * The app's app-frame CSP with this server's origins in place of the app scheme: the shared host
 * and every surface's, as `desk-app-surface:` covers them all in the app.
 */
const csp = readFileSync(join(repo, "crates/desk-web/src/app-csp.txt"), "utf8").trim();
export const appCsp = (port: string) =>
  csp.replaceAll(
    "{sources}",
    `http://127.0.0.1:${port} http://localhost:${port} http://*.localhost:${port}`,
  );

/**
 * What a request's Host names, as the app's scheme reads it (#36): the shared host (127.0.0.1 or
 * localhost, where the fixture pages are), or one surface of an app, `<surface>.<app
 * label>.localhost`, with its app label. Undefined for any other host.
 */
function hostOf(header = ""): { label?: string; port: string } | undefined {
  const [name = "", port = ""] = header.split(":");
  if (name === "127.0.0.1" || name === "localhost") return { port };
  const label = /^[a-z][a-z0-9-]*\.([a-z][a-z0-9-]*)\.localhost$/.exec(name)?.[1];
  return label === undefined ? undefined : { label, port };
}
/**
 * An app id as one host label, as `appLabel` in src/app-origins.ts makes it. A copy, not an
 * import, so the config loads without the runtime's sources; frames.spec.ts fails if the two differ.
 */
const appLabel = (id: string) => id.replaceAll("-", "--").replaceAll(".", "-");
const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  // The terminal's vendored xterm.js and its addons (issue 319).
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  // The database app's SQL parser (ADR 0283), as the app's scheme types it.
  ".wasm": "application/wasm",
  ".desk-theme": "application/json",
};

/**
 * Serve app files, the SDK and @endue-ai/ui as the core does over desk-app-surface:// (the dev page uses
 * it too), app pages under the app's CSP.
 */
export function appFiles() {
  let largeImage: Buffer | undefined;
  return {
    name: "desk-app-files",
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? "/", "http://fixture");
        // Sandboxed frames have an opaque origin; module scripts need CORS.
        res.setHeader("Access-Control-Allow-Origin", "*");
        const source = desk[url.pathname];
        // The large image of the frame-time checks (perf/heavy-open.spec.ts, #38), as fs.url serves it.
        if (url.pathname === "/perf/large.png") {
          largeImage ??= largePng();
          res.setHeader("Content-Type", "image/png");
          res.setHeader("Content-Length", String(largeImage.length));
          res.setHeader("Cache-Control", "no-store");
          res.end(largeImage);
          return;
        }
        // The fixture theme market (?market=1 on the shell page names it https://market.test/).
        const market = /^\/market\/(.+)$/.exec(url.pathname)?.[1];
        // A library app's files are every app's.
        const library = /^\/(endue\.formats)\/(lib\/.+)$/.exec(url.pathname);
        // The SDK reads its catalogs at /<id>/messages/<language>.json, as desk-app-surface:// serves them.
        const match =
          /^\/apps\/([^/]+)\/(.+)$/.exec(url.pathname) ??
          /^\/([^/]+)\/(messages\/[a-z]+\.json)$/.exec(url.pathname) ??
          library;
        if (!source && !match && market === undefined) return next();
        // As the app's scheme does: a host that names no surface is refused, and so is another
        // app's path on a surface's host.
        const host = hostOf(req.headers.host);
        const asked = match?.[1] ?? "";
        const other =
          match &&
          !library &&
          host?.label !== undefined &&
          host.label !== appLabel(asked) &&
          !importsOf(host.label).includes(asked);
        if (!host || other) {
          res.statusCode = 403;
          res.end();
          return;
        }
        if (source?.endsWith(".css")) {
          res.setHeader("Content-Type", "text/css");
          res.setHeader("Cache-Control", "no-store");
          // base.css is served joined with the kit's other sheets, as the build writes it.
          res.end(
            source === baseSheet
              ? joinSheets((name) => readFileSync(join(repo, "packages/ui/src", name), "utf8"))
              : readFileSync(source),
          );
          return;
        }
        if (source) {
          res.statusCode = 302;
          res.setHeader("Location", `/@fs${source.split(sep).join("/")}`);
          res.end();
          return;
        }
        const [, id = "", path = market ?? ""] = match ?? [];
        // The shell page's ?made=1 app: its page as app.save would write it (fixture/made.ts),
        // made from the runtime's sources when it is asked for, so the config loads without them.
        if (id === "local.todo" && path === "index.html") {
          const port = host.port;
          server.ssrLoadModule(here("./fixture/made.ts")).then(({ made }) => {
            res.setHeader("Content-Type", "text/html");
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("Content-Security-Policy", appCsp(port));
            res.end(made().files[0].text);
          }, next);
          return;
        }
        // The shell page's ?together=1 list, and the copy of it a friend sent (fixture/together.ts).
        if ((id === "local.list" || id.startsWith("local.shared-")) && path === "index.html") {
          const port = host.port;
          server.ssrLoadModule(here("./fixture/together.ts")).then(({ list }) => {
            res.setHeader("Content-Type", "text/html");
            res.setHeader("Cache-Control", "no-store");
            res.setHeader("Content-Security-Policy", appCsp(port));
            res.end(list().files[0].text);
          }, next);
          return;
        }
        // The trial pages of app-trial.spec.ts (fixture/trial.ts), sandboxed as the trial's top
        // page is (ADR 0958).
        const trial = /^local\.trial-([a-z]+)$/.exec(id)?.[1];
        if (trial !== undefined && path === "index.html") {
          const port = host.port;
          server
            .ssrLoadModule(here("./fixture/trial.ts"))
            .then(({ trialFixture }) => {
              const page = trialFixture(trial);
              if (page === undefined) {
                res.statusCode = 404;
                res.end();
                return;
              }
              res.setHeader("Content-Type", "text/html");
              res.setHeader("Cache-Control", "no-store");
              res.setHeader("Content-Security-Policy", `${appCsp(port)}; sandbox allow-scripts`);
              res.end(page);
            })
            .catch(next);
          return;
        }
        const base = market === undefined ? (apps[id] ?? many(id)) : here("./themes/market");
        const file = base ? normalize(join(base, path)) : "";
        if (!base || !file.startsWith(base) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-store");
        if (extname(file) === ".html") {
          res.setHeader("Content-Security-Policy", appCsp(host.port));
        }
        res.end(readFileSync(file));
      });
    },
  };
}

/**
 * The window manager the fixture pages and the dev page run (#83), served at /desk-wm.wasm: desk-wm
 * as WebAssembly, built when it is stale as the server starts, since these pages have no compositor.
 */
export function deskWm() {
  return {
    name: "desk-wm-wasm",
    configureServer(server: ViteDevServer) {
      const wasm = deskWmWasm();
      server.middlewares.use((req, res, next) => {
        if (new URL(req.url ?? "/", "http://fixture").pathname !== "/desk-wm.wasm") return next();
        res.setHeader("Content-Type", "application/wasm");
        res.setHeader("Cache-Control", "no-store");
        res.end(readFileSync(wasm));
      });
    },
  };
}

// A fixture page can read an app's own test data, whose modules import `@endue-ai/ui` by the name in an
// app page's import map: here as in vitest.config.ts, its DOM-free part.
const alias = [{ find: /^@endue-ai\/ui$/, replacement: join(repo, "packages/ui/src/index.ts") }];

// Served by hand the pages come as modules, which load again when a file is saved. A test run, which the
// Playwright configs give its port, has each as one script.
const testRun = Boolean(process.env.DESK_E2E_PORT);
const bundled = testRun ? [bundles({ "/_desk/app-sdk.js": sdk, "/_desk/ui.js": ui }, alias)] : [];

export default defineConfig({
  root: here("./fixture"),
  plugins: [...bundled, appFiles(), deskWm()],
  resolve: { alias },
  server: {
    host: "127.0.0.1",
    // Set by the Playwright configs (e2e/port.ts); 4173 when the fixture is served by hand.
    port: Number(process.env.DESK_E2E_PORT ?? 4173),
    strictPort: true,
    cors: { origin: "*" },
    fs: { allow: [repo] },
    // The server starts anew when it hears that this file or one it imports was saved, which on a busy
    // Mac can be minutes later, under the tests: a run watches no file.
    ...(testRun ? { watch: null } : {}),
  },
  // Only the fixture pages: test apps import the SDK through their import map, not node_modules.
  optimizeDeps: { entries: ["*.html"] },
  logLevel: "warn",
});
