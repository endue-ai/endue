// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAY_TO_ERIS } from "../eris/look";
import type { LocalWindowManager } from "../wm/local";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountComposer, wayOf } from "./Composer";
import type { ShellCtx } from "./context";
import { Store, sampleState } from "./state";
import { AGENT_LINE } from "./talk-address";

/** An agent's window that takes the line. */
const prevent = (e: Event) => e.preventDefault();

/** Any desk snapshot: what the composer sends with every line. */
const DESK = expect.objectContaining({ screen: expect.any(Object), windows: expect.any(Array) });

describe("the talk line", () => {
  let root: HTMLDivElement;
  let input: HTMLInputElement;
  let dispose: () => void;
  let store: Store;
  let wm: LocalWindowManager;
  let ctx: ShellCtx;
  const brainSay = vi.fn();
  const notify = vi.fn();
  const erisSay = vi.fn();
  const commands = vi.fn(() => [] as { id: string; title: string; keywords: string[] }[]);

  beforeEach(() => {
    vi.clearAllMocks();
    brainSay.mockReset().mockResolvedValue({ text: "Hello" });
    commands.mockReset().mockReturnValue([]);
    store = new Store(sampleState("en", 0));
    wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    root = document.createElement("div");
    root.className = "shell";
    document.body.append(root);
    ctx = {
      store,
      wm,
      runtime: {
        commands: { list: commands, has: () => false },
        notify,
        shortcuts: { focused: null },
      },
      bridge: { brain: { say: brainSay } },
      eris: {
        say: erisSay,
        setState: (state: Parameters<ShellCtx["eris"]["setState"]>[0]) =>
          store.set((s) => ({ eris: { ...s.eris, state } })),
      },
      ticker: { animate: () => Promise.resolve() },
      reduced: () => true,
      keyOf: () => undefined,
      tr: (key: string) => `${store.get().lang}:${key}`,
    } as unknown as ShellCtx;
    dispose = mountComposer(root, ctx);
    input = root.querySelector("input") as HTMLInputElement;
  });

  afterEach(() => {
    dispose();
    root.remove();
  });

  function type(text: string) {
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** The talk line goes to directory agent Mira, whose profile floats (ADR 0460). */
  function chooseMira() {
    store.set((s) => ({
      agents: [...s.agents, { id: "mira", name: "Mira", status: "active" } as never],
      talkTo: "agent:mira",
      floats: [{ view: "agent:mira" }],
    }));
  }

  function key(key: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    input.dispatchEvent(event);
    return event;
  }

  for (const source of ["talk line", "describe handoff"] as const) {
    it(`returns to idle and shows one localized notice when the brain fails from the ${source}`, async () => {
      store.set({ lang: "ko" });
      brainSay.mockRejectedValueOnce(new Error("offline"));
      if (source === "talk line") {
        type("hello");
        key("Enter");
      } else {
        document.dispatchEvent(new CustomEvent(SAY_TO_ERIS, { detail: { text: "hello" } }));
      }
      expect(store.get().eris.state).toBe("thinking");
      await vi.waitFor(() => expect(store.get().eris.state).toBe("idle"));
      expect(brainSay).toHaveBeenCalledExactlyOnceWith("hello", expect.any(Function), DESK);
      expect(erisSay).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledOnce();
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ title: expect.stringMatching(/^ko:/) }),
      );
    });
  }

  it("a_line_whose_turn_failed_comes_back_to_the_talk_line", async () => {
    brainSay.mockRejectedValueOnce(new Error("offline"));
    type("plan my week");
    key("Enter");
    expect(input.value).toBe("");
    await vi.waitFor(() => expect(store.get().eris.state).toBe("idle"));
    expect(input.value).toBe("plan my week");
    expect(store.get().composer).toMatchObject({ open: true, text: "plan my week" });
  });

  it("a_turn_that_could_not_finish_offers_to_send_it_again", async () => {
    const fail = vi.fn();
    ctx.eris.fail = fail;
    brainSay.mockResolvedValueOnce({ text: "I could not finish.", reason: "failed" });
    type("plan my week");
    key("Enter");
    await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce());
    const again = fail.mock.calls[0]?.[2] as (() => void) | undefined;
    expect(fail.mock.calls[0]?.slice(0, 2)).toEqual(["I could not finish.", "failed"]);
    expect(again).toBeTypeOf("function");
    // Try again sends the same line once more.
    again?.();
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledTimes(2));
    expect(brainSay.mock.calls[1]?.[0]).toBe("plan my week");
    // A turn the person stopped is not offered again.
    fail.mockClear();
    brainSay.mockResolvedValueOnce({ text: "Stopped.", reason: "stopped" });
    type("next");
    key("Enter");
    await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce());
    expect(fail.mock.calls[0]?.[2]).toBeUndefined();
  });

  for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
    it(`does not send Enter during composition (${JSON.stringify(init)})`, () => {
      type("hello");
      const event = key("Enter", init);
      expect(event.defaultPrevented).toBe(false);
      expect(brainSay).not.toHaveBeenCalled();
      expect(input.value).toBe("hello");
    });

    it(`leaves arrows and Escape to the IME (${JSON.stringify(init)})`, () => {
      commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: ["hello"] }]);
      type("hello");
      for (const name of ["ArrowDown", "ArrowUp", "Escape"]) {
        expect(key(name, init).defaultPrevented).toBe(false);
        expect(store.get().composer).toEqual({ open: true, text: "hello", selected: 0 });
        expect(input.value).toBe("hello");
      }
    });
  }

  it("sends the line on a plain Enter", async () => {
    type("hello");
    expect(key("Enter").defaultPrevented).toBe(true);
    expect(input.value).toBe("");
    // Once desk-wm has answered the snapshot the line goes with.
    await vi.waitFor(() =>
      expect(brainSay).toHaveBeenCalledExactlyOnceWith("hello", expect.any(Function), DESK),
    );
  });

  it("sends the desk the person sees with the line: its screen and its windows (ADR 0109)", async () => {
    await wm.edit([{ op: "adopt", id: "endue.notes", title: "Notes" }]);
    type("what is in here?");
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    const desk = brainSay.mock.calls[0]?.[2];
    expect(desk.screen).toEqual({ w: expect.any(Number), h: expect.any(Number) });
    const notes = desk.windows.find((w: { id: string }) => w.id === "endue.notes");
    expect(notes.panes).toEqual([
      { id: "p1", view: "app:endue.notes", app: "endue.notes", title: "Notes" },
    ]);
  });

  it("keeps the empty talk line open when the Desk window loses focus", () => {
    input.focus();
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    try {
      input.dispatchEvent(new FocusEvent("blur"));
      expect(store.get().composer.open).toBe(true);
    } finally {
      hasFocus.mockRestore();
    }

    const button = document.createElement("button");
    root.append(button);
    button.focus();
    expect(store.get().composer.open).toBe(false);
  });

  it("navigates options with arrows and closes with Escape outside composition", () => {
    commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: ["hello"] }]);
    type("hello");
    expect(key("ArrowDown").defaultPrevented).toBe(true);
    expect(store.get().composer.selected).toBe(1);
    expect(key("ArrowUp").defaultPrevented).toBe(true);
    expect(store.get().composer.selected).toBe(0);
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(store.get().composer.open).toBe(false);
    expect(input.value).toBe("");
  });

  /** The options the list shows, if it shows. */
  const shown = () => {
    const list = root.querySelector<HTMLElement>(".composer-list");
    return list?.hidden ? [] : [...(list?.children ?? [])].map((o) => o.textContent);
  };

  it("a plain line shows no list, and Enter still sends it", async () => {
    // Nothing above the field repeats what Enter does (ADR 0555).
    type("hello there");
    expect(shown()).toEqual([]);
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.getAttribute("aria-activedescendant")).toBe("");
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[0]).toBe("hello there");
    // A command found is a choice: the list shows it, the line's own option last.
    commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: ["hello"] }]);
    type("hello");
    expect(shown()).toEqual(["Hello", "en:sayTo"]);
    expect(input.getAttribute("aria-expanded")).toBe("true");
  });

  it("with an agent chosen, the line's own option names it", () => {
    chooseMira();
    ctx.tr = ((key: string, vars?: Record<string, string>) =>
      vars ? `${key} ${JSON.stringify(vars)}` : key) as ShellCtx["tr"];
    commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: ["hello"] }]);
    type("hello");
    expect(shown()).toEqual(["Hello", 'sayToAgent {"agent":"Mira","x":"hello"}']);
    // A plain line to Mira lists nothing either.
    commands.mockReturnValue([]);
    type("are you there?");
    expect(shown()).toEqual([]);
  });

  it("a_line_goes_to_eris_and_not_to_the_window_in_use", async () => {
    await wm.edit([{ op: "adopt", id: "endue.notes", title: "Notes" }]);
    store.set({ focused: "endue.notes" });
    type("summarise this");
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    // The desk she reads says what is in use, as always; the line names no window (ADR 0460).
    expect(brainSay.mock.calls[0]?.[0]).toBe("summarise this");
    expect(brainSay.mock.calls[0]?.[2]).toEqual(DESK);
    expect(brainSay.mock.calls[0]?.[2].about).toBeUndefined();
  });

  it("a_line_to_an_agent_does_not_reach_brain_say", async () => {
    await wm.edit([{ op: "adopt", id: "agent:mira", title: "Mira" }]);
    chooseMira();
    const heard = vi.fn((e: Event) => e.preventDefault());
    document.addEventListener(AGENT_LINE, heard);
    try {
      type("are you there?");
      key("Enter");
      await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
      const line = heard.mock.calls[0]?.[0] as CustomEvent | undefined;
      expect(line?.detail).toEqual({
        agent: "mira",
        view: "agent:mira",
        text: "are you there?",
      });
      expect(brainSay).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener(AGENT_LINE, heard);
    }
  });

  it("a_line_no_agent_window_takes_stays_in_the_talk_line", async () => {
    chooseMira();
    type("summarize this");
    key("Enter");
    await vi.waitFor(() => expect(notify).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(input.value).toBe("summarize this"));
    expect(store.get().composer).toMatchObject({ open: true, text: "summarize this" });
    // Its window opens, where the person can write to it for now.
    await vi.waitFor(() =>
      expect(
        Object.values(store.get().wm.windows)
          .flat()
          .map((w) => w.id),
      ).toContain("agent:mira"),
    );
  });

  it("a_failed_line_keeps_what_a_sweep_handed_it_and_try_again_sends_it_as_it_was", async () => {
    const context = { label: "Selection", text: "the swept paragraph" };
    store.set((s) => ({ sweep: { ...s.sweep, context } }));
    brainSay.mockRejectedValueOnce(new Error("offline"));
    type("what does this mean");
    key("Enter");
    await vi.waitFor(() => expect(input.value).toBe("what does this mean"));
    expect(brainSay.mock.calls[0]?.[0]).toBe("the swept paragraph\n\nwhat does this mean");
    // The swept material comes back with the line.
    expect(store.get().sweep.context).toEqual(context);

    // Sent again, it fails to finish; Try again sends the same line with the same material.
    const fail = vi.fn();
    ctx.eris.fail = fail;
    input.value = "";
    brainSay.mockResolvedValueOnce({ text: "I could not finish.", reason: "too_many_steps" });
    type("what does this mean");
    key("Enter");
    await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce());
    expect(store.get().sweep.context).toBeNull();
    const again = fail.mock.calls[0]?.[2] as () => void;
    // While another turn runs, Try again starts nothing beside it.
    let finish: (r: unknown) => void = () => {};
    brainSay.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    type("another line");
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledTimes(3));
    again();
    await Promise.resolve();
    expect(brainSay).toHaveBeenCalledTimes(3);
    finish({ text: "Done." });
    await vi.waitFor(() => expect(erisSay).toHaveBeenCalledWith("Done.", undefined));
    again();
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledTimes(4));
    expect(brainSay.mock.calls[3]?.[0]).toBe("the swept paragraph\n\nwhat does this mean");
  });

  it("a_sent_line_flies_to_the_agent_it_goes_to", async () => {
    chooseMira();
    const float = document.createElement("div");
    float.className = "agent-float";
    float.dataset.view = "agent:mira";
    const face = document.createElement("span");
    face.className = "agent-float-anchor";
    const rect = { left: 100, top: 200, width: 44, height: 44, right: 144, bottom: 244 };
    face.getBoundingClientRect = () => ({ ...rect, x: 100, y: 200, toJSON: () => rect });
    face.getClientRects = () => [rect] as unknown as DOMRectList;
    float.append(face);
    root.append(float);
    document.addEventListener(AGENT_LINE, prevent);
    try {
      type("hello");
      key("Enter");
      // The line fades where it stands; a trail in the star's colour leaves for the agent's face.
      expect(root.querySelector(".absorb")).not.toBeNull();
      expect(root.querySelectorAll('.trail[data-tone="star"]')).toHaveLength(1);
      expect(wayOf(root, "agent:mira", { x: 0, y: 0 })(1)).toEqual({ x: 122, y: 222 });
    } finally {
      document.removeEventListener(AGENT_LINE, prevent);
    }
  });

  it("with_no_address_it_flies_to_eris", async () => {
    const body = document.createElement("div");
    body.className = "eris-body";
    const rect = { left: 600, top: 80, width: 40, height: 40, right: 640, bottom: 120 };
    body.getBoundingClientRect = () => ({ ...rect, x: 600, y: 80, toJSON: () => rect });
    root.append(body);
    type("hello");
    key("Enter");
    expect(root.querySelectorAll(".trail")).toHaveLength(1);
    expect(wayOf(root, undefined, { x: 0, y: 0 })(1)).toEqual({ x: 620, y: 100 });
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
  });
});
