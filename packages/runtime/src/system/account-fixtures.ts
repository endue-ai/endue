/**
 * The person's controls at the bottom left for their tests: the account bar mounted over the
 * browser stub, with a command registry that runs what it holds.
 */
import { expect, vi } from "vitest";
import { browserBridge } from "../bridge/browser";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { mountAccountBar } from "./AccountBar";

/** Settings' key, as the keymap would say it on a Mac. */
export const SETTINGS_KEY = "⌘,";

/**
 * The bottom-left controls over the browser stub, with a command registry that runs what it holds.
 * `desk` names how the edges show what they hold and how many notices are unread (issue 1791).
 */
export function setup(name = "Mira", desk: { edges?: string; unread?: number } = {}) {
  const bridge = browserBridge({ now: () => 0 });
  bridge.user = { info: async () => ({ name }) };
  const commands = new Map<string, (args?: unknown) => unknown>();
  const store = new Store(sampleState("en", 0));
  /** What hears the settings and the notices change: a test tells them after it changed `desk`. */
  const heard = {
    settings: [] as Array<(keys: string[]) => void>,
    notices: [] as Array<() => void>,
  };
  const told = {
    settings: (keys: string[]) => heard.settings.forEach((hear) => void hear(keys)),
    notices: () => heard.notices.forEach((hear) => void hear()),
  };
  const ctx = {
    store,
    bridge,
    tr: (key: string) => key,
    keyOf: (command: string) => (command === "desk.settings.open" ? SETTINGS_KEY : undefined),
    eris: { say: vi.fn(), setState: vi.fn() },
    runtime: {
      commands: {
        define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: async (id: string, args?: unknown) => commands.get(id)?.(args),
      },
      ...(desk.edges
        ? {
            settings: {
              get: (key: string) => (key === "desk.shell.edges" ? desk.edges : undefined),
              onChange: (hear: (keys: string[]) => void) => {
                heard.settings.push(hear);
                return () => {};
              },
            },
            notices: {
              unread: () => desk.unread ?? 0,
              onChange: (hear: () => void) => {
                heard.notices.push(hear);
                return () => {};
              },
            },
          }
        : {}),
    },
  } as unknown as ShellCtx;
  // In the document: the focus is a document's.
  const root = document.createElement("div");
  document.body.append(root);
  const unmount = mountAccountBar(root, ctx);
  const profile = () => root.querySelector<HTMLElement>(".account-profile");
  const popover = () => root.querySelector<HTMLElement>(".account-popover");
  const row = (key: string) =>
    root.querySelector<HTMLElement>(`.account-popover [role="menuitem"][data-key="${key}"]`);
  /** The avatar's menu, open and drawn with the person's name. */
  const open = async () => {
    await commands.get("desk.account.open")?.();
    await vi.waitFor(() => expect(popover()?.textContent).toContain(name || "Local user"));
  };
  return { bridge, commands, store, root, unmount, profile, popover, row, open, told };
}
