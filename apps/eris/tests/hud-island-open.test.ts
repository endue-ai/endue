// @vitest-environment jsdom
// Acceptance tests of ADR 0846: the island's page under the pointer and pressed. Under the
// pointer, or with the keyboard on it, it comes down with her name, the counts, the desk's
// sentence for how she stands and the way to type to her, and goes back up a moment after the
// pointer left. A press on her opens the desk from where she is drawn (`hud_open`). What is typed,
// what goes on and whether Listening hears: hud-island-typed.test.ts; the Type button and its
// field: hud-island-folded.test.ts. The odd cases: nothing going on, no shortcut held, text too
// long, the pointer back before the moment passed, the view gone while the pointer is on it, her
// turn beginning before the leave. At rest: hud-island.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { LEAVE_MS, mountHud, OPEN, SAYING } from "../ui/hud.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

type Sent = [string, Record<string, unknown>?];
type Wait = { ms: number; run: () => void; cancelled: boolean };

function mounted(language = "en") {
  const sent: Sent[] = [];
  const waits: Wait[] = [];
  let current = language;
  const words = {
    t: (id: string, params: Record<string, string | number> = {}) =>
      String(catalog(current)[id] ?? id).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")),
    load: async (next: string) => {
      current = next;
    },
    language: () => current,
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
  /** Let the time of every wait still pending pass. */
  const pass = () => {
    for (const wait of waits.splice(0)) if (!wait.cancelled) wait.run();
  };
  return { hud, sent, waits, pass };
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
const turn = (over: Record<string, unknown> = {}) => ({
  ring: "listening",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const sizes = (sent: Sent[]) => sent.filter(([cmd]) => cmd === "hud_size").map(([, args]) => args);
const fire = (type: string, target: Element = byId("hud")) =>
  target.dispatchEvent(new Event(type, { bubbles: type.startsWith("focus") }));
/** The page laid out `tall`. */
const laidOut = (tall: () => number) =>
  Object.defineProperty(byId("hud"), "offsetHeight", { configurable: true, get: tall });
const dots = () => [...byId("hud-dots").children];

const working = {
  ring: "working",
  line: "Codex and Claude Code working",
  detail: "1 of 3 ended",
  side: { working: 3, waiting: 1 },
  top: { keys: "⌥↩" },
};

describe("hud.html under the pointer: the island comes down (ADR 0846)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("says her name, the counts, how she stands and the way to talk to her", () => {
    const { hud, sent } = mounted();
    let tall = 32;
    laidOut(() => tall);
    hud.show(rest(working));
    tall = 118;
    fire("pointerenter");
    const root = byId("hud");
    expect(root.hasAttribute("data-open")).toBe(true);
    expect(root.hasAttribute("data-rest")).toBe(true);
    expect(byId("hud-name").textContent).toBe("Eris");
    expect(byId("hud-state").textContent).toBe(catalog("en")["hud.rest"]);
    expect(byId("hud-agents").textContent).toBe("3 at work");
    expect(byId("hud-answers").textContent).toBe("1 to answer");
    for (const id of ["hud-name", "hud-state", "hud-agents", "hud-answers", "hud-body"])
      expect(byId(id).hidden, id).toBe(false);
    expect(byId("hud-standing").hidden).toBe(false);
    expect(byId("hud-standing-line").textContent).toBe("Codex and Claude Code working");
    expect(byId("hud-detail").textContent).toBe("1 of 3 ended");
    expect(byId("hud-talk").hidden).toBe(false);
    expect(byId("hud-field").getAttribute("placeholder")).toBe(catalog("en")["hud.talk"]);
    expect(byId("hud-keys").textContent).toBe("⌥↩");
    // Her turn's own parts stay away, and nothing closes her at rest.
    expect(byId("hud-said").hidden).toBe(true);
    expect(byId("hud-close").hidden).toBe(true);
    expect(dots()).toHaveLength(4);
    expect(sizes(sent)).toEqual([
      { height: 32, width: SAYING },
      { height: 118, width: OPEN },
    ]);
  });

  it("comes down no narrower than it hangs beside a notch wider than any display has", () => {
    const { hud, sent } = mounted();
    laidOut(() => 32);
    // Even with something to say it is never wider than the shell makes a window.
    hud.show(rest({ ...working, top: { notch: 9999 } }));
    expect(sizes(sent)).toEqual([{ height: 32, width: 600 }]);
    fire("pointerenter");
    expect(sizes(sent).at(-1)).toEqual({ height: 32, width: 592 });
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
  });

  it("goes back up a moment after the pointer left, not at once", () => {
    const { hud, sent, waits, pass } = mounted();
    let tall = 32;
    laidOut(() => tall);
    hud.show(rest(working));
    tall = 118;
    fire("pointerenter");
    fire("pointerleave");
    expect(waits.map((wait) => wait.ms)).toEqual([LEAVE_MS]);
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    tall = 32;
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
    expect(byId("hud-body").hidden).toBe(true);
    expect(sizes(sent).at(-1)).toEqual({ height: 32, width: SAYING });
  });

  it("stays down when the pointer comes back before the moment passed", () => {
    const { hud, waits, pass } = mounted();
    hud.show(rest(working));
    fire("pointerenter");
    fire("pointerleave");
    fire("pointerenter");
    expect(waits[0]?.cancelled).toBe(true);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    // Crossing its edge again and again keeps one wait, the last.
    for (let i = 0; i < 5; i++) fire("pointerleave");
    expect(waits.filter((wait) => !wait.cancelled)).toHaveLength(1);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
  });

  it("comes down for the keyboard as for the pointer", () => {
    const { hud, pass } = mounted();
    hud.show(rest(working));
    fire("focusin", byId("hud-open"));
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    // From her to the way to talk: the focus left one and came to the other, it stays down.
    fire("focusout", byId("hud-open"));
    fire("focusin", byId("hud-write"));
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    fire("focusout", byId("hud-write"));
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
  });

  it("with nothing going on says only that a press opens the desk, and how to talk", () => {
    const { hud } = mounted();
    hud.show(rest());
    fire("pointerenter");
    // That she rests is already what the island is: no sentence for it, no count of none.
    expect(byId("hud-standing").hidden).toBe(true);
    expect(byId("hud-agents").hidden).toBe(true);
    expect(byId("hud-answers").hidden).toBe(true);
    expect(byId("hud-state").textContent).toBe(catalog("en")["hud.rest"]);
    expect(byId("hud-talk").hidden).toBe(false);
    // No shortcut held: no empty key cap.
    expect(byId("hud-keys").hidden).toBe(true);
  });

  it("shows the keys that summon her, cut where they would not be keys", () => {
    const { hud } = mounted();
    const keys = (value: unknown) => {
      hud.show(rest({ top: { keys: value } }));
      return { text: byId("hud-keys").textContent, hidden: byId("hud-keys").hidden };
    };
    fire("pointerenter");
    expect(keys("⌥↩")).toEqual({ text: "⌥↩", hidden: false });
    expect(keys("  Alt+Enter  ")).toEqual({ text: "Alt+Enter", hidden: false });
    expect(keys("   ")).toEqual({ text: "", hidden: true });
    expect(keys(42)).toEqual({ text: "", hidden: true });
    expect(keys(null)).toEqual({ text: "", hidden: true });
    expect(keys("Ctrl+Alt+Shift+Super+Enter+More").text).toHaveLength(24);
  });

  it("keeps a sentence too long for it whole for the layout to cut, in Korean too", () => {
    const { hud, sent } = mounted("ko");
    laidOut(() => 118);
    const line = "Codex, Claude Code, Gemini, OpenCode 및 다른 에이전트 열두 개가 일하는 중".repeat(
      6,
    );
    hud.show(rest({ ...working, lang: "ko", line, detail: "120개 중 119개 끝남" }));
    fire("pointerenter");
    expect(byId("hud-standing-line").textContent).toBe(line);
    expect(byId("hud-detail").textContent).toBe("120개 중 119개 끝남");
    expect(byId("hud-state").textContent).toBe("누르면 Desk");
    expect(byId("hud-agents").textContent).toBe("3 작업 중");
    expect(byId("hud-answers").textContent).toBe("답변 1");
    expect(byId("hud-field").getAttribute("placeholder")).toBe("Eris에게 여기서 바로 입력하세요");
    // However long the words, the island is as wide as the draft's and no wider.
    expect(sizes(sent).map((size) => size?.width)).toEqual([SAYING, OPEN]);
  });

  it("starts at rest again when it was hidden under the pointer", () => {
    // The desk came forward under the pointer: no pointerleave ever arrives for a hidden window.
    const { hud, waits, pass } = mounted();
    hud.show(rest(working));
    fire("pointerenter");
    fire("pointerleave");
    hud.show(null);
    expect(byId("hud").hidden).toBe(true);
    expect(waits[0]?.cancelled).toBe(true);
    hud.show(rest(working));
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
    // The wait that was pending does nothing when its time comes after all.
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
  });

  it("rests at once when its window is hidden under the pointer, and says so without a frame", () => {
    // A press on her brought the desk forward: the window hides with the pointer on it, and a
    // hidden page draws no frame. The next time it shows it is the simplest island already.
    const sent: Sent[] = [];
    const frames: Array<() => void> = [];
    const words = {
      t: (id: string) => String(catalog("en")[id] ?? id),
      load: async () => {},
      language: () => "en",
    };
    const hud = mountHud(document, (cmd, args) => sent.push(args ? [cmd, args] : [cmd]), words, {
      frame: (run: () => void) => frames.push(run),
      after: () => () => {},
    });
    let tall = 32;
    laidOut(() => tall);
    const hidden = (value: boolean) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    hud.show(rest(working));
    tall = 118;
    fire("pointerenter");
    for (const run of frames.splice(0)) run();
    expect(sizes(sent).at(-1)).toEqual({ height: 118, width: OPEN });
    tall = 32;
    hidden(true);
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
    // No frame ran, and the shell already knows the size to show it at.
    expect(sizes(sent).at(-1)).toEqual({ height: 32, width: SAYING });
    // Shown again, and hidden while at rest: nothing more to say.
    const said = sent.length;
    hidden(false);
    hidden(true);
    for (const run of frames.splice(0)) run();
    expect(sent).toHaveLength(said);
    hidden(false);
    // What held it was let go with it: the shell's next look brings it down anew.
    hud.over(true);
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
  });

  it("comes down when the shell saw the pointer on it, though the page heard none", () => {
    // The engine may pass no pointer on to a window that is not in front: the shell's look holds.
    const { hud, sent, waits, pass } = mounted();
    let tall = 32;
    laidOut(() => tall);
    hud.show(rest(working));
    tall = 118;
    for (let i = 0; i < 3; i++) hud.over(true);
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    expect(sizes(sent), "told three times, it came down once").toHaveLength(2);
    tall = 32;
    hud.over(false);
    expect(waits.map((wait) => wait.ms)).toEqual([LEAVE_MS]);
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
    // Only a plain yes is a yes.
    for (const word of ["true", 1, {}, null, undefined]) hud.over(word as never);
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
  });

  it("stays down while either the page or the shell still has the pointer on it", () => {
    const { hud, waits, pass } = mounted();
    hud.show(rest(working));
    fire("pointerenter");
    hud.over(true);
    // The engine takes the pointer back from a window that is not in front: no wait starts.
    fire("pointerleave");
    expect(waits).toHaveLength(0);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(true);
    // The other way round: the shell lost it, the page still has it.
    fire("pointerenter");
    hud.over(false);
    expect(waits).toHaveLength(0);
    fire("pointerleave");
    expect(waits).toHaveLength(1);
    pass();
    expect(byId("hud").hasAttribute("data-open")).toBe(false);
  });

  it("stays down through her turn whatever the pointer does, and rests again after it", () => {
    const { hud, pass } = mounted();
    hud.show(rest(working));
    fire("pointerenter");
    fire("pointerleave");
    // Her turn began before the moment passed: the island is hers, down, with its close button.
    hud.show(turn({ heard: "open notes", side: working.side }));
    pass();
    const root = byId("hud");
    expect(root.hasAttribute("data-open")).toBe(true);
    expect(root.hasAttribute("data-rest")).toBe(false);
    expect(byId("hud-state").textContent).toBe(catalog("en")["hud.listening"]);
    expect(byId("hud-close").hidden).toBe(false);
    expect(byId("hud-wave").hidden).toBe(false);
    expect(byId("hud-talk").hidden).toBe(true);
    expect(byId("hud-standing").hidden).toBe(true);
    // How many work is the dots' to say in her turn; that a question waits is still said.
    expect(byId("hud-agents").hidden).toBe(true);
    expect(byId("hud-answers").hidden).toBe(false);
    hud.show(turn({ ring: "done", line: "Opened Notes" }));
    expect(byId("hud-wave").hidden).toBe(true);
    expect(byId("hud-line").textContent).toBe("Opened Notes");
    // Her turn over, with the pointer long gone: the simplest island again.
    hud.show(rest(working));
    expect(root.hasAttribute("data-open")).toBe(false);
    expect(byId("hud-line").textContent).toBe("");
  });
});

describe("hud.html: a press on her (ADR 0846)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("opens the desk from where she is drawn, in the window's own points", () => {
    const { hud, sent } = mounted();
    hud.show(rest());
    byId("hud-orb").getBoundingClientRect = () =>
      ({ left: 12, top: 2, width: 28, height: 28 }) as DOMRect;
    byId("hud-open").click();
    expect(sent.at(-1)).toEqual(["hud_open", { x: 26, y: 16 }]);
    // Come down she is drawn elsewhere in a wider window: the desk hears that place.
    fire("pointerenter");
    byId("hud-orb").getBoundingClientRect = () =>
      ({ left: 12.5, top: 2, width: 28, height: 28 }) as DOMRect;
    byId("hud-open").click();
    expect(sent.at(-1)).toEqual(["hud_open", { x: 26.5, y: 16 }]);
  });

  it("opens the desk without a place when she has no box yet, and once for each press", () => {
    const { hud, sent } = mounted();
    hud.show(rest());
    byId("hud-open").click();
    byId("hud-open").click();
    expect(sent.filter(([cmd]) => cmd === "hud_open")).toEqual([["hud_open"], ["hud_open"]]);
    // Through her turn a press on her opens the desk too.
    hud.show(turn({ heard: "open" }));
    byId("hud-open").click();
    expect(sent.filter(([cmd]) => cmd === "hud_open")).toHaveLength(3);
  });

  it("opens the desk from nowhere else on it", () => {
    const { hud, sent } = mounted();
    hud.show(rest(working));
    fire("pointerenter");
    const others = "hud-talk hud-field hud-write hud-body hud-side hud-work hud".split(" ");
    for (const id of others) byId(id).click();
    expect(sent.filter(([cmd]) => cmd === "hud_open")).toHaveLength(0);
  });
});
