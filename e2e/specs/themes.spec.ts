// User themes in the app's data folder (ADR 0058, docs/ko/theme-requirements.md TC-01). The app hands the
// core `<data>/themes/` and watches it, and grants the runtime theme:manage: a theme the runtime saves
// is a folder there, a folder put there by hand is installed, and both are listed by app.list as theme
// apps, not built in, after a relaunch. browser.reloadSession() quits the app and launches it again
// with the same HOME (support/driver.ts). The spec asks the core as the runtime does, through the
// `bridge_call` command, caller `desk`, over the desk's native channel.
import { cpSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { browser, expect } from "@wdio/globals";
import { appData, shellReady } from "../support/desk";

/** Saved through theme.save in the first run. */
const SAVED = "local.e2e-saved";
/** e2e/fixtures/theme-e2e-paper, put in the themes folder by hand. */
const PLACED = "local.e2e-paper";
const FIXTURE = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures/theme-e2e-paper");

type App = { id: string; status: string; builtIn: boolean; manifest?: { kind?: string } };
type Answer = { result?: { apps?: App[]; app?: App }; error?: { message: string } };
/**
 * What the desk puts on the window: its native channel (packages/bridge/src/cef.ts), which answers a
 * call `{ id, cmd, args }` with `{ id, ok }` or `{ id, error }` through `onMessage`.
 */
type Host = {
  __deskNative?: { send(text: string): void; onMessage?: (text: string) => void };
};

/** The user themes folder in the app's data folder under the spec's HOME (support/driver.ts). */
function themesFolder(): string {
  return join(appData(), "themes");
}

/** One bridge call as the runtime: the command the runtime's adapter calls. */
function bridge(method: string, params: Record<string, unknown>): Promise<Answer> {
  return browser.execute(
    async (method: string, params: Record<string, unknown>) => {
      const host = window as unknown as Host;
      const request = { id: 1, method, params };
      const native = host.__deskNative;
      if (!native) throw new Error("the desk's native channel is not here");
      // An id the page's own calls (counted from 1) never reach; its other replies go on to it.
      const id = 2 ** 31 - 7;
      return await new Promise<Answer>((resolve, reject) => {
        const page = native.onMessage;
        native.onMessage = (text) => {
          const reply = JSON.parse(text) as { id?: number; ok?: Answer; error?: string };
          if (reply.id !== id) return page?.(text);
          native.onMessage = page;
          if (reply.error !== undefined) reject(new Error(reply.error));
          else resolve(reply.ok as Answer);
        };
        native.send(JSON.stringify({ id, cmd: "bridge_call", args: { request } }));
      });
    },
    method,
    params,
  );
}

/** The installed app `id` as app.list answers it, or undefined. */
async function listed(id: string): Promise<App | undefined> {
  const answer = await bridge("app.list", { scope: { permission: "app:manage" } });
  if (answer.error) throw new Error(`app.list: ${answer.error.message}`);
  return answer.result?.apps?.find((app) => app.id === id);
}

const asUserTheme = { status: "ready", builtIn: false, manifest: { kind: "theme" } };

describe("themes: user themes in the app's data folder", () => {
  it("a theme the runtime saved and a folder put in themes/ by hand are listed after a relaunch", async () => {
    await shellReady();

    // The runtime holds theme:manage: its save lands in <data>/themes/ and is installed.
    const manifest = {
      id: SAVED,
      name: "E2E Saved",
      version: "1.0.0",
      kind: "theme",
      theme: { light: { colors: { background: "#efe4cf" } } },
    };
    const saved = await bridge("theme.save", { manifest, scope: { permission: "theme:manage" } });
    expect(saved.error).toBeUndefined();
    expect(saved.result?.app).toMatchObject(asUserTheme);
    expect(existsSync(join(themesFolder(), SAVED, "app.json"))).toBe(true);

    // A folder put there by hand while the app runs is installed by the watch.
    cpSync(FIXTURE, join(themesFolder(), PLACED), { recursive: true });
    await browser.waitUntil(async () => (await listed(PLACED)) !== undefined, {
      timeout: 10_000,
      timeoutMsg: `${PLACED} was not installed from the themes folder while the app ran`,
    });

    // Relaunch: both were in the themes folder before the start, and both are listed again.
    await browser.reloadSession();
    await shellReady();
    expect(await listed(SAVED)).toMatchObject(asUserTheme);
    expect(await listed(PLACED)).toMatchObject(asUserTheme);
  });
});
