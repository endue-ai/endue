// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { CommandSpec } from "../commands";
import { DEFAULT_KEYS } from "../core/keys";
import { listenForShortcuts, ShortcutRouter } from "../input";
import { Keymap } from "../keymap";
import { Settings } from "../settings";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { Attachments, fromPath } from "./attachments";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { t } from "./copy";
import { emptyState, Store } from "./state";
import { mountTalkChrome } from "./TalkChrome";
import { pillSize } from "./talk-place";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
function get<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});
function setup(platform: "mac" | "other" = "mac") {
  const root = document.createElement("footer");
  document.body.append(root);
  const clock = new ManualClock();
  const ticker = new Ticker(clock);
  const store = new Store(emptyState("en"));
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const defined = new Map<string, CommandSpec>();
  const attached = new Attachments();
  const commands = {
    list: () => [],
    has: (id: string) => defined.has(id),
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    run: (id: string, args?: unknown) => Promise.resolve(defined.get(id)?.run(args, {})),
  };
  const shortcuts = new ShortcutRouter({ platform });
  const keymap = new Keymap(shortcuts, commands as never);
  keymap.apply(DEFAULT_KEYS);
  cleanups.push(listenForShortcuts(window, shortcuts));
  const ctx = {
    store,
    wm,
    ticker,
    reduced: () => false,
    platform,
    keyOf: (id: string) => keymap.keysFor(id)[0],
    tr: (key: Parameters<typeof t>[1], vars?: Record<string, string>) => t("en", key, vars),
    runtime: {
      commands,
      settings: new Settings(),
      shortcuts,
      keymap,
      focusSurface: () => {},
      followSurface: () => {},
    },
    bridge: { agents: { card: async () => ({}) } },
    eris: { say: () => {}, setState: () => {}, talk: () => {} },
  } as unknown as ShellCtx;
  cleanups.push(mountComposer(root, ctx, attached), mountTalkChrome(root, ctx, attached), () =>
    ticker.dispose(),
  );
  const input = get<HTMLInputElement>(root, "input");
  /** Type `text` into the open line. */
  const type = (text: string) => {
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const press = (key: string, init: KeyboardEventInit = {}) =>
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
  return {
    root,
    store,
    attached,
    commands,
    type,
    press,
    wm,
    clock,
    keymap,
    shortcuts,
    input,
  };
}
const claude = { id: "claude", name: "Claude Code" } as never;
const mira = { id: "mira", name: "Mira", slug: "mira", status: "active" } as never;
it("previews on hover without stealing focus, opens on click, and folds on Escape", () => {
  const { root, input } = setup();
  const pill = get(root, ".composer");
  const launch = get<HTMLButtonElement>(root, ".talk-launch");
  expect(launch.textContent).toContain("Talk to Eris");
  expect(pill.dataset.state).toBe("idle");
  pill.dispatchEvent(new Event("pointerenter"));
  expect(pill.dataset.state).toBe("hover");
  expect(document.activeElement).not.toBe(input);
  launch.click();
  expect(document.activeElement).toBe(input);
  expect(pill.dataset.state).toBe("edit");
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  pill.dispatchEvent(new Event("pointerleave"));
  expect(pill.dataset.state).toBe("idle");
});
it("opens with the displayed Enter key and retains existing input text (ADR 0771)", () => {
  const { root, input, store } = setup();
  expect(root.querySelector(".talk-shortcut")?.textContent).toBe("↩");
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  expect(document.activeElement).toBe(input);
  input.value = "한글 draft";
  input.dispatchEvent(new Event("input"));
  expect(store.get().composer.text).toBe("한글 draft");
  root.querySelector(".composer")?.dispatchEvent(new Event("pointerleave"));
  expect(input.value).toBe("한글 draft");
});
it("typed @, the list names Eris and the agents: the line has no agents button or menu of its own", () => {
  const { root, store, type, press } = setup();
  store.set({ localAgents: [claude], agents: [mira], spaceAgents: ["mira"] });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  for (const gone of [".talk-agent-button", ".talk-agent-list", ".talk-who"])
    expect(root.querySelector(gone)).toBeNull();
  type("@");
  const list = get(root, ".composer-list");
  expect(list.hidden).toBe(false);
  // Eris first, then every agent the desk lists, then her helpers.
  const names = [...list.querySelectorAll(".composer-label")].map((b) => b.textContent);
  expect(names.slice(0, 3)).toEqual(["Eris", "Claude Code", "Mira"]);
  // Her row says which brain answers her lines (FT-01).
  expect(get(list, ".composer-detail").textContent).toMatch(/ answers$/);
  press("Escape");
  expect(list.hidden).toBe(true);
  expect(store.get().talkTo).toBeNull();
});
it("a pick in the list floats the agent, sends the line there and keeps the caret in the talk line", () => {
  const { root, store, input, type, press } = setup();
  store.set({ localAgents: [claude] });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  type("@claude");
  press("Enter");
  expect(store.get()).toMatchObject({
    talkTo: "local:claude",
    floats: [{ view: "local:claude" }],
    // Its window does not open: the line goes to the agent, not to a window (ADR 0460).
    focused: null,
  });
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("");
  expect(get(root, ".talk-chip-text").textContent).toBe("To Claude Code");
});
it("opens from an app's forwarded shortcut and honors a personal replacement binding", () => {
  const { root, input, shortcuts, keymap } = setup();
  keymap.apply([{ key: "Alt+Enter", command: "desk.shell.talk", owner: "person" }]);
  expect(root.querySelector(".talk-shortcut")?.textContent).toBe("⌥↩");
  shortcuts.focus("test.app");
  expect(
    shortcuts.handle({ key: " ", altKey: true, metaKey: false, ctrlKey: false, shiftKey: false }),
  ).toBe(false);
  expect(
    shortcuts.handle({
      key: "Enter",
      altKey: true,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
    }),
  ).toBe(true);
  expect(document.activeElement).toBe(input);
});
it("at rest the pill shows the small orb, the hint and the key", () => {
  const { root, input, store, keymap } = setup();
  const pill = get(root, ".talk-pill");
  expect(pill.dataset.state).toBe("idle");
  const launch = get<HTMLButtonElement>(root, ".talk-launch");
  expect(launch.firstElementChild?.matches(".talk-face")).toBe(true);
  expect(launch.firstElementChild?.firstElementChild?.matches("svg.talk-orb")).toBe(true);
  expect(get(launch, ".talk-hint").textContent).toBe(t("en", "composerLabel"));
  const key = get(root, ".talk-shortcut");
  expect(key.textContent).toBe(keymap.keysFor("desk.shell.talk")[0]);
  expect(key.hidden).toBe(false);
  launch.click();
  expect(store.get().composer.open).toBe(true);
  expect(document.activeElement).toBe(input);
});
it("the_pill_widens_under_the_pointer", () => {
  const { root } = setup();
  const pill = get(root, ".talk-pill");
  pill.dispatchEvent(new Event("pointerenter"));
  expect(pill.dataset.state).toBe("hover");
  expect(pillSize("hover", 1440).w).toBeGreaterThan(pillSize("idle", 1440).w);
  pill.dispatchEvent(new Event("pointerleave"));
  // The keyboard on it widens it too.
  get(root, ".talk-launch").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(pill.dataset.state).toBe("hover");
});
it("open, it is still one row: the face, the field and one button, the microphone or Send", () => {
  const { root, type } = setup();
  get<HTMLButtonElement>(root, ".talk-launch").click();
  const pill = get(root, ".talk-pill");
  expect(pill.classList.contains("is-open")).toBe(true);
  expect(get(root, ".talk-launch").hidden).toBe(true);
  // The key opens the line: open, it has nothing left to say.
  expect(get(root, ".talk-shortcut").hidden).toBe(true);
  expect(get(root, ".talk-mic").hidden).toBe(false);
  expect(get(root, ".composer-send").hidden).toBe(true);
  // Once the field holds words, Send stands where the microphone stood.
  type("hello");
  expect(get(root, ".talk-mic").hidden).toBe(true);
  expect(get(root, ".composer-send").hidden).toBe(false);
  // The row's parts in tab order: the field, then its one button.
  const order = [".composer-input", ".talk-mic", ".composer-send"].map((q) => get(root, q));
  for (let i = 1; i < order.length; i++) {
    const before = order[i - 1] as HTMLElement;
    expect(
      before.compareDocumentPosition(order[i] as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});
it("the_chip_names_the_agent_over_the_open_line_and_never_a_window", async () => {
  const { root, store, wm } = setup();
  await wm.edit([{ op: "adopt", id: "endue.knowledge", title: "Knowledge" }]);
  store.set({ focused: "endue.knowledge" });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  // A window in use is no address: the line goes to Eris and nothing goes with it.
  expect(get(root, ".talk-chip").hidden).toBe(true);
  expect(get(root, ".talk-with").hidden).toBe(true);
  store.set({ localAgents: [claude], talkTo: "local:claude", floats: [{ view: "local:claude" }] });
  const chip = get(root, ".talk-chip");
  expect(chip.hidden).toBe(false);
  expect(chip.closest(".talk-with")).not.toBeNull();
  const pin = get<HTMLButtonElement>(root, ".talk-chip-pin");
  expect(get(pin, ".talk-chip-text").textContent).toBe("To Claude Code");
  // Its program's mark before its name, and on the line where Eris's orb stood.
  const face = get(pin, ".talk-chip-face");
  expect(face.querySelector("svg")).not.toBeNull();
  expect(
    face.compareDocumentPosition(get(pin, ".talk-chip-text")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(get(root, ".talk-field-orb").querySelector("svg.talk-orb")).toBeNull();
  expect(get(root, ".talk-field-orb").querySelector("svg")).not.toBeNull();
  // Folded, the line itself names the agent, and the chip steps back.
  store.set((s) => ({ composer: { ...s.composer, open: false } }));
  expect(chip.hidden).toBe(true);
  expect(get(root, ".talk-launch").textContent).toContain("Talk to Claude Code");
  expect(get(root, ".talk-launch .talk-face").querySelector("svg.talk-orb")).toBeNull();
});
it("an agent that cannot take a line is no address: the line stays with Eris", () => {
  const { root, store } = setup();
  // An agent of the directory called up on the bar floats, but is written to in its window.
  store.set({ agents: [mira], talkTo: "agent:mira", floats: [{ view: "agent:mira" }] });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  expect(get(root, ".talk-chip").hidden).toBe(true);
  expect(get(root, ".talk-pill").dataset.address).toBe("eris");
  expect(get(root, ".talk-field-orb").querySelector("svg.talk-orb")).not.toBeNull();
});
it("backspace in the empty field or the chips close sends the line to eris again, and alt_up goes through the floating agents that take a line", () => {
  const { root, store, input, press } = setup();
  store.set({
    localAgents: [claude, { id: "codex", name: "Codex" } as never],
    agents: [mira],
    floats: [{ view: "local:claude" }, { view: "agent:mira" }, { view: "local:codex" }],
    talkTo: "local:claude",
  });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  press("Backspace");
  expect(store.get().talkTo).toBeNull();
  expect(get(root, ".talk-chip").hidden).toBe(true);
  const up = () => press("ArrowUp", { altKey: true });
  up();
  expect(store.get().talkTo).toBe("local:claude");
  // Mira floats too, but the line cannot go to her (ADR 0729).
  up();
  expect(store.get().talkTo).toBe("local:codex");
  up();
  expect(store.get().talkTo).toBeNull();
  up();
  expect(document.activeElement).toBe(input);
  get<HTMLButtonElement>(root, ".talk-chip-clear").click();
  expect(store.get().talkTo).toBeNull();
  // The profiles stay where they float.
  expect(store.get().floats).toHaveLength(3);
});
it("what_goes_with_the_next_line_sits_over_the_capsule_as_chips", () => {
  const { root, store, attached } = setup();
  const pill = get(root, ".talk-pill");
  const carried = get(root, ".talk-with");
  expect(carried.hidden).toBe(true);
  expect(pill.hasAttribute("data-with")).toBe(false);
  // The folder Eris works in, a file, what a sweep handed over and the agent chosen: one row, over
  // the capsule.
  attached.add([fromPath("~/Documents/plan.md")]);
  expect(carried.hidden).toBe(false);
  expect(pill.hasAttribute("data-with")).toBe(true);
  expect(get(carried, ".attach-name").textContent).toBe("plan.md");
  store.set((s) => ({ sweep: { ...s.sweep, context: { label: "2 windows", text: "two" } } }));
  const context = get(carried, ".talk-context");
  expect(context.hidden).toBe(false);
  expect(get(context, ".talk-context-text").textContent).toBe("2 windows");
  store.set({ localAgents: [claude], talkTo: "local:claude", floats: [{ view: "local:claude" }] });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  const kinds = [...carried.children].map((c) => c.className.split(" ").pop());
  expect(kinds).toEqual(["work-chip", "talk-chip", "talk-reply", "talk-context", "attach-chips"]);
  // A chip's close button takes it out.
  get<HTMLButtonElement>(context, "button").click();
  expect(store.get().sweep.context).toBeNull();
  expect(context.hidden).toBe(true);
  get<HTMLButtonElement>(carried, ".attach-remove").click();
  get<HTMLButtonElement>(carried, ".talk-chip-clear").click();
  expect(carried.hidden).toBe(true);
  expect(pill.hasAttribute("data-with")).toBe(false);
});
it("the_list_opens_in_the_tray_over_the_chips_and_her_question_over_it_all", () => {
  const { root, store, type } = setup();
  store.set({ localAgents: [claude] });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  const pill = get(root, ".talk-pill");
  const tray = get(root, ".talk-tray");
  // From the capsule upwards: the chips, the list or the folder's panel over them (one at a time),
  // her question over the tray.
  expect([...tray.children].map((c) => c.className)).toEqual([
    "popover composer-list",
    "work-panel",
    "talk-with",
  ]);
  expect([...get(root, ".talk-over").children].map((c) => c.className)).toEqual([
    "talk-ask",
    "talk-tray",
  ]);
  expect(pill.hasAttribute("data-listed")).toBe(false);
  type("@");
  expect(pill.hasAttribute("data-listed")).toBe(true);
  type("a plain line");
  expect(pill.hasAttribute("data-listed")).toBe(false);
});
it("the_palettes_key_opens_the_talk_line_and_closes_it_again_when_nothing_was_typed", async () => {
  const { root, store, input, commands, type } = setup();
  const find = (args?: unknown) => commands.run("desk.shell.find", args);
  // The command the palette's key runs in the desk (ADR 0732): it answers that the line took it.
  expect(await find()).toBe(true);
  expect(store.get().composer.open).toBe(true);
  expect(document.activeElement).toBe(input);
  // Again with nothing typed: it closes, as it closed the palette's window.
  expect(await find()).toBe(true);
  expect(store.get().composer.open).toBe(false);
  // With words typed the key keeps the line and what it holds.
  await find();
  type("notes");
  await find();
  expect(store.get().composer).toMatchObject({ open: true, text: "notes" });
  // A caller's query replaces what the line held.
  await find({ query: "settings" });
  expect(input.value).toBe("settings");
  expect(store.get().composer).toMatchObject({ open: true, text: "settings" });
  // Under a dialog, or while an app holds the bottom edge, it is not the line's to take.
  const dialog = document.createElement("dialog");
  dialog.setAttribute("open", "");
  document.body.append(dialog);
  expect(await find()).toBe(false);
  dialog.remove();
  root.setAttribute("data-role-yielded", "");
  expect(await find()).toBe(false);
});
it("the_face_says_who_answers", () => {
  const { root, store } = setup();
  const face = get(root, ".talk-field-orb");
  expect(face.title).toMatch(/ answers$/);
  store.set({ localAgents: [claude], talkTo: "local:claude", floats: [{ view: "local:claude" }] });
  expect(face.title).toBe("Claude Code answers");
});
it("the_shortcut_is_one_keycap_per_key", () => {
  const caps = (root: HTMLElement) =>
    [...get(root, ".talk-shortcut").querySelectorAll("kbd")].map((k) => [
      k.className,
      k.textContent,
    ]);
  const mac = setup();
  expect(caps(mac.root)).toEqual([["kbd", "↩"]]);
  // A personal binding: one cap per key.
  mac.keymap.apply([{ key: "Mod+Shift+K", command: "desk.shell.talk", owner: "person" }]);
  expect(caps(mac.root)).toEqual([
    ["kbd", "⇧"],
    ["kbd", "⌘"],
    ["kbd", "K"],
  ]);
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
  const other = setup("other");
  expect(caps(other.root)).toEqual([["kbd", "Enter"]]);
});
it("the_grip_shows_under_the_pointer_not_with_the_fields_focus", () => {
  const { root, input } = setup();
  const pill = get(root, ".talk-pill");
  const grip = get(root, ".talk-grip");
  // The grip shows where the pill says the pointer is on it (bottom.css), folded and open.
  const shown = () => pill.hasAttribute("data-pointer");
  expect(shown()).toBe(false);
  pill.dispatchEvent(new Event("pointerenter"));
  expect(shown()).toBe(true);
  pill.dispatchEvent(new Event("pointerleave"));
  expect(shown()).toBe(false);
  // The keyboard on the pill widens it (hover), but the grip waits for the pointer.
  get(root, ".talk-launch").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(pill.dataset.state).toBe("hover");
  expect(shown()).toBe(false);
  get<HTMLButtonElement>(root, ".talk-launch").click();
  expect(document.activeElement).toBe(input);
  expect(pill.dataset.state).toBe("edit");
  expect(shown()).toBe(false);
  pill.dispatchEvent(new Event("pointerenter"));
  expect(shown()).toBe(true);
  // It takes no focus of its own.
  expect(grip.tabIndex).toBe(-1);
  expect(grip.getAttribute("aria-hidden")).toBe("true");
});
it("the_reply_chip_says_the_line_follows_an_answer_up_while_it_goes_to_that_agent", () => {
  // ADR 0796: the bubble's Reply hands the next line to its agent, following that answer.
  const { root, store } = setup();
  store.set({
    localAgents: [claude],
    floats: [{ view: "local:claude" }],
    talkTo: "local:claude",
    talkReply: {
      view: "local:claude",
      id: "send:1",
      gist: "Fixed the token check",
      sessionId: "s",
    },
    composer: { ...store.get().composer, open: true },
  });
  const chip = get(root, ".talk-reply");
  expect(chip.hidden).toBe(false);
  expect(get(chip, ".talk-reply-text").textContent).toBe("Following up: Fixed the token check");
  expect(get(root, ".talk-with").hidden).toBe(false);
  // Turned to Eris, the reply does not go with the line.
  store.set({ talkTo: null });
  expect(chip.hidden).toBe(true);
  store.set({ talkTo: "local:claude" });
  get<HTMLButtonElement>(chip, ".talk-chip-clear").click();
  expect(store.get().talkReply).toBeNull();
  expect(chip.hidden).toBe(true);
});
