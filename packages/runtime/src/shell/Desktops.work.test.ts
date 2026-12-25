// @vitest-environment jsdom
// A desktop says the work in it (issue 1774): dots in the place of its 2×2 map while her work or an
// agent's runs there, the warning dot first; its label and its preview say it in words.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { helper, row, task, win } from "../islands/fixtures";
import { emptyView } from "../wm/view";
import type { ShellCtx } from "./context";
import { desktopLabel, mountDesktops } from "./Desktops";
import { emptyState, Store } from "./state";

describe("a desktop says the work in it", () => {
  let root: HTMLDivElement;
  let store: Store;
  let dispose: () => void;
  let ctx: ShellCtx;

  beforeEach(() => {
    vi.useFakeTimers();
    store = new Store(emptyState("en"));
    store.set({
      wm: {
        ...emptyView(),
        here: "1",
        desktops: [
          { id: "1", name: "1" },
          { id: "2", name: "Release" },
        ],
        windows: { "1": [win("notes")], "2": [win("browser"), win("terminal")] },
      },
      desktop: "1",
    });
    root = document.createElement("div");
    document.body.append(root);
    ctx = {
      store,
      tr: (key: string, vars?: Record<string, unknown>) =>
        vars ? `${key} ${JSON.stringify(vars)}` : key,
      keyOf: () => undefined,
      reduced: () => true,
      ticker: { animate: (_ms: number, _ease: unknown, update: (t: number) => void) => update(1) },
      runtime: {
        commands: { run: vi.fn(async () => undefined), list: () => [] },
        keymap: { onChange: () => () => {} },
        notify: vi.fn(),
      },
    } as unknown as ShellCtx;
    dispose = mountDesktops(root, ctx);
  });

  afterEach(() => {
    dispose();
    root.remove();
    vi.useRealTimers();
  });

  const button = (id: string) =>
    root.querySelector<HTMLElement>(`.desktop-button[data-desktop-id="${id}"]`) as HTMLElement;
  const dots = (id: string) =>
    [...button(id).querySelectorAll<HTMLElement>(".desktop-work .work-dot")].map(
      (d) => d.dataset.who,
    );
  /** Her line 1 works in the browser, line 2 waits in the terminal, and Claude Code has work. */
  const work = () =>
    store.set((s) => ({
      islands: { ...s.islands, owned: { browser: { line: 1 }, terminal: { line: 2 } } },
      erisTasks: [
        task(1, [row("browser")], { batches: ["b1"] }),
        task(2, [row("terminal", "needs")], { state: "waiting" }),
      ],
      helpers: [helper("h1")],
    }));

  it("a desktop without work keeps its 2×2 map and its label", () => {
    for (const id of ["1", "2"]) {
      expect(button(id).querySelector(".mini-grid")).not.toBeNull();
      expect(button(id).querySelector(".desktop-work")).toBeNull();
      expect(button(id).classList.contains("has-work")).toBe(false);
    }
    expect(button("2").getAttribute("aria-label")).toBe(
      desktopLabel(ctx, { id: "2", name: "Release" }, 2, false),
    );
  });

  it("shows who works there as dots in the map's place, the warning dot first", () => {
    work();
    expect(dots("2")).toEqual(["you", "eris", "agent"]);
    expect(button("2").classList.contains("has-work")).toBe(true);
    expect(button("2").querySelector(".mini-grid")).toBeNull();
    expect(button("2").querySelector(".desktop-work")?.getAttribute("aria-hidden")).toBe("true");
    // The desktop the work is not in shows what it showed.
    expect(button("1").querySelector(".mini-grid")).not.toBeNull();
    expect(button("1").querySelector(".desktop-work")).toBeNull();
  });

  it("its label says how much is at work and how much waits", () => {
    work();
    const plain = desktopLabel(ctx, { id: "2", name: "Release" }, 2, false);
    const said = `${plain} · taskCount {"n":2} · taskHeadWaiting {"n":1}`;
    expect(button("2").getAttribute("aria-label")).toBe(said);
    expect(button("2").getAttribute("title")).toBe(said);
    expect(button("1").getAttribute("aria-label")).toBe(
      desktopLabel(ctx, { id: "1", name: "1" }, 1, false),
    );
  });

  it("the dots go when the work ends", () => {
    work();
    store.set((s) => ({
      erisTasks: s.erisTasks.map((t) => ({ ...t, state: "done" as const, endedAt: 9 })),
      helpers: s.helpers.map((h) => ({ ...h, state: "done" as const })),
    }));
    expect(button("2").querySelector(".desktop-work")).toBeNull();
    expect(button("2").querySelector(".mini-grid")).not.toBeNull();
  });

  it("the preview names who works there and what waits", () => {
    work();
    button("2").dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(500);
    const peek = root.querySelector<HTMLElement>(".desktop-peek");
    const lines = [...(peek?.querySelectorAll<HTMLElement>(".desktop-peek-work > *") ?? [])];
    expect(lines.map((l) => l.textContent)).toEqual([
      'taskHeadWaiting {"n":1}',
      "Eris",
      "Claude Code",
    ]);
    expect(lines.map((l) => l.querySelector<HTMLElement>(".work-dot")?.dataset.who)).toEqual([
      "you",
      "eris",
      "agent",
    ]);
    // A desktop with no work has no such line.
    button("2").dispatchEvent(new Event("pointerleave"));
    button("1").dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(500);
    expect(root.querySelector(".desktop-peek")).not.toBeNull();
    expect(root.querySelector(".desktop-peek-work")).toBeNull();
  });
});
