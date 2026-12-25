// App e2e: WebdriverIO on the desk app, one app process per spec file with a fresh HOME
// (support/driver.ts), several of them side by side off screen. Run it with `just test-app-e2e`;
// Playwright is not involved (ADR 0018).
// The app is the desk's debug build (`just build-shell`), driven by chromedriver attached to its
// remote debugging port (ADR 0144). macOS, Linux (under a display: `xvfb-run` in CI), Windows.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "@wdio/globals";
import { cefBinary, freePort } from "./support/cef";
import { ensureChromedriver } from "./support/chrome-for-testing";
import { compositorEnv } from "./support/compositor";
import {
  attachedTo,
  desksAtOnce,
  ECHO_VAR,
  HEADLESS_VAR,
  keepTry,
  relaunchApp,
  saveData,
  startDriver,
  stopDriver,
} from "./support/driver";
import { composedFrame } from "./support/pixels";
import { spaceGateway } from "./support/space-gateway";
import { TURNS, takeTurn } from "./support/turn";

let gateway: Awaited<ReturnType<typeof spaceGateway>> | undefined;
/** Gives back the turn this worker's spec took. */
let giveBack: (() => Promise<void>) | undefined;

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const results = join(here, "test-results");
/** The app: DESK_APP, else the debug build `just build-shell` writes. */
const app = cefBinary(root);

if (!existsSync(app)) {
  throw new Error(`no app at ${app}: run \`just build-shell\` first, or set DESK_APP`);
}
mkdirSync(results, { recursive: true });

/**
 * The init.yaml in e2e/fixtures each spec starts with: only the launch spec wants the first run, the
 * settings spec starts on values that fail their settings, the Browser's opens on no page (#273), the
 * resident spec starts with the start at login on (#237), and only the feed-question spec's desk asks
 * for the calendar and the mail at its start.
 */
const INIT: Record<string, string> = {
  "launch.spec.ts": "init.yaml",
  "settings.spec.ts": "init-bad-values.yaml",
  "browser.spec.ts": "init-browser.yaml",
  "browser-control.spec.ts": "init-browser.yaml",
  "eris-island.spec.ts": "init-browser.yaml",
  "resident.spec.ts": "init-resident.yaml",
  "feed-question.spec.ts": "init-feed-asks.yaml",
};
const DEFAULT_INIT = "init-no-first-run.yaml";

/**
 * The app's environment a spec adds: persist.spec.ts and keys-follow.spec.ts ask for permissions
 * from e2e.ask, sandbox.spec.ts runs e2e.sandbox's checks in its renderer, the input specs (the
 * editing keys' and the hover titles' too, #156) run with the input and drag fixtures (#56), the
 * native app spec with the native example (#59), the accessibility and popup specs with
 * their own fixtures (#57, #156), the windows out of the canvas with a floating app, or with the
 * switch that opens an app out (#235), and the app specs with the app example, as its manifest
 * says and with every window kept on the canvas (#239).
 */
const ENV: Record<string, Record<string, string>> = {
  "ime.spec.ts": compositorEnv(root),
  "editing.spec.ts": compositorEnv(root),
  "dnd.spec.ts": compositorEnv(root),
  "tooltips.spec.ts": compositorEnv(root),
  "a11y.spec.ts": {
    DESK_DEV_APPS: join(root, "e2e/fixtures/app-e2e-a11y"),
  },
  "persist.spec.ts": {
    DESK_DEV_APPS: [
      join(root, "e2e/fixtures/app-e2e-hello"),
      join(root, "e2e/fixtures/app-e2e-ask"),
    ].join(delimiter),
  },
  "sandbox.spec.ts": { DESK_DEV_APPS: join(root, "e2e/fixtures/app-e2e-sandbox") },
  "keys-follow.spec.ts": { DESK_DEV_APPS: join(root, "e2e/fixtures/app-e2e-ask") },
  "native-app.spec.ts": {
    DESK_DEV_APPS: join(root, "examples/app-native-wgpu"),
  },
  "popups.spec.ts": { DESK_DEV_APPS: join(root, "e2e/fixtures/app-e2e-popup") },
  "windows-out-switch.spec.ts": { DESK_APP_WINDOWS: "e2e.hello" },
  "windows-out.spec.ts": {
    DESK_DEV_APPS: [
      join(root, "e2e/fixtures/app-e2e-hello"),
      join(root, "e2e/fixtures/app-e2e-float"),
    ].join(delimiter),
  },
  "app-opens-out.spec.ts": { DESK_DEV_APPS: join(root, "examples/app-hello-window") },
  // Its turn's held action is approved over the desk's socket (ADR 0434).
  "browser-control.spec.ts": { DESK_SOCKET_ANSWERS: "1" },
  "app-opens-canvas.spec.ts": {
    DESK_DEV_APPS: join(root, "examples/app-hello-window"),
    DESK_APP_WINDOWS: "off",
  },
};

/** The specs whose desk has a brain, examples/brain-echo, which each starts for itself (ADR 0271). */
const ECHO = new Set([
  "browser-control.spec.ts",
  "eris-conversations.spec.ts",
  "eris-delegation-restart.spec.ts",
  "eris-glow.spec.ts",
  "eris-island.spec.ts",
  "eris-work.spec.ts",
]);

/** The specs that write this computer's clipboard: they take turns, those of another run too. */
const CLIPBOARD = new Set(["database-clipboard.spec.ts", "editing.spec.ts"]);

/**
 * `DESK_COMPOSITOR_HEADLESS=1 just test-app-e2e` runs every spec's desk off screen. Such a desk draws
 * its frames, as one in sight does, only while it writes a frame trace (ADR 0208).
 */
