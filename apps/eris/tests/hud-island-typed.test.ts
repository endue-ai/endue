// @vitest-environment jsdom
// Acceptance tests of the island in place: a line to her is typed on it and goes as `hud_say`, the
// desk left where it is; her answer shows whole; what goes on shows in the strip and as rows;
// whether Listening hears shows at rest and come down; and it grows in the time the desk's slow
// motion takes. The odd cases: a letter still being composed (Korean), spaces alone, a line left
// unsent, rows without a word, more work than rows, an ear the page does not know, an answer the
// pointer still reads, reduced motion.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEAVE_MS, mountHud, REST, SAYING } from "../ui/hud.js";
import { sizeOf } from "../ui/hud-size.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

type Sent = [string, Record<string, unknown>?];

function mounted(language = "en") {
  const sent: Sent[] = [];
  const waits: Array<{ ms: number; run: () => void; cancelled: boolean }> = [];
  const words = {
    t: (id: string, params: Record<string, string | number> = {}) =>
      String(catalog(language)[id] ?? id).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")),
    load: async () => {},
    language: () => language,
  };
  const hud = mountHud(document, (cmd, args) => sent.push(args ? [cmd, args] : [cmd]), words, {
    frame: (run: () => void) => run(),
    after: (ms: number, run: () => void) => {
      const wait = { ms, run, cancelled: false };
      waits.push(wait);
      return () => {
        wait.cancelled = true;
      };
    },
  });
  const pass = () => {
    for (const wait of waits.splice(0)) if (!wait.cancelled) wait.run();
  };
  const of = (cmd: string) => sent.filter(([name]) => name === cmd).map(([, args]) => args);
  return { hud, sent, of, waits, pass };
}

const rest = (over: Record<string, unknown> = {}) => ({
  ring: "rest",
  heard: "",
  line: "Eris is resting",
  follow: 0,
  choices: [],
  lang: "en",
  rest: true,
  ...over,
});
const answer = (line: string) => ({
  ring: "done",
  heard: "",
  line,
  follow: 0,
  choices: [],
  lang: "en",
  typed: true,
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const field = () => byId("hud-field") as HTMLInputElement;
const key = (name: string, over: KeyboardEventInit = {}, target: HTMLElement = field()) => {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...over,
  });
  target.dispatchEvent(event);
  return event;
};
const rows = () =>
  [...byId("hud-work").children].map((row) =>
    [...row.children].map((part) => `${part.className}: ${part.textContent}`),
  );

beforeEach(() => {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
});

