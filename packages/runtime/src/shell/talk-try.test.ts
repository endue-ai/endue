// @vitest-environment jsdom
// A person's first week: three lines to try over the folded talk line (ADR 0811).
import { afterEach, describe, expect, it } from "vitest";
import type { ShellCtx } from "./context";
import { t } from "./copy";
import { emptyState, Store } from "./state";
import { mountTalkTry, offered, TRY_KEY, triedOf } from "./talk-try";

const DAY = 24 * 60 * 60 * 1000;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

function setup(kept: unknown, now = 10 * DAY) {
  const root = document.createElement("div");
  document.body.append(root);
  const store = new Store(emptyState("ko"));
  const saved: unknown[] = [];
  const said: string[] = [];
  let wall = now;
  const core = {
    call: async (method: string, params: { key: string; value?: unknown }) => {
      expect(params.key).toBe(TRY_KEY);
      if (method === "store.set") saved.push(params.value);
      return method === "store.get" ? { value: kept } : {};
    },
  };
  const ctx = {
    store,
    wall: () => wall,
    tr: (key: Parameters<typeof t>[1]) => t(store.get().lang, key),
  } as unknown as ShellCtx;
  cleanups.push(mountTalkTry(root, ctx, core as never, (text) => said.push(text)));
  const row = () => root.querySelector<HTMLElement>(".talk-try");
  const chips = () => [...root.querySelectorAll<HTMLButtonElement>(".talk-try-chip")];
  const later = (ms: number) => {
    wall += ms;
    window.dispatchEvent(new Event("focus"));
  };
  return { store, saved, said, row, chips, later, settle: () => new Promise((r) => setTimeout(r)) };
}

describe("the week's record", () => {
  it("starts a week when there is none, and keeps only lines it knows", () => {
    expect(triedOf(undefined, 5)).toEqual({ since: 5, used: [], closed: false });
    expect(triedOf({ since: "x" }, 5)).toEqual({ since: 5, used: [], closed: false });
    const kept = { since: 1, used: ["screenshot", "dance", "screenshot"], closed: 1 };
    expect(triedOf(kept, 5)).toEqual({ since: 1, used: ["screenshot"], closed: false });
  });

  it("offers the lines not tried yet, within the week, unless it was closed", () => {
    const week = { since: 0, used: ["abilities" as const], closed: false };
    expect(offered(week, DAY)).toEqual(["screenshot", "quieter"]);
    expect(offered(week, 7 * DAY)).toEqual([]);
    expect(offered({ ...week, closed: true }, DAY)).toEqual([]);
    expect(offered({ ...week, used: ["abilities", "screenshot", "quieter"] }, DAY)).toEqual([]);
    expect(offered(week, -1)).toEqual([]);
  });
});

describe("the row over the talk line", () => {
  it("offers three lines in the desk's language on a new desk, and keeps when the week began", async () => {
    const { row, chips, saved, settle } = setup(undefined);
    await settle();
    expect(row()?.hidden).toBe(false);
    expect(row()?.getAttribute("aria-label")).toBe("Eris에게 해 볼 말");
    expect(chips().map((c) => c.textContent)).toEqual([
      "“뭐 할 수 있어?”",
      "“스크린샷 찍어”",
      "“소리 줄여”",
    ]);
    expect(saved).toEqual([{ since: 10 * DAY, used: [], closed: false }]);
  });

  it("sends a pressed line as typed, and leaves it out from then on", async () => {
    const { chips, said, saved, settle } = setup({ since: 9 * DAY, used: [], closed: false });
    await settle();
    chips()[1]?.click();
    expect(said).toEqual(["스크린샷 찍어"]);
    expect(saved.at(-1)).toEqual({ since: 9 * DAY, used: ["screenshot"], closed: false });
    expect(chips().map((c) => c.dataset.try)).toEqual(["abilities", "quieter"]);
  });

  it("goes for good once closed, and after the week", async () => {
    const closing = setup({ since: 9 * DAY, used: [], closed: false });
    await closing.settle();
    closing.row()?.querySelector<HTMLButtonElement>(".talk-try-close")?.click();
    expect(closing.row()?.hidden).toBe(true);
    expect(closing.saved.at(-1)).toMatchObject({ closed: true });
    const aging = setup({ since: 4 * DAY, used: [], closed: false });
    await aging.settle();
    expect(aging.row()?.hidden).toBe(false);
    aging.later(DAY);
    expect(aging.row()?.hidden).toBe(true);
  });

  it("speaks again when the desk's language changes", async () => {
    const { store, chips, settle } = setup({ since: 9 * DAY, used: ["abilities"], closed: false });
    await settle();
    store.set({ lang: "en" });
    expect(chips().map((c) => c.textContent)).toEqual([
      "“Take a screenshot”",
      "“Turn the volume down”",
    ]);
  });
});
