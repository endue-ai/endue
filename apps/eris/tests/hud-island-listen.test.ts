// @vitest-environment jsdom
// Acceptance tests of ADR 0918 and ADR 0920 on the island's page (ui/hud.html). While Listening is
// on, the island comes down once for her turn and keeps one shape through it: it does not go up into
// the strip while she thinks and come back down with her answer, which flickered each time the
// person spoke. Before and after it she rests in the strip (ADR 0968, hud-island-folded.test.ts).
// Her question that waits shows Allow and Don't allow under it, and a press names the question it
// answers. The odd cases: a line heard and dropped, the pointer coming and going through the turn,
// Listening deaf, a question at rest with Listening off, buttons with no words, a question that
// left, a press on a hidden island, Korean on screen.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mountHud, OPEN, REST } from "../ui/hud.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

type Sent = [string, Record<string, unknown>?];

function mounted(language = "en") {
  const sent: Sent[] = [];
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
    now: () => 1_000_000,
    every: () => () => {},
    after: (_ms: number, run: () => void) => {
      run();
      return () => {};
    },
  });
  const of = (cmd: string) => sent.filter(([c]) => c === cmd).map(([, args]) => args);
  return { hud, sent, of };
}

const view = (over: Record<string, unknown> = {}) => ({
  ring: "listening",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});
const rest = (over: Record<string, unknown> = {}) =>
  view({ ring: "rest", line: "Eris is resting", rest: true, ...over });
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const root = () => byId("hud");
const open = () => root().hasAttribute("data-open");
const live = () => root().hasAttribute("data-live");
const sizes = (sent: Sent[]) => sent.filter(([cmd]) => cmd === "hud_size").map(([, args]) => args);
const laidOut = (tall: () => number) =>
  Object.defineProperty(root(), "offsetHeight", { configurable: true, get: tall });

describe("hud.html: Listening keeps the island down through her turn (ADR 0918)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("comes down once, through listening, thinking and her answer, and folds once she rests", () => {
    const { hud, sent } = mounted();
    laidOut(() => (open() ? 120 : 32));
    const ear = "hearing";
    hud.show(rest({ ear }));
    expect(open()).toBe(false);
    const turn = [
      view({ ear, heard: "move my" }),
      view({ ear, heard: "move my 3 pm to tomorrow" }),
      view({ ear, ring: "thinking", heard: "move my 3 pm to tomorrow" }),
      view({ ear, ring: "speaking", line: "Moved to tomorrow, 3 pm" }),
      view({ ear, ring: "done", line: "Moved to tomorrow, 3 pm" }),
    ];
    for (const step of turn) {
      hud.show(step);
      expect(open(), step.ring).toBe(true);
      expect(live(), step.ring).toBe(false);
      expect(byId("hud-live").hidden, step.ring).toBe(true);
    }
    hud.show(rest({ ear }));
    expect(open()).toBe(false);
    // The window widens once and narrows once: it never goes into the strip and back meanwhile.
    expect(sizes(sent).map((s) => s?.width)).toEqual([REST, OPEN, REST]);
  });

  it("keeps what it heard under her while she thinks, and says she thinks", () => {
    const { hud } = mounted();
    hud.show(view({ ear: "hearing", ring: "thinking", heard: "move my 3 pm to tomorrow" }));
    expect(byId("hud-heard").textContent).toBe("move my 3 pm to tomorrow");
    expect(byId("hud-said").hidden).toBe(false);
    expect(byId("hud-state").textContent).toBe(catalog("en")["hud.thinking"]);
    // Her ear is said through the turn too, the same line as at rest.
    expect(byId("hud-ear-line").textContent).toBe(catalog("en")["hud.ear.hearing"]);
  });

  it("stays down until a line heard and dropped is over, and with an ear that cannot hear", () => {
    const { hud } = mounted();
    for (const ear of ["hearing", "deaf"]) {
      hud.show(rest({ ear }));
      hud.show(view({ ear, heard: "uh" }));
      expect(open(), ear).toBe(true);
      hud.show(view({ ear, ring: "thinking", heard: "uh" }));
      expect(open(), ear).toBe(true);
      expect(live(), ear).toBe(false);
      hud.show(rest({ ear }));
      expect(open(), ear).toBe(false);
    }
  });

  it("stays down whatever the pointer does through the turn", () => {
    const { hud } = mounted();
    hud.show(view({ ear: "hearing", ring: "thinking", heard: "open notes" }));
    hud.over(true);
    expect(open()).toBe(true);
    hud.over(false);
    expect(open()).toBe(true);
    expect(live()).toBe(false);
  });

  it("with Listening off still thinks in the strip, as before", () => {
    const { hud } = mounted();
    hud.show(view({ ear: "off", ring: "thinking", heard: "open notes" }));
    expect(live()).toBe(true);
    expect(open()).toBe(false);
    hud.show(view({ ring: "thinking", heard: "open notes" }));
    expect(live()).toBe(true);
  });
});