describe("a line typed on the island", () => {
  it("asks for the keys when the field is pressed, once, and gives them back for Escape", () => {
    const { hud, of } = mounted();
    hud.show(rest());
    hud.over(true);
    field().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(of("hud_type")).toEqual([{ on: true }]);
    hud.type(true);
    expect(document.activeElement).toBe(field());
    // Pressed again to move the caret: the keys are here already.
    field().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(of("hud_type")).toHaveLength(1);
    expect(key("Escape").defaultPrevented).toBe(true);
    expect(of("hud_type").at(-1)).toEqual({ on: false });
    hud.type(false);
    expect(document.activeElement).not.toBe(field());
  });

  it("goes to her at Enter, trimmed, and never opens the desk", () => {
    const { hud, sent, of } = mounted();
    hud.show(rest());
    hud.type(true);
    field().value = "  안녕? 3개 에이전트에게 인사해줘 ";
    key("Enter");
    expect(of("hud_say")).toEqual([{ text: "안녕? 3개 에이전트에게 인사해줘" }]);
    expect(field().value).toBe("");
    // Enter again on the empty field, and spaces alone, send nothing.
    key("Enter");
    field().value = "   ";
    key("Enter");
    expect(of("hud_say")).toHaveLength(1);
    expect(sent.some(([cmd]) => cmd === "hud_open" || cmd === "hud_talk")).toBe(false);
  });

  it("sends nothing while a letter is being composed, by either sign of it", () => {
    const { hud, of } = mounted();
    hud.show(rest());
    hud.type(true);
    field().value = "안녕하세요";
    key("Enter", { isComposing: true });
    key("Enter", { keyCode: 229 } as KeyboardEventInit);
    key("Escape", { isComposing: true });
    expect(of("hud_say")).toHaveLength(0);
    expect(of("hud_type")).toHaveLength(0);
    expect(field().value).toBe("안녕하세요");
    key("Enter");
    expect(of("hud_say")).toEqual([{ text: "안녕하세요" }]);
  });

  it("stays down while it is typed on, whatever the pointer does, and keeps what was not sent", () => {
    const { hud, pass } = mounted();
    hud.show(rest());
    // Her shortcut over another app: the shell took the keys with no pointer near.
    hud.type(true);
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    hud.over(true);
    hud.over(false);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    field().value = "half a thought";
    // A view that is not at rest comes meanwhile: the field typed in does not go away.
    hud.show({ ...answer("5 minutes are over"), ring: "due", typed: undefined });
    expect(byId("hud-talk").hidden).toBe(false);
    expect(field().value).toBe("half a thought");
    hud.show(rest());
    hud.type(false);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
    hud.type(true);
    expect(field().value).toBe("half a thought");
  });

  it("lets go of the keys when the island goes", () => {
    const { hud } = mounted();
    hud.show(rest());
    hud.type(true);
    hud.show(null);
    expect(document.activeElement).not.toBe(field());
    hud.show(rest());
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
  });

  it("keys pressed elsewhere on it are no line", () => {
    const { hud, of } = mounted();
    hud.show(rest({ ear: "off" }));
    hud.type(true);
    field().value = "hello";
    key("Enter", {}, byId("hud-listen"));
    key("a");
    expect(of("hud_say")).toHaveLength(0);
    key("Escape", {}, byId("hud-listen"));
    expect(of("hud_type")).toEqual([{ on: false }]);
  });
});

describe("her answer to a line typed on the island", () => {
  it("that leaves the paying to the person asks for no number and no line (ADR 0954)", () => {
    const { hud } = mounted();
    const line = "**담았어요. 21,000원, 35분 걸려요.**\n직접 눌러 주세요.";
    hud.show({ ...answer(line), ring: "asking", theirs: true });
    const said = byId("hud-line");
    expect(said.textContent).toBe("담았어요. 21,000원, 35분 걸려요.\n직접 눌러 주세요.");
    expect(said.querySelectorAll(".code")).toHaveLength(0);
    expect(byId("hud").hasAttribute("data-theirs")).toBe(true);
    expect(byId("hud-talk").hidden).toBe(true);
    // A question that waits for a number still sets it apart, and takes a line.
    hud.show({ ...answer("Say 42 to go on"), ring: "asking" });
    expect(said.querySelector(".code")?.textContent).toBe("42");
    expect(byId("hud").hasAttribute("data-theirs")).toBe(false);
    expect(byId("hud-talk").hidden).toBe(false);
  });

  it("shows whole, with the field for the next one", () => {
    const { hud } = mounted();
    hud.show(answer("First\nSecond\nThird"));
    expect(byId("hud").hasAttribute("data-typed")).toBe(true);
    expect(byId("hud-line").textContent).toBe("First\nSecond\nThird");
    expect(byId("hud-talk").hidden).toBe(false);
    // Any other turn of hers is one line, without the field.
    hud.show({ ...answer("Opened Notes"), typed: undefined });
    expect(byId("hud").hasAttribute("data-typed")).toBe(false);
    expect(byId("hud-talk").hidden).toBe(true);
  });

  it("stays while the pointer is on it, though the island is at rest again, then goes", () => {
    const { hud, waits, pass } = mounted();
    hud.show(answer("A long answer"));
    hud.over(true);
    hud.show(rest({ ear: "hearing" }));
    expect(byId("hud-said").hidden).toBe(false);
    expect(byId("hud-line").textContent).toBe("A long answer");
    hud.over(false);
    expect(waits.at(-1)?.ms).toBe(LEAVE_MS);
    pass();
    hud.over(true);
    expect(byId("hud-said").hidden).toBe(true);
    expect(byId("hud-line").textContent).toBe("");
  });

  it("goes at once for the next line, for a turn of hers and with no one on it", () => {
    const { hud } = mounted();
    const shown = () => byId("hud-line").textContent;
    hud.show(answer("one"));
    hud.over(true);
    hud.show(rest());
    expect(shown()).toBe("one");
    field().value = "next";
    key("Enter");
    hud.show(rest({ ring: "working", line: "Eris working", work: [{ what: "next" }] }));
    expect(shown()).toBe("");
    hud.show(answer("two"));
    hud.show({ ...answer(""), ring: "listening", typed: undefined });
    hud.show(rest());
    expect(shown()).toBe("");
    // No pointer, no keys: it goes as the runtime lets it go.
    hud.show(null);
    hud.show(answer("three"));
    hud.show(rest());
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
    hud.over(true);
    expect(shown()).toBe("");
  });
});