const trace = (spec: string): Record<string, string> =>
  process.env[HEADLESS_VAR] ? { DESK_FRAME_TRACE: join(results, `${spec}.frames.jsonl`) } : {};

/** The app's own arguments: the resident spec's desk starts as its login item starts it (#237). */
const ARGS: Record<string, string[]> = { "resident.spec.ts": ["--background"] };

/** What a spec builds before its app starts: the native example's program (#59). */
const BUILD: Record<string, string[]> = {
  "native-app.spec.ts": ["scripts/example.mjs", "build", "app-native-wgpu"],
};

/**
 * Point the session at the desk's main page. The CEF desk has a page per window (the main one, the
 * palette's `?view=palette`), and chromedriver attaches to whichever
 * DevTools lists first, which after a relaunch is often not the main one.
 */
async function toMainPage(): Promise<void> {
  for (const handle of await browser.getWindowHandles()) {
    await browser.switchToWindow(handle);
    if (/^desk-app:\/\/app\/index\.html(?:[?#]|$)/.test(await browser.getUrl())) {
      const url = new URL(await browser.getUrl());
      if (!url.searchParams.has("view")) return;
    }
  }
  throw new Error("the desk's main page is not among the session's windows");
}

/** The spec file this worker runs (wdio starts one worker per spec file). */
let spec = "spec";

const specName = (file: string | undefined) =>
  basename(file?.startsWith("file:") ? fileURLToPath(file) : (file ?? "spec"));
const slug = (title: string) => title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");

/**
 * The session's capabilities: classic WebDriver, because chromedriver attached to a running browser
 * over classic WebDriver leaves its windows alone.
 */
const capabilities: WebdriverIO.Capabilities = {
  browserName: "chrome",
  "wdio:enforceWebDriverClassic": true,
};

export const config: WebdriverIO.Config = {
  runner: "local",
  specs: ["./specs/**/*.spec.ts"],
  maxInstances: desksAtOnce(),
  hostname: "127.0.0.1",
  // Each worker's own driver, whose port startDriver answers, takes this one's place; with none
  // here WebdriverIO would fetch and start a driver itself.
  port: 4444,
  capabilities: [capabilities],
  logLevel: "warn",
  outputDir: results,
  waitforTimeout: 15_000,
  connectionRetryTimeout: 120_000,
  specFileRetries: 1,
  // The recipes manage no display server: CI wraps them in xvfb-run, people bring their own DISPLAY.
  displayServerEnabled: false,
  framework: "mocha",
  reporters: ["spec"],
  mochaOpts: { ui: "bdd", timeout: 60_000 },

  // Once for the workers, which would each download it on a computer that has none.
  async onPrepare() {
    await ensureChromedriver();
  },
  // A test that passes at its second try only is looked into by what its first one left.
  onWorkerEnd(_cid, exitCode, specs, retries) {
    if (exitCode !== 0 && retries > 0) for (const file of specs) keepTry(results, specName(file));
  },
  async beforeSession(_config, caps, specs) {
    spec = specName(specs[0]);
    const build = BUILD[spec];
    if (build) execFileSync(process.execPath, build, { cwd: root, stdio: "inherit" });
    if (CLIPBOARD.has(spec)) giveBack = await takeTurn(TURNS.clipboard);
    let env = ENV[spec];
    if (ECHO.has(spec)) {
      const port = await freePort();
      process.env[ECHO_VAR] = String(port);
      env = { ...env, DESK_ECHO_URL: `http://127.0.0.1:${port}/v0` };
    }
    if (spec === "space-workspace.spec.ts") {
      gateway = await spaceGateway();
      process.env.DESK_E2E_SPACE_MEMBER = gateway.token;
      env = {
        DESK_ENDUE_PLATFORM_URL: gateway.url,
        DESK_ENDUE_AUTH_URL: gateway.url,
        DESK_APP_WINDOWS: "off",
      };
    }
    const extra = await startDriver({
      root,
      results,
      spec,
      init: INIT[spec] ?? DEFAULT_INIT,
      env: { ...trace(spec), ...env },
      args: ARGS[spec],
    });
    Object.assign(caps, extra);
  },
  async before() {
    // The app is this worker's process, not the driver's: a relaunch quits it and starts it again
    // on a port of its own (support/driver.ts), where the new session attaches.
    browser.overwriteCommand("reloadSession", async (reload, asked) => {
      const address = await relaunchApp();
      const requested = (asked ?? browser.requestedCapabilities) as Record<string, unknown>;
      const session = await reload(
        address ? (attachedTo(requested, address) as WebdriverIO.Capabilities) : asked,
      );
      await toMainPage();
      return session;
    });
    await toMainPage();
  },
  async afterTest(test, _context, { passed }) {
    if (passed) return;
    const name = `${spec}-${slug(test.title)}`;
    // The desk's frame: WebDriver's picture is of the page alone, without the windows, and one that
    // a desk out of sight never gives holds up the next tests' commands too (#237).
    const shot = composedFrame().then((png) => writeFileSync(join(results, `${name}.png`), png));
    await Promise.race([shot.catch(() => {}), new Promise((done) => setTimeout(done, 15_000))]);
    saveData(join(results, `${name}-data`));
  },
  async afterSession() {
    try {
      await stopDriver();
    } finally {
      await gateway?.close();
      delete process.env.DESK_E2E_SPACE_MEMBER;
      await giveBack?.();
      giveBack = undefined;
    }
  },
};
