// A window that closes while a terminal in it runs a program (ADR 1005), over desk-wm as
// WebAssembly: it goes into the drawer with the program running and a passing notice says so, with
// Bring back and End; nothing is asked in the talk line and nothing ends. End closes it from the
// drawer without it coming back into sight, asking only about what could be saved.
import { describe, expect, it, vi } from "vitest";
import { type Buffer, Buffers } from "../buffers";
import type { NoticeInput } from "../notify";
import { tabsOf } from "../surface/tree";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { raise, settled, windowsOf } from "./actions";
import { AWAY_MS, BRING_BACK, END_AWAY, lastAwayRunning } from "./close-running";
import type { Lang } from "./copy";
import { Store, sampleState } from "./state";
import { closeTab, closeWindow, endAwayWindow, focusTab, newTab } from "./windows";

const epoch = Date.parse("2026-12-25T09:00:00.000Z");
const TERMINAL = "endue.terminal";
const NOTES = "p.notes";

/** The shell over desk-wm with a terminal's window and a notes window, and what the desk said. */
async function desk(lang: Lang = "en") {
  const wm = testWindowManager();
  const store = new Store({ ...sampleState(lang, epoch), drawer: [] });
  wm.connect((published) => takeDesk(store, published));
  const shortcuts = { focused: null as string | null };
  const unmount = vi.fn((id: string) => void wm.edit([{ op: "release", id }]));
  const opened = new Map<string, number>();
  const another = vi.fn((app: string, before?: (key: string) => void) => {
    const n = (opened.get(app) ?? 1) + 1;
    opened.set(app, n);
    const key = `${app}@${n}`;
    before?.(key);
    void wm.edit([{ op: "adopt", id: key, title: key }]);
    return key;
  });
  await wm.edit([
    { op: "adopt", id: TERMINAL, title: lang === "ko" ? "터미널" : "Terminal" },
    { op: "adopt", id: NOTES, title: "Notes" },
  ]);
  const notices: NoticeInput[] = [];
  let clock = epoch + 1000;
  // Every desk the window manager published: a window that ends from the drawer is in none of them.
  const seen: string[][] = [];
  store.watch(
    (s) => [s.wm],
    () => seen.push(windowsOf(store.get()).map((p) => p.id)),
  );
  const buffers = new Buffers();
  // The commands the shell ran, with who it ran each as: closing a buffer as its app asks nothing.
  const ran: Array<{ id: string; args: unknown; caller: string | undefined }> = [];
  const commands = {
    run: async (id: string, args: unknown, caller?: string) => {
      ran.push({ id, args, caller });
      const named = (args as { id?: string } | undefined)?.id;
      if (id === "desk.buffers.close" && named) buffers.remove(named);
      return true;
    },
  };
  const ctx = {
    store,
    wm,
    runtime: {
      commands,
      shortcuts,
      focusSurface: () => {},
      followSurface: () => {},
      uncover() {},
      apps: { unmount, another },
      buffers,
      notify: (input: NoticeInput) => {
        notices.push(input);
        return input;
      },
    } as never,
    bridge: undefined as never,
    now: () => 1000,
    wall: () => clock,
    tr: (key: string) => key,
  };
  /** A session of the terminal's: `work` names its program, absent for a shell that told none. */
  const session = (n: number, modified: boolean, work?: string, instance?: string): Buffer =>
    buffers.add({
      id: `${TERMINAL}:${n}`,
      name: "zsh",
      app: TERMINAL,
      ...(instance ? { instance } : {}),
      modified,
      ...(work ? { work } : {}),
      surface: false,
    });
  const here = () => windowsOf(store.get()).map((p) => p.id);
  const away = () => store.get().drawer.map((d) => [d.placement?.id, d.name]);
  const guard = vi.fn(async (_going: unknown) => true);
  buffers.guard(guard);
  const later = (ms: number) => {
    clock += ms;
  };
  return { ctx, store, buffers, notices, unmount, session, here, away, guard, seen, later, ran };
}

