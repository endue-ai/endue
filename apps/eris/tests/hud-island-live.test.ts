// @vitest-environment jsdom
// Acceptance tests of ADR 0873: her turn in the strip. While she thinks or works with nothing yet
// to read, answer or count down, the island does not come down: it grows sideways in the menu bar's
// strip with what she does, how long she has been at it, and three dots that wait with her.
// Listening, her answer, her choices and the pointer bring it down as one shape, each part coming in
// after the one before it. The odd cases: a turn with progress, a window behind, timers, marks or
// subtitles; a typed answer; a line typed with Listening off, which shows as a task of hers at rest;
// agents at work beside her; a notch wider than any display has; the clock across a minute; the
// pointer coming and going through the turn; the view gone while the clock runs; Korean on screen.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { LEAVE_MS, LIVE, mountHud, OPEN, REST } from "../ui/hud.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

type Sent = [string, Record<string, unknown>?];
type Tick = { ms: number; run: () => void; stopped: boolean };

function mounted(language = "en") {
  const sent: Sent[] = [];
  const ticks: Tick[] = [];
  const waits: Array<() => void> = [];
  let clock = 1_000_000;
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
    now: () => clock,
    every: (ms: number, run: () => void) => {
      const tick = { ms, run, stopped: false };
      ticks.push(tick);
      return () => {
        tick.stopped = true;
      };
    },
    after: (_ms: number, run: () => void) => {
      waits.push(run);
      return () => {};
    },
  });
  /** Let `ms` pass on the page's clock, each running timer firing once. */
  const later = (ms: number) => {
    clock += ms;
    for (const tick of ticks) if (!tick.stopped) tick.run();
  };
  const pass = () => {
    for (const run of waits.splice(0)) run();
  };
  return { hud, sent, ticks, later, pass };
}

