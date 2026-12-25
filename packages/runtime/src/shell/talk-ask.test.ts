// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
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
import { askHints, talkAsk } from "./talk-ask";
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
  // One yes (ADR 0941): the line names no second way to allow, though one is said may be heard.
  expect(get(box, ".talk-ask-hints").textContent).toBe("Yes · No · Later");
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

it("shows all of a command she says only the beginning of, without saying where it is", () => {
  const { root, store } = setup();
  const asks = asksFor(store);
  const text = "npm run build &&\n  node <script>";
  asks.add(
    ask({
      line: "May I run “npm run build &&…” in shop? That is only its beginning.",
      whole: { line: "May I run “npm run build &&…” in shop?", text },
      tier: 3,
    }),
  );
  asks.add(ask({ id: "approval:a2" }));
  asks.put(asks.list()[0] as Ask, () => 0);
  const box = get(root, ".talk-ask");
  const whole = get(box, ".talk-ask-whole");
  expect(get(box, ".talk-ask-line").textContent).toBe(
    "May I run “npm run build &&…” in shop? Number: 10 1 more after this one.",
  );
  expect([whole.hidden, whole.textContent]).toEqual([false, text]);
  expect(whole.getAttribute("aria-label")).toBe("The whole command");
  asks.take("no", "en", 0);
  asks.put(asks.list()[0] as Ask);
  expect([whole.hidden, whole.textContent]).toEqual([true, ""]);
});

it("shows what her question is about, as her island does, and nothing for one with nothing", () => {
  const { root, store } = setup("mac", "ko");
  const asks = asksFor(store);
  const facts = [
    { label: "이 앱이 하는 일", value: "목록 저장, <b>함께</b> 고치기" },
    { label: "마감 없음" },
  ];
  const island = { state: "답을 기다려요", yes: "허용", no: "허용 안 함" };
  asks.add(ask({ island: { ...island, facts } }));
  asks.add(ask({ id: "approval:a2", island }));
  asks.put(asks.list()[0] as Ask);
  const about = get(root, ".talk-ask-facts");
  const said = () => [...about.children].map((row) => [...row.children].map((c) => c.textContent));
  expect([about.hidden, said()]).toEqual([
    false,
    [["이 앱이 하는 일", "목록 저장, <b>함께</b> 고치기"], ["마감 없음"]],
  ]);
  asks.take("no", "ko", 0);
  asks.put(asks.list()[0] as Ask);
  expect([about.hidden, said()]).toEqual([true, []]);
});

it("names the answers each question reads", () => {
  const keys = (a: Ask, code?: number) => askHints(a, code).map((h) => h.key);
  expect(keys(ask())).toEqual(["ask.hint.yes", "ask.hint.no", "ask.hint.later"]);
  expect(keys(ask({ reply: () => {} }))).toEqual(["ask.hint.reply"]);
  expect(keys(ask({ tier: 3 }), 42)).toEqual(["ask.hint.number", "ask.hint.no", "ask.hint.later"]);
});

describe("her question's buttons on the talk line (ADR 0921)", () => {
  /** The card alone, over a store, with the lines a press types kept. */
  function card(lang: "en" | "ko" = "en") {
    const store = new Store(emptyState(lang));
    const typed: string[] = [];
    const mounted = talkAsk(
      { store } as unknown as ShellCtx,
      () => mounted.draw(),
      async (text) => {
        typed.push(text);
      },
    );
    document.body.append(mounted.el);
    cleanups.push(() => mounted.dispose());
    const buttons = () =>
      [...mounted.el.querySelectorAll<HTMLButtonElement>(".talk-ask-reply button")].map((b) => ({
        label: b.textContent,
        answer: b.dataset.answer,
        primary: b.classList.contains("btn-primary"),
      }));
    const press = (answer: string) =>
      mounted.el.querySelector<HTMLButtonElement>(`[data-answer="${answer}"]`)?.click();
    return { store, typed, el: mounted.el, buttons, press, asks: asksFor(store) };
  }

  it("shows Allow first, then Don't allow and later, in place of the words", () => {
    const c = card();
    c.asks.add(ask({ conversation: () => {} }));
    c.asks.put(c.asks.list()[0] as Ask);
    expect(c.buttons()).toEqual([
      { label: "Allow", answer: "yes", primary: true },
      { label: "Don't allow", answer: "no", primary: false },
      { label: "Later", answer: "later", primary: false },
    ]);
    expect(get(c.el, ".talk-ask-hints").hidden).toBe(true);
    expect(get(c.el, ".talk-ask-reply").getAttribute("aria-label")).toBe("Answer her question");
  });

  it("types the answer for the person, once, and each line is that answer to her queue", () => {
    for (const answer of ["yes", "no", "later"]) {
      const c = card();
      const got: string[] = [];
      c.asks.add(ask({ conversation: () => got.push("conversation") }));
      c.asks.put(c.asks.list()[0] as Ask);
      c.press(answer);
      c.press(answer);
      expect(c.typed, answer).toHaveLength(1);
      expect(c.asks.take(c.typed[0] ?? "", "en", 0)?.kind, answer).toBe(answer);
      document.body.replaceChildren();
    }
  });

  it("types a tier 3 question's number for Allow, in Korean", () => {
    const c = card("ko");
    c.asks.add(ask({ tier: 3, line: "메일을 보낼까요?" }));
    c.asks.put(c.asks.list()[0] as Ask, () => 0.5);
    expect(c.buttons().map((b) => b.label)).toEqual(["허용", "허용 안 함", "나중에"]);
    c.press("yes");
    expect(c.typed).toEqual(["55"]);
  });

  it("keeps the hint, and no buttons, for a question that takes the person's own words", () => {
    const c = card();
    c.asks.add(ask({ kind: "input", reply: () => {} }));
    c.asks.put(c.asks.list()[0] as Ask);
    expect(c.buttons()).toEqual([]);
    expect(get(c.el, ".talk-ask-reply").hidden).toBe(true);
    expect(get(c.el, ".talk-ask-hints").hidden).toBe(false);
    expect(get(c.el, ".talk-ask-hints").textContent).toBe("Your words go as they are");
  });

  it("answers the next question with fresh buttons, and a stale press types nothing", () => {
    const c = card();
    c.asks.add(ask());
    c.asks.add(ask({ id: "approval:a2", line: "May I open Mail?" }));
    c.asks.put(c.asks.list()[0] as Ask);
    const stale = c.el.querySelector<HTMLButtonElement>('[data-answer="yes"]');
    c.asks.take("no", "en", 0);
    c.asks.put(c.asks.list()[0] as Ask);
    stale?.click();
    expect(c.typed).toEqual([]);
    c.press("yes");
    expect(c.typed).toEqual(["Yes"]);
  });
});