describe("closing a window whose terminal runs a program", () => {
  it("puts it in the drawer with the program running, and says so with two buttons", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    expect(d.here()).not.toContain(TERMINAL);
    expect(d.away()).toEqual([[TERMINAL, "Terminal"]]);
    // Nothing ended and nobody was asked.
    expect(d.unmount).not.toHaveBeenCalled();
    expect(d.guard).not.toHaveBeenCalled();
    expect(d.buffers.get(`${TERMINAL}:1`)?.modified).toBe(true);
    expect(d.notices).toEqual([
      {
        caller: "desk",
        title: "“Terminal” is in the drawer. npm keeps running.",
        actions: [
          { label: "Bring back", command: BRING_BACK, args: { window: TERMINAL } },
          { label: "End", command: END_AWAY, args: { window: TERMINAL } },
        ],
        passes: AWAY_MS,
      },
    ]);
    // Long enough to read and reach a button, and it goes by itself.
    expect(AWAY_MS).toBeGreaterThanOrEqual(6000);
  });

  it("names no program where none was told, or several run", async () => {
    const unnamed = await desk();
    unnamed.session(1, true);
    await closeWindow(unnamed.ctx, TERMINAL);
    expect(unnamed.notices[0]?.title).toBe(
      "“Terminal” is in the drawer. Its programs keep running.",
    );

    const several = await desk();
    several.session(1, true, "npm");
    several.session(2, true, "vim");
    several.session(3, false);
    await closeWindow(several.ctx, TERMINAL);
    expect(several.notices[0]?.title).toBe(
      "“Terminal” is in the drawer. Its programs keep running.",
    );
  });

  it("says it in Korean without a particle to choose after the program's name", async () => {
    const d = await desk("ko");
    d.session(1, true, "node");
    await closeWindow(d.ctx, TERMINAL);
    expect(d.notices[0]?.title).toBe(
      "‘터미널’ 창을 서랍에 넣었어요. node 프로그램은 계속 실행돼요.",
    );
    expect(d.notices[0]?.actions?.map((a) => a.label)).toEqual(["되돌리기", "끝내기"]);
  });

  it("closes a terminal at its prompt as any window, with no notice", async () => {
    const d = await desk();
    d.session(1, false);
    await closeWindow(d.ctx, TERMINAL);
    expect(d.here()).not.toContain(TERMINAL);
    expect(d.away()).toEqual([]);
    expect(d.unmount).toHaveBeenCalledWith(TERMINAL);
    expect(d.notices).toEqual([]);
  });

  it("leaves another window's program out of it", async () => {
    const d = await desk();
    // The program runs in the terminal's second window, which is not the one closing.
    d.session(1, true, "npm", `${TERMINAL}@2`);
    await closeWindow(d.ctx, TERMINAL);
    expect(d.away()).toEqual([]);
    expect(d.unmount).toHaveBeenCalledWith(TERMINAL);
  });

  it("a window that is not on the desktop in front is asked about as before", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    d.guard.mockResolvedValue(false);
    await closeWindow(d.ctx, "nowhere");
    expect(d.away()).toEqual([]);
    expect(d.notices).toEqual([]);
  });

  it("a window's last tab is the window", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await focusTab(d.ctx, TERMINAL);
    await closeTab(d.ctx);
    expect(d.away()).toEqual([[TERMINAL, "Terminal"]]);
    expect(d.guard).not.toHaveBeenCalled();
  });

  it("a tab beside others goes there as a window of its own, and the others stay", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await focusTab(d.ctx, TERMINAL);
    await newTab(d.ctx);
    await settled(d.ctx);
    const window = () => windowsOf(d.store.get()).find((p) => p.id === TERMINAL);
    const tabs = () => tabsOf(window() ?? ({ id: "none" } as never));
    expect(tabs()).toHaveLength(2);
    const first = tabs()[0]?.id;
    await closeTab(d.ctx, TERMINAL, first);
    await settled(d.ctx);
    // The other tab's window is still there, with the one tab that had nothing running.
    expect(tabs().map((t) => t.view)).toEqual([`app:${TERMINAL}@2`]);
    expect(d.guard).not.toHaveBeenCalled();
    expect(d.unmount).not.toHaveBeenCalled();
    const [item] = d.store.get().drawer;
    expect(d.store.get().drawer).toHaveLength(1);
    expect(tabsOf(item?.placement ?? ({ id: "none" } as never)).map((t) => t.view)).toEqual([
      `app:${TERMINAL}`,
    ]);
    expect(d.notices).toHaveLength(1);
    expect(d.notices[0]?.title).toMatch(/is in the drawer\. npm keeps running\.$/);
    // Its buttons name the window it became.
    expect(d.notices[0]?.actions?.map((a) => a.args)).toEqual([
      { window: item?.placement?.id },
      { window: item?.placement?.id },
    ]);
  });

  it("a tab beside others with nothing running closes as before", async () => {
    const d = await desk();
    d.session(1, false);
    await focusTab(d.ctx, TERMINAL);
    await newTab(d.ctx);
    await settled(d.ctx);
    await closeTab(d.ctx);
    expect(d.store.get().drawer).toEqual([]);
    expect(d.unmount).toHaveBeenCalledWith(`${TERMINAL}@2`);
    expect(d.notices).toEqual([]);
  });

  it("closing it again, from the drawer, does nothing more", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    await closeWindow(d.ctx, TERMINAL);
    await closeWindow(d.ctx, TERMINAL);
    expect(d.away()).toEqual([[TERMINAL, "Terminal"]]);
    expect(d.notices).toHaveLength(1);
  });

  it("comes back from the drawer as it was, and goes there again", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    const [item] = d.store.get().drawer;
    await raise(d.ctx, item?.id ?? "");
    expect(d.here()).toContain(TERMINAL);
    expect(d.away()).toEqual([]);
    await closeWindow(d.ctx, TERMINAL);
    expect(d.away()).toEqual([[TERMINAL, "Terminal"]]);
    expect(d.notices).toHaveLength(2);
  });
});

