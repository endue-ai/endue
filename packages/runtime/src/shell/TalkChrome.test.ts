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
  const commands = {
    list: () => [],
    has: (id: string) => defined.has(id),
    define: (id: string, spec: CommandSpec) => {
      defined.set(id, spec);
      return () => defined.delete(id);
    },
    run: (id: string) => Promise.resolve(defined.get(id)?.run(undefined, {})),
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
  cleanups.push(mountComposer(root, ctx), mountTalkChrome(root, ctx), () => ticker.dispose());
  return {
    root,
    store,
    wm,
    clock,
    keymap,
    shortcuts,
    input: get<HTMLInputElement>(root, "input"),
  };
}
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
it("opens with the displayed Option-Space shortcut and retains existing input text", () => {
  const { root, input, store } = setup();
  expect(root.querySelector(".talk-shortcut")?.textContent).toContain("⌥Space");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", altKey: true, bubbles: true }));
  expect(document.activeElement).toBe(input);
  input.value = "한글 draft";
  input.dispatchEvent(new Event("input"));
  expect(store.get().composer.text).toBe("한글 draft");
  root.querySelector(".composer")?.dispatchEvent(new Event("pointerleave"));
  expect(input.value).toBe("한글 draft");
});
it("shows directory agents and closes its picker on Escape without submitting", () => {
  const { root, store } = setup();
  store.set({
    agents: [{ id: "mira", name: "Mira", slug: "mira", status: "active" } as never],
    spaceAgents: ["mira"],
  });
  root.querySelector<HTMLButtonElement>(".talk-launch")?.click();
  root.querySelector<HTMLButtonElement>(".talk-agent-button")?.click();
  const picker = get(root, ".talk-agent-list");
  expect(picker.hidden).toBe(false);
  expect(picker.textContent).toContain("Mira");
  picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(picker.hidden).toBe(true);
});
it("a pick in the list floats the agent, sends the line there and returns focus to the talk line", () => {
  const { root, store, input } = setup();
  store.set({
    agents: [{ id: "mira", name: "Mira", slug: "mira", status: "active" } as never],
    spaceAgents: ["mira"],
  });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  get<HTMLButtonElement>(root, ".talk-agent-button").click();
  const list = get(root, ".talk-agent-list");
  // Eris first, then every agent the line can go to.
  expect([...list.querySelectorAll(".talk-agent-name")].map((b) => b.textContent)).toEqual([
    "Eris",
    "Mira",
  ]);
  get<HTMLButtonElement>(list, '[data-key="talk-agent:mira"]').click();
  expect(store.get()).toMatchObject({
    talkTo: "agent:mira",
    floats: [{ view: "agent:mira" }],
    agentId: "mira",
    // Its window does not open: the line goes to the agent, not to a window (ADR 0460).
    focused: null,
  });
  expect(document.activeElement).toBe(input);
  expect(get(root, ".talk-chip-text").textContent).toBe("Mira");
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
  expect(launch.firstElementChild?.matches("svg.talk-orb")).toBe(true);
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
it("open, the field's row comes first: tab order field, agents, microphone, chip, who answers", async () => {
  const { root, store } = setup();
  store.set({
    agents: [{ id: "mira", name: "Mira", slug: "mira", status: "active" } as never],
    talkTo: "agent:mira",
    floats: [{ view: "agent:mira" }],
  });
  const chip = get(root, ".talk-chip");
  // At rest too, the chip names the agent the line goes to.
  expect(chip.hidden).toBe(false);
  expect(get(root, ".talk-chip-pin").getAttribute("aria-label")).toBe("To Mira");
  get<HTMLButtonElement>(root, ".talk-launch").click();
  const pill = get(root, ".talk-pill");
  expect(pill.classList.contains("is-open")).toBe(true);
  // Row 1: orb, field, agents, microphone, key. Row 2: grip, chip, who answers (ADR 0555).
  for (const part of [".talk-agent-button", ".talk-mic", ".talk-shortcut"])
    expect(get(root, part).hidden).toBe(false);
  for (const part of [".talk-grip", ".talk-chip", ".talk-who"])
    expect(get(root, part).hidden).toBe(false);
  expect(get(root, ".talk-launch").hidden).toBe(true);
  // Tab order open, as the rows read: field, agents, microphone, then the chip and who answers.
  const order = [
    ".composer-input",
    ".talk-agent-button",
    ".talk-mic",
    ".talk-chip-pin",
    ".talk-who",
  ].map((q) => get(root, q));
  for (let i = 1; i < order.length; i++) {
    const before = order[i - 1] as HTMLElement;
    expect(
      before.compareDocumentPosition(order[i] as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});
it("the_chip_names_the_agent_with_its_face_and_never_a_window", async () => {
  const { root, store, wm } = setup();
  await wm.edit([{ op: "adopt", id: "endue.knowledge", title: "Knowledge" }]);
  store.set({ focused: "endue.knowledge" });
  // A window in use is no address: the line goes to Eris and the chip hides.
  expect(get(root, ".talk-chip").hidden).toBe(true);
  store.set({
    localAgents: [{ id: "claude", name: "Claude Code" } as never],
    talkTo: "local:claude",
    floats: [{ view: "local:claude" }],
  });
  const pin = get<HTMLButtonElement>(root, ".talk-chip-pin");
  expect(get(root, ".talk-chip").hidden).toBe(false);
  expect(get(pin, ".talk-chip-text").textContent).toBe("Claude Code");
  // Its program's mark before its name.
  const face = get(pin, ".talk-chip-face");
  expect(face.querySelector("svg")).not.toBeNull();
  expect(
    face.compareDocumentPosition(get(pin, ".talk-chip-text")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(pin.getAttribute("aria-label")).toBe("To Claude Code");
  expect(get(root, ".talk-launch").textContent).toContain("Talk to Claude Code");
});
it("backspace in the empty field or the chips close sends the line to eris again, and alt_up goes through the floating agents", () => {
  const { root, store, input } = setup();
  store.set({
    localAgents: [{ id: "claude", name: "Claude Code" } as never],
    agents: [{ id: "mira", name: "Mira", slug: "mira", status: "active" } as never],
    floats: [{ view: "local:claude" }, { view: "agent:mira" }],
    talkTo: "local:claude",
  });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
  expect(store.get().talkTo).toBeNull();
  expect(get(root, ".talk-chip").hidden).toBe(true);
  const up = () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true }),
    );
  up();
  expect(store.get().talkTo).toBe("local:claude");
  up();
  expect(store.get().talkTo).toBe("agent:mira");
  get<HTMLButtonElement>(root, ".talk-chip-clear").click();
  expect(store.get().talkTo).toBeNull();
  // The profiles stay where they float.
  expect(store.get().floats).toHaveLength(2);
});
it("the_answers_button_opens_the_agent_list_and_a_pick_changes_who_answers", () => {
  const { root, store } = setup();
  store.set({
    agents: [{ id: "mira", name: "Mira", slug: "mira", status: "active" } as never],
    spaceAgents: ["mira"],
  });
  get<HTMLButtonElement>(root, ".talk-launch").click();
  const who = get<HTMLButtonElement>(root, ".talk-who");
  expect(who.tagName).toBe("BUTTON");
  expect(who.hidden).toBe(false);
  expect(who.textContent).toMatch(/ answers$/);
  expect(who.querySelector("svg")).not.toBeNull();
  expect(who.getAttribute("aria-controls")).toBe("talk-agent-list");
  expect(who.getAttribute("aria-expanded")).toBe("false");
  // A press opens the list + opens.
  who.click();
  const list = get(root, ".talk-agent-list");
  expect(list.hidden).toBe(false);
  expect(who.getAttribute("aria-expanded")).toBe("true");
  expect(list.textContent).toContain("Mira");
  get<HTMLButtonElement>(list, '[data-key="talk-agent:mira"]').click();
  expect(list.hidden).toBe(true);
  expect(who.textContent).toBe("Mira answers");
  expect(who.getAttribute("aria-expanded")).toBe("false");
});
it("the_shortcut_is_one_keycap_per_key", () => {
  const caps = (root: HTMLElement) =>
    [...get(root, ".talk-shortcut").querySelectorAll("kbd")].map((k) => [
      k.className,
      k.textContent,
    ]);
  const mac = setup();
  expect(caps(mac.root)).toEqual([
    ["kbd", "⌥"],
    ["kbd", "Space"],
  ]);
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
  expect(caps(other.root)).toEqual([
    ["kbd", "Alt"],
    ["kbd", "Space"],
  ]);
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