describe("what goes on, on the island", () => {
  const work = [
    { what: "Say hello to three agents", now: "Asking Codex" },
    { who: "Codex", what: "Tidy the invoices", now: "Reading 12 files" },
    { who: "Claude Code", what: "Write the notes" },
  ];

  it("leads the strip with what the newest is at, and whose it is", () => {
    const { hud } = mounted();
    const now = (over: Record<string, unknown>) => {
      hud.show(rest({ ring: "working", line: "Eris working", ...over }));
      return byId("hud-now").textContent;
    };
    // A task of her own takes the strip as her turn does (ADR 0873), in her gold.
    expect(now({ work })).toBe("");
    expect(byId("hud-live-what").textContent).toBe("Asking Codex");
    expect(now({ work: work.slice(1) })).toBe("Codex · Reading 12 files");
    expect(now({ work: work.slice(2) })).toBe("Claude Code · Write the notes");
    // Nothing listed: the sentence for how she stands. A question that waits comes first.
    expect(now({ work: [] })).toBe("Eris working");
    expect(now({ work, ring: "asking", line: "Codex asks you" })).toBe("Codex asks you");
    expect(now({ work: [{ what: 3, now: null }] })).toBe("");
    expect(byId("hud-live-what").textContent).toBe(catalog("en")["hud.working"]);
  });

  it("lists a row each come down, in place of the sentence, and counts the rest", () => {
    const { hud } = mounted("ko");
    hud.show(rest({ ring: "working", line: "에이전트 8개 작업 중", work, more: 5, lang: "ko" }));
    expect(byId("hud-body").hidden).toBe(true);
    hud.over(true);
    expect(rows()).toEqual([
      ["what: Say hello to three agents", "now: Asking Codex"],
      ["who: Codex", "what: Tidy the invoices", "now: Reading 12 files"],
      ["who: Claude Code", "what: Write the notes"],
      [],
    ]);
    expect(byId("hud-work").lastElementChild?.textContent).toBe("외 5개");
    expect(byId("hud-standing").hidden).toBe(true);
    expect(byId("hud-now").hidden).toBe(true);
    // One that waits for the person is still said in its sentence.
    hud.show(rest({ ring: "asking", line: "Codex asks you", work }));
    expect(byId("hud-standing").hidden).toBe(false);
    expect(rows()).toHaveLength(3);
    hud.show(rest());
    expect(byId("hud-work").hidden).toBe(true);
    expect(rows()).toEqual([]);
  });

  it("writes text as text, whatever an agent calls itself or its work", () => {
    const { hud } = mounted();
    const bold = "<b>now</b>";
    hud.show(rest({ ring: "working", work: [{ who: bold, what: bold, now: bold }], more: -1 }));
    hud.over(true);
    expect(rows()).toEqual([[`who: ${bold}`, `what: ${bold}`, `now: ${bold}`]]);
    expect(byId("hud-work").querySelector("b")).toBeNull();
  });
});

