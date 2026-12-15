// @vitest-environment jsdom
// What is being done in a window, in its title bar (ADR 0760): who works there, what they do, at
// which step, quietly on the window the person is using, and nothing once the thread has left.
import { beforeEach, describe, expect, it } from "vitest";
import { emptyState, Store } from "../shell/state";
import type { ErisTask } from "./tasks";
import type { PlacedThread } from "./threads";
import { mountWindowTag, tagOf } from "./window-tag";

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:endue.mail",
  task: 1,
  place: "app:endue.mail",
  kind: "app",
  name: "Mail",
  provider: "endue.mail",
  colour: "gold",
  phase: "on",
  since: 0,
  level: 1,
  calls: 1,
  lead: true,
  windows: ["w1"],
  ...more,
});

const task: ErisTask = {
  key: 1,
  n: 1,
  line: "Get ready for tomorrow",
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: 1,
  steps: [],
  plan: { total: 4, done: 1 },
};

const region = (kind: "read" | "write") => ({ x: 0, y: 0, width: 10, height: 10, kind });

describe("the tag in a window's title bar", () => {
  let store: Store;
  const at = (threads: PlacedThread[], more: object = {}) => {
    store.set({ erisThreads: threads, erisTasks: [task], ...more });
    return tagOf(store.get(), "w1");
  };

  beforeEach(() => {
    const s = emptyState("en");
    const w1 = { id: "w1", app: "endue.mail", x: 0, y: 0, w: 9, h: 9, pinned: false };
    store = new Store({ ...s, wm: { ...s.wm, windows: { [s.wm.here]: [w1] } } });
  });

  it("says who works there, what they do and which step of her plan she is at", () => {
    expect(at([thread()])).toEqual({ text: "Eris · working 2/4", tone: "gold" });
    expect(at([thread({ focus: { regions: [region("read")] } })])?.text).toBe("Eris · reading 2/4");
    expect(at([thread({ focus: { regions: [region("read"), region("write")] } })])?.text).toBe(
      "Eris · writing 2/4",
    );
    const agent = thread({
      id: "1:handed:b1",
      kind: "handed",
      name: "Claude Code",
      colour: "blue",
    });
    expect(at([agent])).toEqual({ text: "Claude Code · working 2/4", tone: "blue" });
    // An agent says its last step (JN-02).
    expect(at([{ ...agent, gist: "Editing a.ts" }])?.text).toBe("Claude Code · Editing a.ts 2/4");
  });

  it("an agent program's thread tags the Git and terminal windows on its folder too (JN-06)", () => {
    const agent = thread({
      id: "1:handed:b1",
      kind: "handed",
      name: "Codex",
      colour: "blue",
      windows: ["local:codex"],
      looks: ["w1"],
      gist: "Running pnpm test",
    });
    expect(at([agent])).toEqual({ text: "Codex · Running pnpm test 2/4", tone: "blue" });
  });

  it("says she waits for the person, or that it failed, before anything else at the window", () => {
    const waiting = thread({
      id: "2:app:endue.mail",
      phase: "waiting",
      colour: "amber",
      lead: false,
    });
    expect(at([thread(), waiting])).toEqual({ text: "Eris · waiting for you", tone: "amber" });
    expect(at([thread({ phase: "cut", colour: "red" })])).toEqual({
      text: "Eris · failed",
      tone: "red",
    });
  });

  it("on the window the person is using, says she works quietly", () => {
    expect(at([thread()], { focused: "w1" })).toEqual({
      text: "Eris · working quietly 2/4",
      tone: "quiet",
    });
  });

  it("shows nothing once the thread is done with there, runs back, or ends elsewhere", () => {
    expect(at([thread({ phase: "faded" })])).toBeUndefined();
    expect(at([thread({ phase: "back" })])).toBeUndefined();
    expect(at([thread({ windows: ["w2"] })])).toBeUndefined();
    expect(at([])).toBeUndefined();
  });

  it("sits in the bar before its tools while there is one, and is gone when there is none", () => {
    const bar = document.createElement("header");
    bar.innerHTML = '<span class="surface-heading"></span><span class="surface-tools"></span>';
    const end = mountWindowTag({ store }, bar, () => "w1");
    const tag = () => bar.querySelector<HTMLElement>(".eris-window-tag");
    expect(tag()).toBeNull();
    store.set({ erisThreads: [thread()], erisTasks: [task] });
    expect(tag()?.nextElementSibling?.className).toBe("surface-tools");
    expect(tag()?.textContent).toBe("Eris · working 2/4");
    expect(tag()?.dataset.tone).toBe("gold");
    store.set({ erisThreads: [] });
    expect(tag()).toBeNull();
    store.set({ erisThreads: [thread({ phase: "waiting", colour: "amber" })] });
    expect(tag()?.dataset.tone).toBe("amber");
    end();
    expect(tag()).toBeNull();
  });
});
