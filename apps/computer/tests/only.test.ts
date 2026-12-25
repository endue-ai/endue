// @vitest-environment jsdom
// One window for Eris alone (ADR 0900) on the Computer page: the person picks from the windows they
// see, the page says which one she is kept to or that it is closed, and lifting it says so. A list
// that did not change is not drawn again under the hand that has it open.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { choices, createOnlyView, named, type Window } from "../ui/only.js";
import { POLL } from "../ui/page.js";
import { mount, StubError, seen } from "./harness";
import { say, sayIn } from "./say";

const window = (id: number, app: string, title?: string, more: Partial<Window> = {}): Window => ({
  id,
  app,
  ...(title === undefined ? {} : { title }),
  bounds: { width: 800, height: 600 },
  layer: 0,
  onScreen: true,
  ...more,
});

describe("the windows to pick from", () => {
  it("are those a person sees and may give her, in front first", () => {
    const all = [
      window(1, "Window Server", undefined, { layer: 25 }),
      window(2, "endue", "Computer", { desk: true }),
      window(3, "Safari", "시작 페이지"),
      window(4, "Dock", undefined, { bounds: { width: 1, height: 1 } }),
      window(5, "Mail", "받은 편지함", { onScreen: false }),
      window(6, "TextEdit"),
    ];
    expect(choices(all, say)).toEqual([
      { id: 3, name: "“시작 페이지” in Safari" },
      { id: 6, name: "TextEdit" },
    ]);
    expect(choices([], say)).toEqual([]);
  });

  it("two that are called alike are told apart, and a blank title is none", () => {
    const all = [
      window(1, "TextEdit", "  "),
      window(2, "TextEdit"),
      window(3, "TextEdit", "Draft"),
      window(4, "TextEdit", "Draft"),
      window(5, "TextEdit", " Draft "),
    ];
    expect(choices(all, say).map((c) => c.name)).toEqual([
      "TextEdit",
      "TextEdit (2)",
      "“Draft” in TextEdit",
      "“Draft” in TextEdit (2)",
      "“Draft” in TextEdit (3)",
    ]);
    expect(named({ app: "메모", title: "회의록" }, sayIn("ko"))).toBe("메모의 ‘회의록’");
  });
});

describe("the page", () => {
  const safari = window(21, "Safari", "Start Page");
  /** The core, as far as this goes: it keeps to a window until that is lifted. */
  function core(windows: Window[] = [safari]) {
    const state = { windows, only: undefined as Window | undefined, asked: [] as unknown[] };
    const handlers = {
      "computer.permissions.status": () => ({
        accessibility: true,
        screenRecording: true,
        stopped: false,
        ...(state.only ? { only: state.only } : {}),
      }),
      "computer.windows": () => ({ displays: [], windows: state.windows }),
      "computer.only": (params: { window?: number }) => {
        state.asked.push(params);
        const found = state.windows.find((w) => w.id === params.window);
        if (params.window !== undefined && !found) throw new StubError("not_found", "no window 9");
        state.only = found;
        return found ? { window: found } : {};
      },
    };
    return { state, handlers: handlers as never };
  }

  it("keeps her to the one picked and lets every window back", async () => {
    const { state, handlers } = core();
    const { app, last, said } = await mount({ handlers });
    expect(last().only).toBeNull();
    await app.page.keepTo(21);
    const control = { permission: "computer:control" };
    expect(state.asked).toEqual([{ window: 21, scope: control }]);
    expect(last().only).toEqual({ id: 21, app: "Safari", title: "Start Page", open: true });
    expect(said.at(-1)).toBe("Eris now sees and uses only “Start Page” in Safari.");
    await app.page.keepTo();
    expect(state.asked.at(-1)).toEqual({ scope: control });
    expect(last().only).toBeNull();
    expect(said.at(-1)).toBe(say("done.everyWindow"));
  });

  it("a window that closed before it was picked is said, and nothing is kept", async () => {
    const { handlers } = core();
    const { app, last, said } = await mount({ handlers });
    await app.page.keepTo(9);
    expect(said.at(-1)).toContain("no window 9");
    expect(last().only).toBeNull();
  });

  it("says the kept window is closed soon after it is, and not when it is only out of sight", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const { state, handlers } = core();
      const { app, last, host } = await mount({ handlers, presence: seen().presence });
      await app.page.keepTo(21);
      const tick = async () => {
        await vi.advanceTimersByTimeAsync(POLL);
        for (let i = 0; i < 4; i++) await host.settle();
      };
      state.windows = [{ ...safari, onScreen: false }];
      await tick();
      expect(last().only?.open).toBe(true);
      state.windows = [];
      await tick();
      expect(last().only).toMatchObject({ app: "Safari", open: false });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the section", () => {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });
  const pick = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const page = (more: object = {}) => ({ state: "ready", only: null, windows: [], ...more });

  it("offers the windows, keeps what is picked while the list stands, and sends it", () => {
    const heard: Array<number | undefined> = [];
    const show = createOnlyView(document, (id) => heard.push(id), say);
    const windows = [window(3, "Safari", "A"), window(4, "Mail", "<b>B</b>")];
    show(page({ windows }));
    const select = pick<HTMLSelectElement>("only-window");
    expect(pick("only").hidden).toBe(false);
    expect(pick("only-lift").hidden).toBe(true);
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "“A” in Safari",
      "“<b>B</b>” in Mail",
    ]);
    select.value = "4";
    const drawn = select.options[1];
    show(page({ windows: windows.map((w) => ({ ...w })) }));
    expect(select.options[1]).toBe(drawn);
    expect(select.value).toBe("4");
    pick<HTMLFormElement>("only-form").dispatchEvent(new Event("submit", { cancelable: true }));
    // A window opened: what was picked stays picked.
    show(page({ windows: [window(5, "Notes", "C"), ...windows] }));
    expect(select.value).toBe("4");
    expect(heard).toEqual([4]);
  });

  it("says which one is kept or that it is closed, and lifts it", () => {
    const heard: Array<number | undefined> = [];
    const show = createOnlyView(document, (id) => heard.push(id), say);
    const only = { id: 3, app: "Safari", title: "A".repeat(300), open: true };
    show(page({ only, windows: [window(3, "Safari", "A")] }));
    expect(pick("only-text").textContent).toBe(say("only.kept", { window: named(only, say) }));
    show(page({ only: { ...only, open: false } }));
    expect(pick("only-text").textContent).toContain("is closed");
    pick("only-lift").click();
    expect(heard).toEqual([undefined]);
    // No window at all: nothing to pick, and saying so.
    const select = pick<HTMLSelectElement>("only-window");
    expect([select.disabled, pick<HTMLButtonElement>("only-choose").disabled]).toEqual([
      true,
      true,
    ]);
    expect(select.options[0]?.textContent).toBe(say("only.none"));
    pick<HTMLFormElement>("only-form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(heard).toEqual([undefined]);
    show(page({ state: "unsupported" }));
    expect(pick("only").hidden).toBe(true);
  });
});
