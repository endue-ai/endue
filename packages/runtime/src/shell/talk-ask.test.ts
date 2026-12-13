// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { CommandSpec } from "../commands";
import { DEFAULT_KEYS } from "../core/keys";
import { type Ask, asksFor } from "../eris/asks";
import { listenForShortcuts, ShortcutRouter } from "../input";
import { Keymap } from "../keymap";
import { Settings } from "../settings";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { Attachments } from "./attachments";
import { mountComposer } from "./Composer";
import type { ShellCtx } from "./context";
import { t } from "./copy";
import { emptyState, Store } from "./state";
import { mountTalkChrome } from "./TalkChrome";
import { askHints } from "./talk-ask";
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
function setup(platform: "mac" | "other" = "mac", lang: "en" | "ko" = "en") {
  const root = document.createElement("footer");
  document.body.append(root);
  const clock = new ManualClock();
  const ticker = new Ticker(clock);
  const store = new Store(emptyState(lang));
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
  const attached = new Attachments();
  cleanups.push(mountComposer(root, ctx, attached), mountTalkChrome(root, ctx, attached), () =>
    ticker.dispose(),
  );
  return { root, store, input: get<HTMLInputElement>(root, "input") };
}

const ask = (over: Partial<Ask> = {}): Ask => ({
  id: "approval:a1",
  kind: "approval",
  line: "May I click Products on endue.ai?",
  tier: 2,
  yes: () => {},
  no: () => {},
  ...over,
});

it("shows her question over the talk line until it is answered", () => {
  const { root, store, input } = setup();
  const box = get(root, ".talk-ask");
  const pill = get(root, ".talk-pill");
  expect(box.hidden).toBe(true);
  expect(pill.hasAttribute("data-asking")).toBe(false);
  const asks = asksFor(store);
  asks.add(ask({ conversation: () => {} }));
  asks.add(ask({ id: "approval:a2", line: "May I open Mail?" }));
  asks.put(asks.list()[0] as Ask);
  expect(box.hidden).toBe(false);
  expect(pill.hasAttribute("data-asking")).toBe(true);
  expect(get(box, ".talk-ask-heading").textContent).toBe("Eris asks");
  expect(get(box, ".talk-ask-line").textContent).toBe(
    "May I click Products on endue.ai? 1 more after this one.",
  );
  expect(get(box, ".talk-ask-hints").textContent).toBe("Yes · No · For this conversation · Later");
  expect(input.placeholder).toBe("Answer by saying or typing it");
  expect(get(root, ".talk-hint").textContent).toBe("Answer by saying or typing it");
  // Answered: the box goes, and the line says what it said before.
  asks.take("yes", "en", 0);
  expect(box.hidden).toBe(true);
  expect(pill.hasAttribute("data-asking")).toBe(false);
  expect(input.placeholder).not.toBe("Answer by saying or typing it");
});

it("shows a tier 3 question's number, in the desk's language", () => {
  const { root, store } = setup("mac", "ko");
  const asks = asksFor(store);
  asks.add(ask({ tier: 3, line: "메일을 보낼까요?" }));
  asks.put(asks.list()[0] as Ask, () => 0.5);
  const box = get(root, ".talk-ask");
  expect(get(box, ".talk-ask-heading").textContent).toBe("Eris가 물어요");
  expect(get(box, ".talk-ask-line").textContent).toBe("메일을 보낼까요? 확인 숫자: 55");
  expect(get(box, ".talk-ask-hints").textContent).toBe("숫자 55 · 아니 · 나중에");
});

it("names the answers each question reads", () => {
  const keys = (a: Ask, code?: number) => askHints(a, code).map((h) => h.key);
  expect(keys(ask())).toEqual(["ask.hint.yes", "ask.hint.no", "ask.hint.later"]);
  expect(keys(ask({ reply: () => {} }))).toEqual(["ask.hint.reply"]);
  expect(keys(ask({ tier: 3 }), 42)).toEqual(["ask.hint.number", "ask.hint.no", "ask.hint.later"]);
});
