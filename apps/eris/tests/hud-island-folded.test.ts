// @vitest-environment jsdom
// Acceptance tests of ADR 0968 on the island's page (ui/hud.html): at rest it is folded in the
// strip, Listening on, deaf or off, and comes down for her turn, for a question, under the pointer
// or for the keys. Under the pointer there is no field: the Type button, her shortcut and the tray
// bring it out, and it goes with the island. The odd cases: her own task while Listening is on, a
// question answered elsewhere, no shortcut held, a line left half typed, the pointer gone while the
// keys are still here, an answer to a line typed here, a view with nothing for the foot to say, a
// second draw as it widens, each language's word on the button.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mountHud, OPEN, REST } from "../ui/hud.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

type Sent = [string, Record<string, unknown>?];

function mounted(language = "en") {
  const sent: Sent[] = [];
  const waits: Array<{ run: () => void; cancelled: boolean }> = [];
  const words = {
    t: (id: string, params: Record<string, string | number> = {}) =>
      String(catalog(language)[id] ?? id).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")),
    load: async () => {},
    language: () => language,
  };
  const hud = mountHud(document, (cmd, args) => sent.push(args ? [cmd, args] : [cmd]), words, {
    frame: (run: () => void) => run(),
    after: (_ms: number, run: () => void) => {
      const wait = { run, cancelled: false };
      waits.push(wait);
      return () => {
        wait.cancelled = true;
      };
    },
  });
  /** The moment after which the island goes back up passed. */
  const pass = () => {
    for (const wait of waits.splice(0)) if (!wait.cancelled) wait.run();
  };
  const of = (cmd: string) => sent.filter(([name]) => name === cmd).map(([, args]) => args);
  return { hud, of, pass };
}

const turn = (over: Record<string, unknown> = {}) => ({
  ring: "listening",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});
const rest = (over: Record<string, unknown> = {}) =>
  turn({ ring: "rest", line: "Eris is resting", rest: true, ear: "hearing", ...over });
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const field = () => byId("hud-field") as HTMLInputElement;
const has = (name: string) => byId("hud").hasAttribute(name);
const open = () => has("data-open");
/** What of the way to type shows: the row, the field in it, the button and its word. */
const foot = () => ({
  row: !byId("hud-foot").hidden && !byId("hud-talk").hidden,
  field: !field().hidden,
  button: !byId("hud-write").hidden,
  word: byId("hud-write-word").hidden ? "" : byId("hud-write-word").textContent,
});

beforeEach(() => {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  Object.defineProperty(byId("hud"), "offsetHeight", {
    configurable: true,
    get: () => (open() ? 80 : 32),
  });
});

describe("the island at rest", () => {
  it("is folded in the strip whatever Listening says, with a small microphone while it is on", () => {
    const { hud, of } = mounted();
    for (const ear of ["hearing", "deaf", "off", undefined]) {
      hud.show(rest({ ear }));
      expect(open(), String(ear)).toBe(false);
      expect(byId("hud-body").hidden, String(ear)).toBe(true);
      expect(byId("hud-ear").hidden, String(ear)).toBe(ear !== "hearing" && ear !== "deaf");
    }
    expect(of("hud_size")).toEqual([{ height: 32, width: REST }]);
  });

  it("says a task of her own in the strip though Listening is on, and does not come down for it", () => {
    const { hud } = mounted();
    const work = [{ what: "Tidy the invoices", now: "Reading 12 files" }];
    hud.show(rest({ ring: "working", line: "Eris working", work }));
    expect(open()).toBe(false);
    expect(has("data-live")).toBe(true);
    expect(byId("hud-live-what").textContent).toBe("Reading 12 files");
    hud.show(rest({ ring: "asking", line: "Codex asks you", work }));
    expect(open()).toBe(false);
    expect(byId("hud-now").textContent).toBe("Codex asks you");
  });

  it("comes down by itself for a question that takes a press, and folds once it is answered", () => {
    const { hud } = mounted();
    const answers = { id: "approval:a-1", yes: "Allow", no: "Don't allow" };
    hud.show(rest());
    hud.show(rest({ ring: "asking", line: "Go ahead?", answers }));
    expect(open()).toBe(true);
    expect(byId("hud-reply").hidden).toBe(false);
    // The keys are not asked for, and no field stands under the buttons.
    expect(foot()).toMatchObject({ row: true, field: false });
    hud.show(rest());
    expect(open()).toBe(false);
  });
});