describe("hud.html: her question answered with a press (ADR 0920)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  const answers = { id: "approval:c1", yes: "Allow", no: "Don't allow" };
  const asking = (over: Record<string, unknown> = {}) =>
    view({ ring: "thinking", line: "Computer use: bring the browser forward. Go ahead?", ...over });

  it("shows Allow first and Don't allow under her question, and a press names the question", () => {
    const { hud, of } = mounted();
    hud.show(asking({ answers }));
    expect(open()).toBe(true);
    expect(byId("hud-reply").hidden).toBe(false);
    expect(byId("hud-yes").textContent).toBe("Allow");
    expect(byId("hud-no").textContent).toBe("Don't allow");
    expect(byId("hud-yes").classList.contains("desk-btn-primary")).toBe(true);
    expect(byId("hud-no").classList.contains("desk-btn-primary")).toBe(false);
    expect(byId("hud-reply").getAttribute("aria-label")).toBe(catalog("en")["hud.reply"]);
    byId("hud-yes").click();
    byId("hud-no").click();
    expect(of("hud_answer")).toEqual([
      { id: "approval:c1", yes: true },
      { id: "approval:c1", yes: false },
    ]);
  });

  it("comes down for a question at rest though Listening is off, and stays out of the strip", () => {
    const { hud } = mounted();
    hud.show(rest({ ring: "asking", ear: "off", line: "Go ahead?", answers }));
    expect(open()).toBe(true);
    expect(byId("hud-reply").hidden).toBe(false);
    // A question with nothing else to read in her turn does not go up into the strip either.
    hud.show(view({ ring: "thinking", answers }));
    expect(live()).toBe(false);
    expect(byId("hud-reply").hidden).toBe(false);
  });

  it("takes the buttons away once the question is answered, and a press then sends nothing", () => {
    const { hud, of } = mounted();
    hud.show(asking({ answers }));
    hud.show(asking({ line: "Done." }));
    expect(byId("hud-reply").hidden).toBe(true);
    byId("hud-yes").click();
    hud.show(null);
    byId("hud-no").click();
    expect(of("hud_answer")).toEqual([]);
  });

  it("names the newest question in front when another takes its place", () => {
    const { hud, of } = mounted();
    hud.show(asking({ answers }));
    hud.show(asking({ answers: { ...answers, id: "held:r2" } }));
    byId("hud-yes").click();
    expect(of("hud_answer")).toEqual([{ id: "held:r2", yes: true }]);
  });

  it("shows no buttons without both words or an id", () => {
    const { hud } = mounted();
    for (const bad of [
      { ...answers, id: "" },
      { ...answers, yes: "" },
      { ...answers, no: "" },
    ]) {
      hud.show(asking({ answers: bad }));
      expect(byId("hud-reply").hidden, JSON.stringify(bad)).toBe(true);
    }
  });

  it("draws the buttons in Korean, as the runtime names them", () => {
    const { hud } = mounted("ko");
    hud.show(asking({ answers: { id: "approval:c1", yes: "허용", no: "허용 안 함" } }));
    expect(byId("hud-yes").textContent).toBe("허용");
    expect(byId("hud-no").textContent).toBe("허용 안 함");
    expect(byId("hud-reply").getAttribute("aria-label")).toBe(catalog("ko")["hud.reply"]);
  });
});
