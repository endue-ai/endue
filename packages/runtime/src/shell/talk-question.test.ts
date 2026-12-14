// @vitest-environment jsdom
// What the talk line asks (ADR 0755): one of many, a command's values, and the answers to her
// question, all as rows of its list.
import { LANGUAGES } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandInfo } from "../commands";
import { readAnswer } from "../eris/ask-answer";
import { asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { Store, sampleState } from "./state";
import { PICK } from "./talk-list";
import { matching } from "./talk-question";

describe("what the talk line asks", () => {
  let root: HTMLDivElement;
  let input: HTMLInputElement;
  let dispose: () => void;
  let store: Store;
  let listed: CommandInfo[];
  const defined = new Map<string, (args?: unknown) => unknown>();
  const run = vi.fn();
  const brainSay = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    defined.clear();
    listed = [];
    run.mockReset().mockResolvedValue(undefined);
    brainSay.mockReset().mockResolvedValue({ text: "Hello" });
    store = new Store(sampleState("en", 0));
    const wm = testWindowManager();
    wm.connect((published) => takeDesk(store, published));
    root = document.createElement("div");
    root.className = "shell";
    document.body.append(root);
    const ctx = {
      store,
      wm,
      runtime: {
        commands: {
          list: () => listed,
          has: (id: string) => defined.has(id),
          define: (id: string, spec: { run: (args?: unknown) => unknown }) => {
            defined.set(id, spec.run);
            return () => defined.delete(id);
          },
          run,
        },
        settings: { get: (_key: string, fallback: unknown) => fallback },
        notify: vi.fn(),
        shortcuts: { focused: null },
      },
      bridge: { brain: { say: brainSay } },
      eris: { say: vi.fn(), setState: vi.fn() },
      ticker: { animate: () => Promise.resolve() },
      reduced: () => true,
      keyOf: () => undefined,
      platform: "mac",
      tr: (key: string, vars?: Record<string, string>) =>
        vars ? `${key} ${Object.values(vars).join(" ")}` : key,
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
  const key = (key: string) =>
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  const labels = () =>
    [...root.querySelectorAll(".composer-list:not([hidden]) .composer-label")].map(
      (o) => o.textContent,
    );
  const heading = () => root.querySelector(".composer-heading")?.textContent ?? null;
  const composer = () => root.querySelector(".composer") as HTMLElement;
  const pick = (args: unknown) => defined.get(PICK)?.(args) as Promise<{ id: string }>;
  const ITEMS = [
    { id: "save", label: "Save, then close" },
    { id: "discard", label: "Close without saving" },
    { id: "keep", label: "Keep it open", detail: "Nothing changes" },
  ];

  it("one_of_many_is_asked_under_its_title_narrowed_as_typed_and_enter_picks", async () => {
    const answered = pick({ title: "Counter has unsaved changes", items: ITEMS });
    expect(store.get().composer.open).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(heading()).toBe("Counter has unsaved changes");
    expect(input.placeholder).toBe("askNarrow");
    expect(labels()).toEqual(["Save, then close", "Close without saving", "Keep it open"]);
    expect(composer().hasAttribute("data-question")).toBe(true);
    // The first is the chosen one, and says what Enter does.
    expect(root.querySelector(".is-selected .composer-does")?.textContent).toBe("↵askChoose");
    type("keep");
    expect(labels()).toEqual(["Keep it open"]);
    key("Enter");
    await expect(answered).resolves.toEqual({ id: "keep" });
    // The field says again what it said before the question.
    expect(input.placeholder).not.toBe("askNarrow");
    // Answered, the line folds: it held nothing before.
    expect(store.get().composer.open).toBe(false);
    expect(composer().hasAttribute("data-question")).toBe(false);
  });

  it("escape_cancels_it_and_what_the_line_held_comes_back", async () => {
    type("a line half written");
    const answered = pick({ items: ITEMS });
    expect(heading()).toBe("askPickOne");
    expect(input.value).toBe("");
    key("Escape");
    await expect(answered).rejects.toMatchObject({ code: "cancelled" });
    expect(input.value).toBe("a line half written");
    expect(store.get().composer).toMatchObject({ open: true, text: "a line half written" });
  });

  it("the_line_folding_cancels_it_and_a_second_question_takes_the_first_ones_place", async () => {
    const first = pick({ items: ITEMS });
    const second = pick({ title: "Which desktop?", items: [{ id: "1", label: "Desktop 1" }] });
    await expect(first).rejects.toMatchObject({ code: "cancelled" });
    expect(heading()).toBe("Which desktop?");
    store.set({ composer: { open: false, text: "", selected: 0 } });
    await expect(second).rejects.toMatchObject({ code: "cancelled" });
  });

  it("a_question_that_takes_free_text_offers_what_was_typed_first", async () => {
    const answered = pick({ title: "Name the profile", items: ITEMS, free: true, query: "Old" });
    expect(input.value).toBe("Old");
    type("Night shift");
    expect(labels()[0]).toBe("askUse Night shift");
    key("Enter");
    await expect(answered).resolves.toEqual({ id: "Night shift" });
  });

  it("under_a_dialog_the_line_declines_and_the_palettes_window_asks", async () => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    try {
      await expect(pick({ items: ITEMS })).resolves.toEqual({ declined: true });
      expect(store.get().composer.open).toBe(false);
    } finally {
      dialog.remove();
    }
  });

  it("a_commands_values_are_asked_one_at_a_time_then_it_runs_with_them", async () => {
    listed = [
      {
        id: "desk.shell.desktop-rename",
        title: "Rename the desktop",
        keywords: [],
        provider: "desk",
        needs: "args",
        argsSchema: {
          properties: { name: { type: "string" }, side: { enum: ["left", "right"] } },
          required: ["name", "side"],
        },
      },
    ];
    type("rename");
    expect(labels()[0]).toBe("Rename the desktop");
    key("Enter");
    // The line stays open on the first value, under the command's name.
    expect(store.get().composer.open).toBe(true);
    expect(heading()).toBe("Rename the desktop · name");
    // A value typed in is asked by its own name.
    expect(input.placeholder).toBe("name");
    // Nothing typed: Enter says why, and asks again.
    key("Enter");
    expect(root.querySelector(".composer-why")?.textContent).toBe("askText name");
    type("Work");
    key("Enter");
    expect(heading()).toBe("Rename the desktop · side");
    expect(labels()).toEqual(["left", "right"]);
    // Escape steps back one value, with the answer given to change.
    key("Escape");
    expect(heading()).toBe("Rename the desktop · name");
    expect(input.value).toBe("Work");
    key("Enter");
    key("ArrowDown");
    key("Enter");
    await vi.waitFor(() =>
      expect(run).toHaveBeenCalledWith("desk.shell.desktop-rename", {
        name: "Work",
        side: "right",
      }),
    );
    expect(store.get().composer.open).toBe(false);
  });

  it("escape_on_the_first_value_leaves_the_question_and_nothing_runs", () => {
    listed = [
      {
        id: "x.rename",
        title: "Rename",
        keywords: [],
        provider: "x",
        needs: "args",
        argsSchema: { properties: { name: { type: "string" } }, required: ["name"] },
      },
    ];
    type("rename");
    key("Enter");
    expect(heading()).toBe("Rename · name");
    key("Escape");
    expect(heading()).toBeNull();
    expect(store.get().composer.open).toBe(false);
    expect(run).not.toHaveBeenCalledWith("x.rename", expect.anything());
  });

  it("her_question_offers_its_answers_on_the_empty_line_and_a_pick_says_the_answer", async () => {
    const yes = vi.fn();
    const asks = asksFor(store);
    asks.add({ id: "approval:a1", kind: "approval", line: "May I?", tier: 2, yes, no: vi.fn() });
    asks.put(asks.list()[0] as never);
    input.focus();
    expect(labels()).toEqual(["Yes", "No", "Later"]);
    // None is chosen until an arrow moves: Enter on the empty line answers nothing.
    expect(root.querySelector(".is-selected")).toBeNull();
    key("Enter");
    expect(yes).not.toHaveBeenCalled();
    key("ArrowDown");
    key("Enter");
    // Picked, the answer's words go as the line: her question queue reads them as any typed
    // answer (no queue is mounted here, so the line reaches her brain as it is).
    await vi.waitFor(() => expect(brainSay).toHaveBeenCalledOnce());
    expect(brainSay.mock.calls[0]?.[0]).toBe("Yes");
    expect(store.get().composer.open).toBe(false);
  });

  it("each_answer_rows_words_read_as_that_answer_in_every_language", () => {
    for (const lang of LANGUAGES)
      for (const kind of ["yes", "no", "conversation", "later"] as const)
        expect(readAnswer(erisText(lang, `ask.hint.${kind}`), lang), `${lang} ${kind}`).toEqual({
          kind,
        });
  });

  it("a_tier_3_question_never_offers_its_number_as_a_row", () => {
    const asks = asksFor(store);
    asks.add({ id: "approval:a3", kind: "approval", line: "Send it?", tier: 3, yes: vi.fn() });
    asks.put(asks.list()[0] as never, () => 0.5);
    input.focus();
    expect(labels()).toEqual(["No", "Later"]);
  });

  it("a_tasks_question_takes_the_persons_own_words_and_offers_no_rows", () => {
    const asks = asksFor(store);
    asks.add({ id: "input:t1", kind: "input", line: "Which branch?", tier: 2, reply: vi.fn() });
    asks.put(asks.list()[0] as never);
    input.focus();
    expect(labels()).toEqual([]);
    expect(composer().hasAttribute("data-listed")).toBe(false);
  });
});

describe("which of many match what is typed", () => {
  const items = [
    { id: "save", label: "Save, then close" },
    { id: "discard", label: "Close without saving" },
    { id: "keep", label: "Keep it open" },
  ];
  it("all in order with nothing typed; the whole matches first, by label or by id", () => {
    expect(matching("", items)).toEqual(items);
    expect(matching("close", items).map((i) => i.id)).toEqual(["discard", "save"]);
    expect(matching("keep", items).map((i) => i.id)).toEqual(["keep"]);
    expect(matching("zzz", items)).toEqual([]);
  });
});