describe("the way to type to her", () => {
  it("is a button beside Listening's under the pointer, not a field", () => {
    const { hud, of } = mounted();
    hud.show(rest({ top: { keys: "⌥↩" } }));
    hud.over(true);
    expect(open()).toBe(true);
    expect(foot()).toEqual({ row: true, field: false, button: true, word: "Type" });
    expect(byId("hud-keys").textContent).toBe("⌥↩");
    expect(byId("hud-write").getAttribute("aria-label")).toBe(catalog("en")["hud.talk"]);
    expect(byId("hud-listen").hidden).toBe(false);
    expect(of("hud_type")).toEqual([]);
  });

  it("asks for the keys when pressed, and the field that takes them comes out", () => {
    const { hud, of } = mounted();
    hud.show(rest({ top: { keys: "⌥↩" } }));
    hud.over(true);
    byId("hud-write").click();
    expect(of("hud_type")).toEqual([{ on: true }]);
    // Until the shell gave them the field is not there: a key meant for the app stays the app's.
    expect(foot().field).toBe(false);
    hud.type(true);
    expect(document.activeElement).toBe(field());
    // Beside the field the button is only its keys, and gives them back as the shortcut does.
    expect(foot()).toEqual({ row: true, field: true, button: true, word: "" });
    byId("hud-write").click();
    expect(of("hud_type")).toEqual([{ on: true }, { on: false }]);
    hud.type(false);
    expect(document.activeElement).not.toBe(field());
    expect(foot().field).toBe(true);
  });

  it("needs no button beside the field when no shortcut is held", () => {
    const { hud } = mounted();
    for (const keys of [undefined, "", "  ", 7]) {
      hud.show(rest({ top: { keys } }));
      hud.over(true);
      expect(foot(), String(keys)).toMatchObject({ button: true, word: "Type" });
      hud.type(true);
      expect(foot(), String(keys)).toMatchObject({ field: true, button: false });
      hud.show(null);
    }
  });

  it("goes with the island, and what was half typed is there the next time", () => {
    const { hud, pass } = mounted();
    hud.show(rest());
    hud.over(true);
    hud.type(true);
    field().value = "half a thought";
    // The pointer goes first: the keys still hold the island down, field and all.
    hud.over(false);
    pass();
    expect(foot()).toMatchObject({ row: true, field: true });
    hud.type(false);
    pass();
    expect(open()).toBe(false);
    hud.over(true);
    expect(foot()).toMatchObject({ row: true, field: false });
    hud.type(true);
    expect(field().value).toBe("half a thought");
  });

  it("comes down with the field for her shortcut, with no pointer near, and says that it widens", () => {
    const { hud, of } = mounted();
    hud.show(rest());
    hud.type(true);
    expect(open()).toBe(true);
    expect(document.activeElement).toBe(field());
    expect(of("hud_size").at(-1)).toEqual({ height: 80, width: OPEN });
    // It is drawn twice for one press: the second time it still widens, a little past and back.
    expect(has("data-grow")).toBe(true);
    hud.show(rest());
    expect(has("data-grow")).toBe(true);
  });

  it("stands under her answer to a line typed here, for the next one", () => {
    const { hud } = mounted();
    hud.show(turn({ ring: "done", line: "Moved to 4 pm", typed: true, ear: "hearing" }));
    expect(foot()).toMatchObject({ row: true, field: true });
    // Any other turn of hers takes no line; only the sentence about Listening is left.
    hud.show(turn({ ring: "done", line: "Moved to 4 pm", ear: "hearing" }));
    expect(foot()).toMatchObject({ row: false, field: false });
    expect(byId("hud-foot").hidden).toBe(false);
    hud.show(turn({ ring: "done", line: "Moved to 4 pm" }));
    expect(byId("hud-foot").hidden).toBe(true);
  });

  it("has a word of its own, short enough for the row, in every language of the desk", () => {
    for (const lang of ["en", "ko", "ja", "zh", "fr", "de"]) {
      const { hud } = mounted(lang);
      hud.show(rest({ lang }));
      hud.over(true);
      const { word } = foot();
      expect(word, lang).toBeTruthy();
      expect([...String(word)].length, lang).toBeLessThanOrEqual(10);
      hud.show(null);
    }
  });
});