const turn = (over: Record<string, unknown> = {}) => ({
  ring: "thinking",
  heard: "move my 3 pm to tomorrow",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const root = () => byId("hud");
const sizes = (sent: Sent[]) => sent.filter(([cmd]) => cmd === "hud_size").map(([, args]) => args);
const laidOut = (tall: () => number) =>
  Object.defineProperty(root(), "offsetHeight", { configurable: true, get: tall });
const fire = (type: string) => root().dispatchEvent(new Event(type));

describe("hud.html: her turn in the strip while she thinks or works (ADR 0873)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("stays in the strip, wider, with what she does, how long, and the dots that wait", () => {
    const { hud, sent } = mounted();
    laidOut(() => 32);
    hud.show(turn({ side: { working: 2 } }));
    expect(root().hasAttribute("data-live")).toBe(true);
    expect(root().hasAttribute("data-open")).toBe(false);
    expect(byId("hud-body").hidden).toBe(true);
    expect(byId("hud-live").hidden).toBe(false);
    expect(byId("hud-live-what").textContent).toBe(catalog("en")["hud.thinking"]);
    expect(byId("hud-live-since").textContent).toBe("0:00");
    expect(byId("hud-busy").hidden).toBe(false);
    // Nothing of the island come down shows in the strip: no name, no state, no close.
    for (const id of ["hud-name", "hud-state", "hud-close", "hud-now"])
      expect(byId(id).hidden, id).toBe(true);
    expect(sizes(sent)).toEqual([{ height: 32, width: LIVE }]);
    // Its clock is the page's to count; a reader of the screen hears what she does, not each second.
    expect(byId("hud-live-since").getAttribute("aria-hidden")).toBe("true");
    expect(byId("hud-busy").getAttribute("aria-hidden")).toBe("true");
  });

  it("says working as working", () => {
    const { hud } = mounted();
    hud.show(turn({ ring: "working", heard: "" }));
    expect(root().hasAttribute("data-live")).toBe(true);
    expect(byId("hud-live-what").textContent).toBe(catalog("en")["hud.working"]);
  });

  it("says what she is at in the desk's own words, where it has some", () => {
    const { hud } = mounted("ko");
    const state = "지민 님의 Eris와 맞추는 중";
    hud.show(turn({ ring: "working", heard: "", state, lang: "ko" }));
    expect(root().hasAttribute("data-live")).toBe(true);
    expect(byId("hud-live-what").textContent).toBe(state);
  });

  it("comes down to listen, goes up into the strip to think, and comes down with the answer", () => {
    const { hud, sent } = mounted();
    let tall = 76;
    laidOut(() => tall);
    hud.show(turn({ ring: "listening", heard: "move my" }));
    expect(root().hasAttribute("data-open")).toBe(true);
    expect(root().hasAttribute("data-live")).toBe(false);
    expect(byId("hud-wave").hidden).toBe(false);
    expect(byId("hud-live").hidden).toBe(true);
    tall = 32;
    hud.show(turn());
    expect(root().hasAttribute("data-open")).toBe(false);
    expect(byId("hud-said").hidden).toBe(true);
    tall = 118;
    hud.show(turn({ ring: "done", line: "Moved to tomorrow, 3 pm", choices: ["Undo"] }));
    expect(root().hasAttribute("data-open")).toBe(true);
    expect(byId("hud-live").hidden).toBe(true);
    expect(byId("hud-line").textContent).toBe("Moved to tomorrow, 3 pm");
    expect(sizes(sent)).toEqual([
      { height: 76, width: OPEN },
      { height: 32, width: LIVE },
      { height: 118, width: OPEN },
    ]);
  });

  it("counts how long she has been at it each second, past a minute, and from 0:00 each time", () => {
    const { hud, ticks, later } = mounted();
    hud.show(turn());
    expect(ticks).toHaveLength(1);
    expect(ticks[0]?.ms).toBe(1000);
    later(999);
    expect(byId("hud-live-since").textContent).toBe("0:00");
    later(1);
    expect(byId("hud-live-since").textContent).toBe("0:01");
    later(64_000);
    expect(byId("hud-live-since").textContent).toBe("1:05");
    // The same turn drawn again keeps its clock and starts no second one.
    hud.show(turn({ heard: "move my 3 pm to tomorrow morning" }));
    expect(byId("hud-live-since").textContent).toBe("1:05");
    expect(ticks.filter((tick) => !tick.stopped)).toHaveLength(1);
    // Out of the strip it stops; back in it counts from nothing.
    hud.show(turn({ ring: "listening" }));
    expect(ticks[0]?.stopped).toBe(true);
    hud.show(turn());
    expect(byId("hud-live-since").textContent).toBe("0:00");
    expect(ticks.filter((tick) => !tick.stopped)).toHaveLength(1);
  });

  it("stops its clock when the view goes, and when she rests", () => {
    const { hud, ticks } = mounted();
    hud.show(turn());
    hud.show(null);
    expect(ticks[0]?.stopped).toBe(true);
    expect(byId("hud-live").hidden).toBe(true);
    hud.show(turn());
    hud.show({ ...turn({ ring: "rest", heard: "", line: "Eris is resting" }), rest: true });
    expect(ticks[1]?.stopped).toBe(true);
    expect(root().hasAttribute("data-live")).toBe(false);
  });

  it("comes down for whatever needs the room under the strip", () => {
    const { hud } = mounted();
    const needs: Record<string, unknown>[] = [
      { line: "Two found" },
      { choices: ["One", "Two"] },
      { progress: { text: "1 of 3 · 33%", percent: 33 } },
      { behind: { text: "Working behind in Numbers" } },
      { timers: [{ label: "Tea", at: 2_000_000, length: 180_000 }] },
      { marks: 2 },
      { subtitles: { app: "Zoom", lines: [] } },
      { typed: true },
    ];
    for (const need of needs) {
      hud.show(turn(need));
      expect(root().hasAttribute("data-live"), JSON.stringify(need)).toBe(false);
      expect(root().hasAttribute("data-open"), JSON.stringify(need)).toBe(true);
    }
    // A turn of any other ring comes down as it always did.
    for (const ring of ["listening", "speaking", "done", "asking", "problem", "timer", "due"]) {
      hud.show(turn({ ring, line: ring === "listening" ? "" : "x" }));
      expect(root().hasAttribute("data-live"), ring).toBe(false);
    }
  });

  it("comes down under the pointer and goes back into the strip after it left", () => {
    const { hud, sent, pass } = mounted();
    laidOut(() => 32);
    hud.show(turn());
    fire("pointerenter");
    expect(root().hasAttribute("data-open")).toBe(true);
    expect(root().hasAttribute("data-live")).toBe(false);
    expect(byId("hud-said").hidden).toBe(false);
    expect(byId("hud-close").hidden).toBe(false);
    fire("pointerleave");
    expect(root().hasAttribute("data-open")).toBe(true);
    pass();
    expect(root().hasAttribute("data-live")).toBe(true);
    expect(sizes(sent).map((size) => size?.width)).toEqual([LIVE, OPEN, LIVE]);
    expect(LEAVE_MS).toBeGreaterThan(0);
  });

  it("goes on counting while the pointer holds it down", () => {
    const { hud, ticks, later, pass } = mounted();
    hud.show(turn());
    later(5000);
    fire("pointerenter");
    // Nothing shows the time now, so nothing counts it.
    expect(ticks.filter((tick) => !tick.stopped)).toHaveLength(0);
    later(2000);
    fire("pointerleave");
    pass();
    expect(byId("hud-live-since").textContent).toBe("0:07");
    expect(ticks.filter((tick) => !tick.stopped)).toHaveLength(1);
  });

  it("says a task of her own at rest the same way, as a line typed with Listening off is", () => {
    const { hud, sent, later, pass } = mounted();
    laidOut(() => 32);
    const task = (over: Record<string, unknown> = {}) => ({
      ...turn({ ring: "working", heard: "", line: "Eris is working" }),
      rest: true,
      work: [{ what: "Say hello to the team" }],
      ...over,
    });
    hud.show(task());
    expect(root().hasAttribute("data-live")).toBe(true);
    expect(root().hasAttribute("data-rest")).toBe(true);
    expect(byId("hud-live-what").textContent).toBe("Say hello to the team");
    expect(byId("hud-now").hidden).toBe(true);
    expect(byId("hud-busy").hidden).toBe(false);
    // What she does now says it better, in the same time.
    later(3000);
    hud.show(task({ work: [{ what: "Say hello to the team", now: "Thinking" }] }));
    expect(byId("hud-live-what").textContent).toBe("Thinking");
    expect(byId("hud-live-since").textContent).toBe("0:03");
    // The task ended and her answer is still to come: the line asked does not flash back.
    hud.show(task());
    expect(byId("hud-live-what").textContent).toBe("Thinking");
    // Under the pointer it is the island at rest come down: the row, and the field for the next line.
    fire("pointerenter");
    expect(root().hasAttribute("data-live")).toBe(false);
    expect(byId("hud-work").hidden).toBe(false);
    expect(byId("hud-talk").hidden).toBe(false);
    fire("pointerleave");
    pass();
    expect(root().hasAttribute("data-live")).toBe(true);
    // Her answer comes down whole.
    hud.show(turn({ ring: "done", heard: "", line: "Hello!", typed: true }));
    expect(root().hasAttribute("data-open")).toBe(true);
    expect(byId("hud-line").textContent).toBe("Hello!");
    expect(sizes(sent).map((size) => size?.width)).toEqual([LIVE, OPEN, LIVE, OPEN]);
  });

  it("stays at rest for the agents' work alone, and for a question that waits", () => {
    const { hud, ticks } = mounted();
    const view = { ...turn({ heard: "", line: "Codex is working" }), rest: true };
    const agents = [{ who: "Codex", what: "Tidy the invoices" }];
    for (const over of [
      { ring: "working", work: agents },
      { ring: "working", work: [] },
      { ring: "working" },
      { ring: "asking", work: [{ what: "Her own" }] },
      { ring: "rest", work: [{ what: "Her own" }] },
    ]) {
      hud.show({ ...view, ...over });
      expect(root().hasAttribute("data-live"), JSON.stringify(over)).toBe(false);
      expect(root().hasAttribute("data-open"), JSON.stringify(over)).toBe(false);
    }
    expect(ticks).toHaveLength(0);
    // Hers leads the agents': the strip says it, with their dots beside.
    hud.show({
      ...view,
      ring: "working",
      work: [{ what: "Her own" }, ...agents],
      side: { working: 1 },
    });
    expect(root().hasAttribute("data-live")).toBe(true);
    expect(byId("hud-dots").childElementCount).toBe(1);
  });

  it("grows beside a notch out of the middle, and never wider than the shell allows", () => {
    const { hud } = mounted();
    hud.show(turn({ top: { notch: 200, strip: 38 } }));
    // Each wing has room for "Thinking" and the clock, which 130 points do not.
    expect(root().style.getPropertyValue("--hud-wide")).toBe("536px");
    expect(root().style.getPropertyValue("--hud-strip")).toBe("38px");
    hud.show(turn({ top: { notch: 100 } }));
    expect(root().style.getPropertyValue("--hud-wide")).toBe(`${LIVE}px`);
    hud.show(turn({ top: { notch: 300 } }));
    expect(root().style.getPropertyValue("--hud-wide")).toBe("600px");
    hud.show(turn({ top: { notch: 4000 } }));
    expect(root().style.getPropertyValue("--hud-wide")).toBe("600px");
  });

  it("marks a change that widens it, for its edge to go out as the shell's does", () => {
    const { hud } = mounted();
    hud.show({ ...turn({ ring: "rest", heard: "", line: "" }), rest: true });
    expect(root().style.getPropertyValue("--hud-wide")).toBe(`${REST}px`);
    hud.show(turn());
    expect(root().hasAttribute("data-grow")).toBe(true);
    hud.show(turn({ ring: "listening" }));
    expect(root().hasAttribute("data-grow")).toBe(true);
    hud.show(turn());
    expect(root().hasAttribute("data-grow")).toBe(false);
    hud.show(turn());
    expect(root().hasAttribute("data-grow")).toBe(false);
  });

  it("numbers what shows under the strip in order, for each part to come in after the last", () => {
    const { hud } = mounted();
    hud.show(turn({ ring: "done", line: "Two found", choices: ["One", "Two"] }));
    const shown = [...byId("hud-body").children].filter((part) => !(part as HTMLElement).hidden);
    expect(shown.map((part) => part.id)).toEqual(["hud-said", "hud-choices"]);
    expect(shown.map((part) => (part as HTMLElement).style.getPropertyValue("--hud-i"))).toEqual([
      "0",
      "1",
    ]);
  });

  it("says what she does in the view's language, in Korean too", () => {
    const { hud } = mounted("ko");
    hud.show(turn({ lang: "ko" }));
    expect(byId("hud-live-what").textContent).toBe(catalog("ko")["hud.thinking"]);
    hud.show(turn({ lang: "ko", ring: "working" }));
    expect(byId("hud-live-what").textContent).toBe(catalog("ko")["hud.working"]);
  });
});

