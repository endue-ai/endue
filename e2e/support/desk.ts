// What the specs share: the desk shell's two layers and its ready state, app frames, and the files
// the app keeps in its data folder under the spec's HOME (support/driver.ts sets it up). The app
// mounts the desk shell (desktop/desk/src/main.ts): `#desk.shell` holds the system layer (profiles,
// desktops, the agent bar) and the mode layer, which holds the runtime (app surfaces on its grid
// and edges, the status line). Selectors follow the runtime e2e (packages/runtime/e2e/shell*.spec.ts).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { dataDir } from "./cef";
import { HOME_VAR, LOG_VAR } from "./driver";
import { inAppPage } from "./pages";

/** What the status line's `data-start` reads and `desk_ready` prints once the bridge answered. */
export const READY = "endue ready · bridge: cef";

/** The shell's layers: the desk's own controls, and what a profile lays out over the runtime. */
export const SYSTEM = '#desk.shell [data-layer="system"]';
export const MODE = '#desk.shell [data-layer="mode"]';

/**
 * An app's surface the desk's page lays out itself, by app id: the runtime's own section
 * (`.desk-surface`) of an overlay or an edge bar. A window's lies in the window's own page (ADR
 * 0201): `expectSurface` looks there too.
 */
export const surface = (app: string) => $(`${MODE} .desk-surface[data-surface="${app}"]`);

/** The shell's drawer button (bottom edge); `aria-expanded` says whether the drawer is open. */
export const drawerButton = () => $(`${MODE} .drawer-button`);

/**
 * Wait until the shell is in: both layers are mounted, the status line has READY (not "endue cannot
 * reach the core ..."), and the agent bar's agents group is no longer busy. The shell clears
 * `aria-busy` when the agent directory was read, which it does after the apps mounted and the saved
 * session was put back; with no brain the directory is offline and the bar shows `.bar-offline`.
 */
export async function shellReady(): Promise<void> {
  await expect($(SYSTEM)).toExist({ wait: 30_000 });
  await expect($(MODE)).toExist();
  await expect($(`${MODE} footer.desk-status`)).toHaveAttribute("data-start", READY, {
    wait: 30_000,
  });
  await expect($(`${SYSTEM} .sidebar .bar-group[aria-busy]`)).toHaveAttribute(
    "aria-busy",
    "false",
    { wait: 30_000 },
  );
}

/**
 * Run `body` inside an app's page, then return to the shell. Each app's page is an off-screen
 * browser of its own (#52, ADR 0160), a DevTools page target here, whose URL names the app; its
 * place lies in its window's own page (ADR 0201), or in the desk's for an overlay or an edge bar.
 */
export function inFrame<T>(app: string, body: () => Promise<T>): Promise<T> {
  return inAppPage(app, body);
}

/**
 * Wait until app `app`'s surface is laid out (`shown`) or not: its place is in the desk's page,
 * whose window lies in a page of its own or not (ADR 0201), as an overlay's or an edge bar's is.
 */
export async function expectSurface(app: string, shown = true): Promise<void> {
  const selector = `#desk.shell .desk-surface[data-surface="${app}"]`;
  await browser.waitUntil(async () => (await $(selector).isExisting()) === shown, {
    timeout: 15_000,
    timeoutMsg: `${app}'s surface is ${shown ? "not" : "still"} laid out`,
  });
}

/**
 * Press a button by its selector in the current frame. Windows overlap, and the canvas map sits over
 * the dock's end at 1280x800:
 * a pointer click can land on what is on top (chromedriver refuses it as intercepted). The element's
 * own click reaches the button wherever it is drawn.
 */
export async function press(selector: string): Promise<void> {
  await $(selector).waitForExist();
  await browser.execute((s: string) => {
    (document.querySelector(s) as HTMLElement | null)?.click();
  }, selector);
}

/** The brains to choose from, in the avatar's popover (ADR 0710). */
export const BRAINS = `${SYSTEM} .account-popover[data-popover="brain"]`;

/** Open the brains from the avatar's menu, as a person does, unless they are open. */
export async function openBrains(): Promise<void> {
  if (await $(BRAINS).isExisting()) return;
  if (!(await $(`${SYSTEM} [data-key="account-brain"]`).isExisting()))
    await press(`${SYSTEM} [data-key="account-profile"]`);
  await press(`${SYSTEM} [data-key="account-brain"]`);
  await $(BRAINS).waitForExist();
}

/** Close the avatar's popover: from the brains, the avatar goes back to its menu, then closes. */
export async function closeBrains(): Promise<void> {
  for (let i = 0; i < 2 && (await $(`${SYSTEM} .account-popover`).isExisting()); i++)
    await press(`${SYSTEM} [data-key="account-profile"]`);
}

/** What the brains say of the brain in force: their title, while they are open. */
export function brainSays(): Promise<string> {
  return browser.execute(
    (s: string) => document.querySelector(`${s} .pop-title`)?.textContent ?? "",
    BRAINS,
  );
}

/**
 * The app whose surface holds the keyboard focus, if any: its place in the desk's page, where
 * it stays while its window lies in a page of its own (ADR 0201).
 */
export function focusedSurface(): Promise<string | null> {
  return browser.execute(
    () => document.activeElement?.closest("[data-surface]")?.getAttribute("data-surface") ?? null,
  );
}

/** What the app printed on stdout (and stderr) so far, line by line. */
export function appLog(): string[] {
  const log = process.env[LOG_VAR];
  if (!log) throw new Error(`${LOG_VAR} is not set: run the specs through just test-app-e2e`);
  return readFileSync(log, "utf8").split("\n");
}

/** The app's data folder under the spec's HOME (desktop/desk/shell/src/paths.rs names it). */
export function appData(): string {
  const home = process.env[HOME_VAR];
  if (!home) throw new Error(`${HOME_VAR} is not set: run the specs through just test-app-e2e`);
  return dataDir(home);
}

/** A JSON file in the app's data folder, or undefined. */
export function dataFile(name: string): unknown {
  const folder = appData();
  try {
    return JSON.parse(readFileSync(join(folder, name), "utf8"));
  } catch {
    return undefined;
  }
}

/** Write a JSON file in the app's data folder, as if the app had left it so. */
export function writeDataFile(name: string, value: unknown): void {
  writeFileSync(join(appData(), name), JSON.stringify(value));
}

/** Poll a data file until `test` holds, so a relaunch never races the app's own saving. */
export async function waitForData(
  name: string,
  test: (value: unknown) => boolean,
  what: string,
): Promise<void> {
  await browser.waitUntil(async () => test(dataFile(name)), {
    timeout: 10_000,
    timeoutMsg: `${name} never held ${what}`,
  });
}
