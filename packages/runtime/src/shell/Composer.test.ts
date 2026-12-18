// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asksFor } from "../eris/asks";
import { SAY_TO_ERIS } from "../eris/look";
import type { LocalWindowManager } from "../wm/local";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { windowShowing } from "./agent-ref";
import { mountComposer, wayOf } from "./Composer";
import type { ShellCtx } from "./context";
import { Store, sampleState } from "./state";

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
  const run = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    brainSay.mockReset().mockResolvedValue({ text: "Hello" });
    commands.mockReset().mockReturnValue([]);
    run.mockReset().mockResolvedValue(undefined);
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
        commands: { list: commands, has: () => false, define: () => () => {}, run },
        settings: { get: (_key: string, fallback: unknown) => fallback },
        notify,
        shortcuts: { focused: null },
      },
      bridge: { brain: { say: brainSay } },
      eris: {
        say: erisSay,
        setState: (state: Parameters<ShellCtx["eris"]["setState"]>[0]) =>
          store.set((s) => ({ eris: { ...s.eris, state } })),
      },
      ticker: { animate: () => Promise.resolve(), now: () => 0 },
      reduced: () => true,
      wall: () => 0,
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

  /** The talk line goes to local agent Claude Code, whose profile floats (ADR 0460). */
  function chooseClaude() {
    store.set({
      localAgents: [{ id: "claude", name: "Claude Code" } as never],
      talkTo: "local:claude",
      floats: [{ view: "local:claude" }],
    });
  }

  /** Directory agent Mira is called up: its profile floats, but the line cannot go to it. */
  function callMira() {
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

  /** The options the list shows, if it shows, by what each says. */
  const shown = () => {
    const list = root.querySelector<HTMLElement>(".composer-list");
    return list?.hidden
      ? []
      : [...(list?.children ?? [])].map((o) => o.querySelector(".composer-label")?.textContent);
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
    chooseClaude();
    ctx.tr = ((key: string, vars?: Record<string, string>) =>
      vars ? `${key} ${JSON.stringify(vars)}` : key) as ShellCtx["tr"];
    commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: ["hello"] }]);
    type("hello");
    expect(shown()).toEqual(["Hello", 'sayToAgent {"agent":"Claude Code","x":"hello"}']);
    // A plain line to Claude Code lists nothing either.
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
    chooseClaude();
    type("are you there?");
    key("Enter");
    await vi.waitFor(() =>
      expect(run).toHaveBeenCalledWith("desk.agents.ask", {
        agent: "claude",
        prompt: "are you there?",
      }),
    );
    expect(brainSay).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    // Sent straight away: no window opens for it, and its face keeps the line (ADR 0775).
    expect(windowShowing(store.get(), "local:claude")).toBeUndefined();
    expect(store.get().agentSends).toMatchObject([
      { view: "local:claude", line: "are you there?" },
    ]);
    // Sent, the line is empty and folded.
    expect(input.value).toBe("");
    expect(store.get().composer).toMatchObject({ open: false, text: "" });
  });

  it("an_agent_that_cannot_take_a_line_is_no_address_and_the_line_goes_to_eris", async () => {
    // An agent of the directory is written to in its window (ADR 0729): called up, it floats, but
    // the line still goes to Eris, and nothing comes back to the field.
    callMira();
    type("summarize this");
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[0]).toBe("summarize this");
    expect(run).not.toHaveBeenCalledWith("desk.agents.ask", expect.anything());
    expect(notify).not.toHaveBeenCalled();
    expect(input.value).toBe("");
    expect(store.get().composer).toMatchObject({ open: false, text: "" });
  });

  const labels = () =>
    [...root.querySelectorAll(".composer-list:not([hidden]) .composer-label")].map(
      (o) => o.textContent,
    );

  it("at_lists_who_the_line_goes_to_and_a_pick_leaves_the_line_open_and_empty", () => {
    store.set((s) => ({
      localAgents: [{ id: "claude", name: "Claude Code" } as never],
      agents: [...s.agents, { id: "mira", name: "Mira", status: "active" } as never],
      spaceAgents: [...s.spaceAgents, "mira"],
    }));
    type("@");
    // Eris first, then the agents the desk lists, then her helpers.
    expect(labels()[0]).toBe("en:erisLabel");
    expect(labels()).toContain("Claude Code");
    expect(labels()).toContain("Mira");
    // The words after the @ narrow it.
    type("@clau");
    expect(labels()).toEqual(["Claude Code"]);
    key("Enter");
    expect(store.get()).toMatchObject({
      talkTo: "local:claude",
      floats: [{ view: "local:claude" }],
    });
    // The line stays open, empty, with the caret in it, for what to say.
    expect(input.value).toBe("");
    expect(store.get().composer).toMatchObject({ open: true, text: "" });
    expect(document.activeElement).toBe(input);
    // Eris's row sends the line to her again.
    type("@eris");
    key("Enter");
    expect(store.get().talkTo).toBeNull();
  });

  it("an_agent_that_cannot_take_a_line_says_so_in_its_row_and_a_pick_opens_its_window", async () => {
    store.set((s) => ({
      agents: [...s.agents, { id: "mira", name: "Mira", status: "active" } as never],
      spaceAgents: [...s.spaceAgents, "mira"],
    }));
    type("@mira");
    expect(labels()).toEqual(["Mira"]);
    expect(root.querySelector(".composer-detail")?.textContent).toBe("en:talkInWindow");
    key("Enter");
    // Its window opens, where the person writes to it; the line does not go there.
    await vi.waitFor(() =>
      expect(
        Object.values(store.get().wm.windows)
          .flat()
          .map((w) => w.id),
      ).toContain("agent:mira"),
    );
    expect(store.get().talkTo).toBeNull();
    expect(store.get().composer.open).toBe(false);
  });

  it("a_line_that_starts_with_at_and_names_nobody_is_a_plain_line", async () => {
    type("@nobody at all");
    expect(shown()).toEqual([]);
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[0]).toBe("@nobody at all");
  });

  it("send_shows_once_the_field_holds_words_and_does_what_enter_does", async () => {
    const send = root.querySelector(".composer-send") as HTMLButtonElement;
    expect(send.hidden).toBe(true);
    type("   ");
    expect(send.hidden).toBe(true);
    type("hello");
    expect(send.hidden).toBe(false);
    send.click();
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[0]).toBe("hello");
    expect(input.value).toBe("");
    expect(send.hidden).toBe(true);
  });

  const chosen = () => root.querySelector(".composer-option.is-selected");

  it("what_holds_the_words_whole_stands_over_the_lines_own_option_and_the_rest_under_it", async () => {
    commands.mockReturnValue([
      { id: "hello", title: "Hello", keywords: [] },
      { id: "hide", title: "Hide every line", keywords: [] },
    ]);
    type("hel");
    // The first row is what Enter does, and says so (ADR 0732).
    expect(shown()).toEqual(["Hello", "en:sayTo", "Hide every line"]);
    expect(chosen()?.querySelector(".composer-does")?.textContent).toBe("↵en:findRun");
    key("Enter");
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith("hello", undefined));
    expect(brainSay).not.toHaveBeenCalled();
    // Nothing whole: the line itself is first, and Enter sends it.
    commands.mockReturnValue([{ id: "hide", title: "Hide every line", keywords: [] }]);
    type("hel");
    expect(shown()).toEqual(["en:sayTo", "Hide every line"]);
    key("Enter");
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
  });

  it("a_row_the_arrows_chose_stays_the_chosen_one_while_rows_arrive", () => {
    commands.mockReturnValue([
      { id: "hello", title: "Hello", keywords: [] },
      { id: "hide", title: "Hide every line", keywords: [] },
    ]);
    type("hel");
    key("ArrowDown");
    key("ArrowDown");
    expect(chosen()?.querySelector(".composer-label")?.textContent).toBe("Hide every line");
    // Another command registers meanwhile: the list is drawn again, the choice is where it was.
    commands.mockReturnValue([
      { id: "hello", title: "Hello", keywords: [] },
      { id: "help", title: "Help", keywords: [] },
      { id: "hide", title: "Hide every line", keywords: [] },
    ]);
    store.set({ lang: "ko" });
    expect(shown()).toEqual(["Help", "Hello", "ko:sayTo", "Hide every line"]);
    expect(chosen()?.querySelector(".composer-label")?.textContent).toBe("Hide every line");
    // The arrows go round the ends.
    key("ArrowDown");
    expect(chosen()?.querySelector(".composer-label")?.textContent).toBe("Help");
  });

  it("mod_enter_on_a_window_hands_it_to_eris_with_the_next_line_and_leaves_the_line_open", async () => {
    await wm.edit([{ op: "adopt", id: "endue.notes", title: "Notes" }]);
    type("notes");
    expect(shown()).toEqual(["Notes", "en:sayTo"]);
    // The chosen row says both keys.
    expect([...(chosen()?.querySelectorAll(".composer-does") ?? [])]).toHaveLength(2);
    key("Enter", { metaKey: true });
    expect(store.get().sweep.context?.label).toBe("Notes");
    expect(run).not.toHaveBeenCalledWith("desk.windows.focus", expect.anything());
    expect(input.value).toBe("");
    expect(store.get().composer).toMatchObject({ open: true, text: "" });
    expect(document.activeElement).toBe(input);
    // Enter alone goes to the window.
    type("notes");
    key("Enter");
    await vi.waitFor(() =>
      expect(run).toHaveBeenCalledWith("desk.windows.focus", { window: "endue.notes" }),
    );
  });

  it("the_empty_line_lists_what_was_run_from_here_last_and_chooses_none_until_an_arrow_does", async () => {
    dispose();
    commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: [] }]);
    const call = vi.fn(async (method: string) =>
      method === "store.get" ? { value: ["command:hello", "command:gone"] } : {},
    );
    dispose = mountComposer(root, ctx, undefined, { call } as never);
    input = root.querySelector("input") as HTMLInputElement;
    input.focus();
    await vi.waitFor(() => expect(shown()).toEqual(["Hello"]));
    expect(chosen()).toBeNull();
    expect(input.getAttribute("aria-activedescendant")).toBe("");
    // Enter on the empty line runs nothing.
    key("Enter");
    expect(run).not.toHaveBeenCalledWith("hello", undefined);
    expect(store.get().composer.open).toBe(true);
    key("ArrowDown");
    expect(chosen()?.querySelector(".composer-label")?.textContent).toBe("Hello");
    key("Enter");
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith("hello", undefined));
    // Run from here, it is kept as the latest.
    expect(call).toHaveBeenCalledWith("store.set", {
      key: "talk.history",
      value: ["command:hello", "command:gone"],
    });
  });

  it("while_her_question_waits_the_line_is_its_answer_and_lists_nothing", async () => {
    commands.mockReturnValue([{ id: "yes", title: "Yes to all", keywords: [] }]);
    type("yes");
    expect(shown()).toEqual(["Yes to all", "en:sayTo"]);
    // Her question in front (ADR 0725): a word of the answer finds nothing to run in its place.
    const asks = asksFor(store);
    asks.add({ id: "approval:a1", kind: "approval", line: "May I?", tier: 2, yes: () => {} });
    asks.put(asks.list()[0] as never);
    type("yes ");
    expect(shown()).toEqual([]);
    key("Enter");
    expect(run).not.toHaveBeenCalledWith("yes", undefined);
  });

  it("the_composer_says_when_its_list_shows", () => {
    const composer = root.querySelector(".composer") as HTMLElement;
    expect(composer.hasAttribute("data-listed")).toBe(false);
    commands.mockReturnValue([{ id: "hello", title: "Hello", keywords: ["hello"] }]);
    type("hello");
    expect(composer.hasAttribute("data-listed")).toBe(true);
    commands.mockReturnValue([]);
    type("a plain line");
    expect(composer.hasAttribute("data-listed")).toBe(false);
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
    chooseClaude();
    const float = document.createElement("div");
    float.className = "agent-float";
    float.dataset.view = "local:claude";
    const face = document.createElement("span");
    face.className = "agent-float-anchor";
    const rect = { left: 100, top: 200, width: 44, height: 44, right: 144, bottom: 244 };
    face.getBoundingClientRect = () => ({ ...rect, x: 100, y: 200, toJSON: () => rect });
    face.getClientRects = () => [rect] as unknown as DOMRectList;
    float.append(face);
    root.append(float);
    type("hello");
    key("Enter");
    // The line fades where it stands; a trail in the star's colour leaves for the agent's face.
    expect(root.querySelector(".absorb")).not.toBeNull();
    expect(root.querySelectorAll('.trail[data-tone="star"]')).toHaveLength(1);
    expect(wayOf(root, "local:claude", { x: 0, y: 0 })(1)).toEqual({ x: 122, y: 222 });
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
