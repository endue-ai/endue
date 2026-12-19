// @vitest-environment jsdom
// Acceptance tests of ADR 0832: the HUD's page at rest is Eris's island. It shows the desk's one
// sentence for how she stands (she rests, who works, whose question waits) with what goes after
// it, as a capsule whose width it tells the shell; Open endue takes the close button's place for
// assistive technology; a press on the island that never became a drag, or on Open endue, asks
// the desk to open (`hud_open`), a drag still moves the window, and a double-click moves nothing;
// her turn takes the island's place again with its close button and the window's full width.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mountHud } from "../ui/hud.js";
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
  });
  return { hud, sent };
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

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const opens = (sent: Sent[]) => sent.filter(([cmd]) => cmd === "hud_open").length;

const pointer = (
  type: string,
  target: Element,
  at: { x: number; y: number; sx: number; sy: number },
) =>
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      button: 0,
      clientX: at.x,
      clientY: at.y,
      screenX: at.sx,
      screenY: at.sy,
    }),
  );

describe("hud.html at rest (ADR 0832)", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("says the desk's sentence for how she stands, with Open endue where the close button was", () => {
    const { hud } = mounted();
    hud.show(rest());
    const root = byId("hud");
    expect(root.hidden).toBe(false);
    expect(root.dataset.ring).toBe("rest");
    expect(root.hasAttribute("data-rest")).toBe(true);
    expect(byId("hud-state").textContent).toBe("Eris is resting");
    expect(byId("hud-detail").hidden).toBe(true);
    expect(root.title).toBe(catalog("en")["hud.restHint"]);
    expect(byId("hud-close").hidden).toBe(true);
    expect(byId("hud-open").hidden).toBe(false);
    expect(byId("hud-open").textContent).toBe(catalog("en")["hud.open"]);
    expect(byId("hud-line").hidden).toBe(true);
    expect(byId("hud-line").textContent).toBe("");
  });

  it("says who works with how much has ended after it, and whose question waits", () => {
    const { hud } = mounted("ko");
    const working = { ring: "working", lang: "ko", line: "Codex 및 Claude Code 일하는 중" };
    hud.show(rest({ ...working, detail: "3개 중 1개 끝남" }));
    expect(byId("hud").dataset.ring).toBe("working");
    expect(byId("hud-state").textContent).toBe("Codex 및 Claude Code 일하는 중");
    expect(byId("hud-detail").hidden).toBe(false);
    expect(byId("hud-detail").textContent).toBe("3개 중 1개 끝남");
    // A number in the sentence is not a number to say: nothing is set apart.
    hud.show(rest({ ring: "asking", lang: "ko", line: "답을 기다리는 질문 12개", waiting: 12 }));
    expect(byId("hud").dataset.ring).toBe("asking");
    expect(byId("hud-state").textContent).toBe("답을 기다리는 질문 12개");
    expect(byId("hud-detail").hidden).toBe(true);
    expect(document.querySelector("#hud .code")).toBeNull();
  });

  it("tells the shell how wide the island is, and nothing of a width for her turn", () => {
    const { hud, sent } = mounted();
    const root = byId("hud");
    Object.defineProperty(root, "offsetHeight", { configurable: true, get: () => 30 });
    let lifted = false;
    root.getBoundingClientRect = () => {
      // Measured with the window's width out of the way.
      lifted = root.hasAttribute("data-measure");
      return { width: 171.2 } as DOMRect;
    };
    hud.show(rest());
    expect(lifted).toBe(true);
    expect(root.hasAttribute("data-measure")).toBe(false);
    expect(sent.at(-1)).toEqual(["hud_size", { height: 30, width: 172 }]);
    // The same size again says nothing.
    const said = sent.length;
    hud.show(rest());
    expect(sent).toHaveLength(said);
    hud.show({ ...rest(), ring: "listening", rest: undefined, line: "" });
    expect(sent.at(-1)).toEqual(["hud_size", { height: 30 }]);
  });

  it("opens the desk on a press that never became a drag, and on Open endue", () => {
    const { hud, sent } = mounted();
    hud.show(rest());
    const root = byId("hud");
    pointer("pointerdown", root, { x: 30, y: 10, sx: 530, sy: 50 });
    pointer("pointermove", root, { x: 31, y: 10, sx: 531, sy: 50 });
    pointer("pointerup", root, { x: 31, y: 10, sx: 531, sy: 50 });
    expect(opens(sent)).toBe(1);
    byId("hud-open").click();
    expect(opens(sent)).toBe(2);
    // A press on the button itself is the button's alone.
    const button = byId("hud-open");
    pointer("pointerdown", button, { x: 300, y: 10, sx: 800, sy: 50 });
    pointer("pointerup", button, { x: 300, y: 10, sx: 800, sy: 50 });
    expect(opens(sent)).toBe(2);
  });

  it("still moves when dragged, and opens nothing then", () => {
    const { hud, sent } = mounted();
    hud.show(rest());
    const root = byId("hud");
    pointer("pointerdown", root, { x: 30, y: 10, sx: 530, sy: 50 });
    pointer("pointermove", root, { x: 30, y: 10, sx: 640, sy: 300 });
    pointer("pointerup", root, { x: 30, y: 10, sx: 650, sy: 310 });
    expect(sent.at(-1)).toEqual(["hud_drop", { x: 620, y: 300 }]);
    expect(opens(sent)).toBe(0);
    // A press let go without a release (the pointer was taken away) opens nothing either.
    pointer("pointerdown", root, { x: 30, y: 10, sx: 530, sy: 50 });
    pointer("pointercancel", root, { x: 30, y: 10, sx: 530, sy: 50 });
    expect(opens(sent)).toBe(0);
  });

  it("moves nothing on a double-click: the first press already opened the desk", () => {
    const { hud, sent } = mounted();
    hud.show(rest());
    byId("hud").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(sent.some(([cmd]) => cmd === "hud_reset")).toBe(false);
  });

  it("gives its place back to her turn, where a press opens nothing", () => {
    const { hud, sent } = mounted();
    hud.show(rest());
    hud.show({ ...rest(), ring: "listening", rest: undefined, heard: "open notes" });
    const root = byId("hud");
    expect(root.hasAttribute("data-rest")).toBe(false);
    expect(byId("hud-state").textContent).toBe(catalog("en")["hud.listening"]);
    expect(root.title).toBe(catalog("en")["hud.move"]);
    expect(byId("hud-close").hidden).toBe(false);
    expect(byId("hud-open").hidden).toBe(true);
    pointer("pointerdown", root, { x: 30, y: 10, sx: 530, sy: 50 });
    pointer("pointerup", root, { x: 30, y: 10, sx: 530, sy: 50 });
    expect(opens(sent)).toBe(0);
  });
});