describe("hud.css and hud-turn.css: the strip and what comes in, which jsdom cannot lay out", () => {
  const sheet = (name: string) => readFileSync(join(import.meta.dirname, "../ui", name), "utf8");
  const island = sheet("hud.css");
  const hers = sheet("hud-turn.css");
  const rule = (css: string, selector: string) => {
    const at = css.indexOf(`\n${selector} {`);
    return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
  };
  const still = (css: string) =>
    /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";

  it("cuts what she does rather than let it spill past her wing", () => {
    for (const cut of [rule(hers, "#hud-live"), rule(hers, "#hud-live-what")]) {
      expect(cut).toContain("min-width: 0;");
      expect(cut).toContain("overflow: hidden;");
    }
    expect(rule(hers, "#hud-live-what")).toContain("text-overflow: ellipsis;");
    expect(rule(hers, "#hud-live-since")).toContain("font-variant-numeric: tabular-nums;");
  });

  it("gives the dots and the microphone's place to hers through a turn, and keeps them at rest", () => {
    const given = ["#hud-dots", "#hud-ear"].map(
      (mark) => `#hud[data-live]:not([data-rest]) ${mark}`,
    );
    expect(rule(hers, given.join(",\n"))).toContain("display: none;");
  });

  it("brings each part in after the last, and the edge out a little past when it widens", () => {
    expect(rule(island, "#hud-body > *")).toContain("var(--hud-i, 0)");
    expect(rule(island, "#hud[data-grow] #hud-wing")).toContain("linear(");
  });

  it("moves none of it under reduced motion", () => {
    for (const part of ["#hud-body > *", "#hud-name", "#hud-state", "#hud-close"])
      expect(still(island)).toContain(part);
    for (const part of ["#hud-live", "#hud-busy", "#hud-busy i"])
      expect(still(hers)).toContain(part);
    expect(still(island)).toContain("#hud-wing");
    expect(still(island)).toContain("transition: none;");
  });
});