describe("ending a window from the drawer", () => {
  it("ends its programs and closes it, without it coming back into sight", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    d.seen.length = 0;
    await expect(endAwayWindow(d.ctx, TERMINAL)).resolves.toBe(true);
    expect(d.away()).toEqual([]);
    expect(d.here()).not.toContain(TERMINAL);
    expect(d.unmount).toHaveBeenCalledWith(TERMINAL);
    expect(d.seen.flat()).not.toContain(TERMINAL);
    // What could be saved was the guard's to ask; the programs were not: the person said End.
    expect(d.guard).toHaveBeenCalledTimes(1);
    expect(d.guard.mock.calls[0]?.[0]).toMatchObject({ leaving: "close", programs: "end" });
  });

  it("ends each program as its terminal ends a session: a window that only closes would leave it running", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    d.session(2, false);
    d.session(3, true);
    await closeWindow(d.ctx, TERMINAL);
    expect(d.ran).toEqual([]);
    await endAwayWindow(d.ctx, TERMINAL);
    // The two that ran, each closed as the terminal's own decision; the shell at its prompt is left.
    expect(d.ran.every((r) => r.id === "desk.buffers.close" && r.caller === TERMINAL)).toBe(true);
    expect(d.ran.map((r) => (r.args as { id: string }).id).sort()).toEqual([
      `${TERMINAL}:1`,
      `${TERMINAL}:3`,
    ]);
    expect(d.buffers.get(`${TERMINAL}:2`)).toBeDefined();
    expect(d.unmount).toHaveBeenCalledWith(TERMINAL);
  });

  it("ends nothing when the person keeps what is unsaved, or brought the window back", async () => {
    const kept = await desk();
    kept.session(1, true, "npm");
    await closeWindow(kept.ctx, TERMINAL);
    kept.guard.mockResolvedValue(false);
    await endAwayWindow(kept.ctx, TERMINAL);
    expect(kept.ran).toEqual([]);
    expect(kept.buffers.get(`${TERMINAL}:1`)?.modified).toBe(true);
  });

  it("stays in the drawer when the person keeps what is unsaved in it", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    d.guard.mockResolvedValue(false);
    await expect(endAwayWindow(d.ctx, TERMINAL)).resolves.toBe(false);
    expect(d.away()).toEqual([[TERMINAL, "Terminal"]]);
    expect(d.unmount).not.toHaveBeenCalled();
  });

  it("is theirs again when they brought it back while they were asked", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    const [item] = d.store.get().drawer;
    d.guard.mockImplementation(async () => {
      await raise(d.ctx, item?.id ?? "");
      return true;
    });
    await expect(endAwayWindow(d.ctx, TERMINAL)).resolves.toBe(false);
    expect(d.here()).toContain(TERMINAL);
    expect(d.unmount).not.toHaveBeenCalled();
  });

  it("refuses a window that is not in the drawer, in the desk's words", async () => {
    const d = await desk();
    await expect(endAwayWindow(d.ctx, TERMINAL)).rejects.toThrow(
      "That window is not in the drawer",
    );
    await expect(endAwayWindow(d.ctx, "nowhere")).rejects.toThrow(/not in the drawer/);
    const ko = await desk("ko");
    await expect(endAwayWindow(ko.ctx, TERMINAL)).rejects.toThrow("서랍에 없는 창입니다");
  });

  it("twice at once ends it once", async () => {
    const d = await desk();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    const both = await Promise.allSettled([
      endAwayWindow(d.ctx, TERMINAL),
      endAwayWindow(d.ctx, TERMINAL),
    ]);
    expect(both.filter((b) => b.status === "fulfilled" && b.value === true)).toHaveLength(1);
    expect(d.away()).toEqual([]);
  });
});

describe("the window in the drawer that still runs a program", () => {
  it("is the one put there last, and none once its program is over", async () => {
    const d = await desk();
    expect(lastAwayRunning(d.ctx)).toBeUndefined();
    d.session(1, true, "npm");
    await closeWindow(d.ctx, TERMINAL);
    expect(lastAwayRunning(d.ctx)).toBe(TERMINAL);
    // A window put away with nothing running is not it.
    d.later(60_000);
    d.buffers.update(`${TERMINAL}:1`, { modified: false });
    expect(lastAwayRunning(d.ctx)).toBeUndefined();
  });
});
