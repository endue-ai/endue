// @vitest-environment jsdom
// Names on the desk's edges for a new desk's first week (ADR 0817): the week begins with the
// desk, is kept in its store, and ends by itself; the setting shows them always, or never.
import { afterEach, describe, expect, it } from "vitest";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import type { ShellCtx } from "./context";
import {
  mountNames,
  NAME_DAYS,
  NAMES,
  NAMES_KEY,
  namesOf,
  namesShown,
  sinceOf,
  withName,
} from "./names";

const DAY = 24 * 60 * 60 * 1000;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
});

function setup(kept: unknown, now = 100 * DAY) {
  const root = document.createElement("div");
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const saved: unknown[] = [];
  let wall = now;
  const timers: { at: number; fn: () => void; gone: boolean }[] = [];
  const core = {
    call: async (method: string, params: { key: string; value?: unknown }) => {
      expect(params.key).toBe(NAMES_KEY);
      if (method === "store.set") saved.push(params.value);
      return method === "store.get" ? { value: kept } : {};
    },
  };
  const ctx = {
    runtime: { settings },
    wall: () => wall,
    ticker: {
      after: (ms: number, fn: () => void) => {
        const timer = { at: wall + ms, fn, gone: false };
        timers.push(timer);
        return () => {
          timer.gone = true;
        };
      },
    },
  } as unknown as ShellCtx;
  cleanups.push(mountNames(root, ctx, core as never));
  /** Let the clock run `ms`, firing what came due. */
  const later = (ms: number) => {
    wall += ms;
    for (const timer of timers.splice(0))
      if (timer.gone) continue;
      else if (timer.at <= wall) timer.fn();
      else timers.push(timer);
  };
  return { root, settings, saved, later, settle: () => new Promise((r) => setTimeout(r)) };
}

describe("when the names show", () => {
  it("for the first seven days by default, or always, or never", () => {
    expect(namesOf(undefined)).toBe("week");
    expect(namesShown("week", 0, DAY)).toBe(true);
    expect(namesShown("week", 0, NAME_DAYS * DAY - 1)).toBe(true);
    expect(namesShown("week", 0, NAME_DAYS * DAY)).toBe(false);
    // Before the store says when the week began, and with a clock set back, they wait.
    expect(namesShown("week", undefined, DAY)).toBe(false);
    expect(namesShown("week", DAY, 0)).toBe(false);
    expect(namesShown("always", undefined, 0)).toBe(true);
    expect(namesShown("off", 0, DAY)).toBe(false);
  });

  it("reads only a number the store kept", () => {
    expect(sinceOf({ since: 5 })).toBe(5);
    expect(sinceOf({ since: "5" })).toBeUndefined();
    expect(sinceOf(null)).toBeUndefined();
    expect(sinceOf(undefined)).toBeUndefined();
  });

  it("puts a word after a button, hidden from screen readers, which name the button already", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Search");
    expect(withName(button, undefined)).toBe(button);
    const [same, word] = withName(button, "Search") as [HTMLElement, HTMLElement];
    expect(same).toBe(button);
    expect(word.className).toBe("bar-name");
    expect(word.getAttribute("aria-hidden")).toBe("true");
    expect(word.textContent).toBe("Search");
  });
});

describe("the shell's root", () => {
  it("begins the week on a new desk, keeps when, and shows the names till it ends", async () => {
    const { root, saved, later, settle } = setup(undefined);
    expect(root.dataset.names).toBe("off");
    await settle();
    expect(saved).toEqual([{ since: 100 * DAY }]);
    expect(root.dataset.names).toBe("on");
    later(NAME_DAYS * DAY - 1);
    expect(root.dataset.names).toBe("on");
    later(1);
    expect(root.dataset.names).toBe("off");
  });

  it("goes on with the week the store kept, and keeps nothing new", async () => {
    const { root, saved, settle } = setup({ since: 97 * DAY });
    await settle();
    expect(saved).toEqual([]);
    expect(root.dataset.names).toBe("on");
    const after = setup({ since: 90 * DAY });
    await after.settle();
    expect(after.root.dataset.names).toBe("off");
  });

  it("follows the setting: always, off, and the week again", async () => {
    const { root, settings, settle } = setup({ since: 50 * DAY });
    await settle();
    expect(root.dataset.names).toBe("off");
    settings.set(NAMES, "always");
    expect(root.dataset.names).toBe("on");
    settings.set(NAMES, "off");
    expect(root.dataset.names).toBe("off");
    settings.set(NAMES, "week");
    expect(root.dataset.names).toBe("off");
  });
});