describe("whether Listening hears, on the island", () => {
  const look = () => ({
    mark: byId("hud-ear").hidden ? null : byId("hud-ear").dataset.ear,
    line: byId("hud-ear-line").hidden ? null : byId("hud-ear-line").textContent,
    pressed: byId("hud-listen").getAttribute("aria-pressed"),
  });

  it("is a small microphone in the strip while it is on, and a sentence under the pointer", () => {
    const { hud } = mounted("ko");
    const ko = catalog("ko");
    hud.show(rest({ ear: "hearing" }));
    expect(look()).toMatchObject({ mark: "hearing", pressed: "true" });
    hud.show(rest({ ear: "deaf" }));
    expect(look()).toMatchObject({ mark: "deaf", pressed: "true" });
    expect(byId("hud-ear").getAttribute("aria-label")).toBe(ko["hud.ear.deaf"]);
    hud.show(rest({ ear: "off" }));
    expect(look().mark).toBeNull();
    // Come down, the words say it and the mark goes.
    hud.over(true);
    expect(look()).toEqual({ mark: null, line: ko["hud.ear.off"], pressed: "false" });
    hud.show(rest({ ear: "hearing" }));
    expect(look()).toEqual({ mark: null, line: ko["hud.ear.hearing"], pressed: "true" });
    hud.show(rest({ ear: "deaf" }));
    expect(look()).toEqual({ mark: null, line: ko["hud.ear.deaf"], pressed: "true" });
  });

  it("turns it on and off from its button, named for what a press does", () => {
    const { hud, of } = mounted();
    const named = (ear: string) => {
      hud.show(rest({ ear }));
      return byId("hud-listen").getAttribute("aria-label");
    };
    expect(named("off")).toBe(catalog("en")["hud.listen.on"]);
    expect(named("hearing")).toBe(catalog("en")["hud.listen.off"]);
    expect(named("deaf")).toBe(catalog("en")["hud.listen.off"]);
    byId("hud-listen").click();
    expect(of("hud_listen")).toHaveLength(1);
  });

  it("says nothing of an ear it was told nothing of", () => {
    const { hud } = mounted();
    for (const ear of [undefined, "loud", 1, null]) {
      hud.show(rest({ ear }));
      hud.over(true);
      expect(look().line, String(ear)).toBeNull();
      expect(byId("hud-listen").hidden, String(ear)).toBe(true);
    }
  });
});

describe("how the island grows", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute("style");
  });
  const size = (slow: string, still = false) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: still && query.includes("reduced-motion: reduce"),
    }));
    document.documentElement.style.setProperty("--desk-motion-slow", slow);
    byId("hud").style.setProperty("--desk-motion-slow", slow);
    const { hud, of } = mounted();
    Object.defineProperty(byId("hud"), "offsetHeight", { configurable: true, get: () => 32 });
    hud.show(rest());
    return of("hud_size").at(-1);
  };

  it("in the time the desk's slow motion takes, and at once where nothing may move", () => {
    expect(size("400ms")).toEqual({ height: 32, width: REST, ms: 400 });
    expect(size(" 0.4s ")).toEqual({ height: 32, width: REST, ms: 400 });
    expect(size("400ms", true)).toEqual({ height: 32, width: REST });
    for (const none of ["", "0ms", "fast", "calc(1ms * 4)"])
      expect(size(none), none).toEqual({ height: 32, width: REST });
  });

  it("has room for words beside a notch, up to what the shell makes a window", () => {
    expect(sizeOf(undefined, false, true).wide).toBe(SAYING);
    // A notch of 200 points: 168 for the words on each side.
    expect(sizeOf({ notch: 200 }, false, true).wide).toBe(536);
    expect(sizeOf({ notch: 200 }, false, false).wide).toBe(392);
    for (const notch of [265, 300, 399, 400, 9999])
      expect(sizeOf({ notch }, false, true).wide, String(notch)).toBeLessThanOrEqual(600);
  });
});
