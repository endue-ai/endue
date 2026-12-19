// @vitest-environment jsdom
// Acceptance tests of #1262 (VC-04): the HUD's page (ui/hud.html) over other apps. It draws her
// ring, the words heard so far, the result line with the number to say set apart, and the choices;
// it moves its own window when dragged (the window's new place in screen points as the pointer
// moves, once more on release), asks for the top centre on a double-click, and buttons never start
// a drag. It has no bridge: everything goes to the desk as one of its `hud_*` commands.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { leftText, lineParts, mountHud } from "../ui/hud.js";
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

const view = (over: Record<string, unknown> = {}) => ({
  ring: "listening",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...over,
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;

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

describe("hud.html", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("is hidden with no view, and says it is ready once mounted", () => {
    const { sent } = mounted();
    expect(byId("hud").hidden).toBe(true);
    expect(sent[0]).toEqual(["hud_ready"]);
  });

  it("draws her ring and the words heard so far, then the result", () => {
    const { hud } = mounted();
    hud.show(view({ heard: "take a screenshot" }));
    expect(byId("hud").hidden).toBe(false);
    expect(byId("hud").dataset.ring).toBe("listening");
    expect(byId("hud-heard").textContent).toBe("take a screenshot");
    expect(byId("hud-state").textContent).toBe(catalog("en")["hud.listening"]);
    hud.show(view({ ring: "done", line: "“take a screenshot”" }));
    expect(byId("hud").dataset.ring).toBe("done");
    expect(byId("hud-heard").hidden).toBe(true);
    expect(byId("hud-line").textContent).toBe("“take a screenshot”");
    hud.show(null);
    expect(byId("hud").hidden).toBe(true);
  });

  it("sets the number to say apart while it waits for it", () => {
    const { hud } = mounted();
    hud.show(view({ ring: "asking", line: "Say “send 47”." }));
    const code = byId("hud-line").querySelector(".code");
    expect(code?.textContent).toBe("47");
    expect(byId("hud-line").textContent).toBe("Say “send 47”.");
    expect(lineParts("Say “send 47”.", "asking")).toEqual([
      { text: "Say “send ", code: false },
      { text: "47", code: true },
      { text: "”.", code: false },
    ]);
    // Only a line that waits for a number has one set apart.
    expect(lineParts("Opened 3 windows", "done")).toEqual([
      { text: "Opened 3 windows", code: false },
    ]);
  });

  it("draws each timer's label and time left", () => {
    // #1315 (JV-18): her promises' timers, counted down each second by the page itself.
    const sent: Sent[] = [];
    let now = 1_000_000;
    const ticks: (() => void)[] = [];
    let stopped = 0;
    const words = {
      t: (id: string) => catalog("ko")[id] ?? id,
      load: async () => {},
      language: () => "ko",
    };
    const hud = mountHud(document, (cmd, args) => sent.push(args ? [cmd, args] : [cmd]), words, {
      frame: (run: () => void) => run(),
      now: () => now,
      every: (_ms: number, run: () => void) => {
        ticks.push(run);
        return () => {
          stopped++;
        };
      },
    });
    hud.show(
      view({
        ring: "timer",
        timers: [
          { label: "라면 타이머", at: now + 3 * 60_000, length: 3 * 60_000 },
          { label: "1시간 타이머", at: now + 3_725_000, length: 3_725_000 },
        ],
      }),
    );
    expect(byId("hud").dataset.ring).toBe("timer");
    expect(byId("hud-state").textContent).toBe(catalog("ko")["hud.timer"]);
    const rows = [...byId("hud-timers").querySelectorAll("li")];
    expect(rows.map((r) => r.querySelector(".label")?.textContent)).toEqual([
      "라면 타이머",
      "1시간 타이머",
    ]);
    expect(rows.map((r) => r.querySelector(".left")?.textContent)).toEqual(["3:00", "1:02:05"]);
    now += 61_000;
    for (const tick of ticks) tick();
    expect(rows[0]?.querySelector(".left")?.textContent).toBe("1:59");
    // A timer past its end reads 0:00; none left stops the count.
    expect(leftText(-5000)).toBe("0:00");
    hud.show(view({ ring: "due", line: "라면 3분 타이머가 끝났어요." }));
    expect(byId("hud-timers").hidden).toBe(true);
    expect(stopped).toBe(1);
    expect(byId("hud-state").textContent).toBe(catalog("ko")["hud.due"]);
  });

  it("shows how many of her marks stay, and Clear asks the desk to clear them", () => {
    // ADR 0787: her teaching marks that stay on the screen.
    const { hud, sent } = mounted("ko");
    hud.show(view({ ring: "marks", lang: "ko", marks: 3 }));
    expect(byId("hud").dataset.ring).toBe("marks");
    expect(byId("hud-state").textContent).toBe(catalog("ko")["hud.marks"]);
    expect(byId("hud-marks").hidden).toBe(false);
    expect(byId("hud-marks").querySelector(".label")?.textContent).toBe("화면에 표시 3개");
    expect(byId("hud-unmark").textContent).toBe(catalog("ko")["hud.unmark"]);
    byId("hud-unmark").click();
    expect(sent.at(-1)).toEqual(["hud_unmark"]);
    hud.show(view({ ring: "listening" }));
    expect(byId("hud-marks").hidden).toBe(true);
  });

  it("shows the follow-up window's time for the page to count down", () => {
    const { hud } = mounted();
    hud.show(view({ follow: 8000, line: "“screenshot”", ring: "listening" }));
    expect(byId("hud").dataset.follow).toBe("on");
    expect(byId("hud").style.getPropertyValue("--hud-follow")).toBe("8000ms");
    hud.show(view({ ring: "thinking" }));
    expect(byId("hud").dataset.follow).toBeUndefined();
  });

  it("numbers the choices and picks one when pressed", () => {
    const { hud, sent } = mounted();
    hud.show(view({ ring: "asking", choices: ["Slack", "Stocks"] }));
    const items = [...byId("hud-choices").querySelectorAll("button")];
    expect(items.map((b) => b.textContent)).toEqual(["1Slack", "2Stocks"]);
    items[1]?.click();
    expect(sent.at(-1)).toEqual(["hud_pick", { n: 2 }]);
  });

  it("hides when closed", () => {
    const { hud, sent } = mounted();
    hud.show(view());
    byId("hud-close").click();
    expect(sent.at(-1)).toEqual(["hud_close"]);
    expect(byId("hud").hidden).toBe(true);
  });

  it("moves its window with the pointer and keeps the place on release", () => {
    const { hud, sent } = mounted();
    hud.show(view({ heard: "open" }));
    const root = byId("hud");
    pointer("pointerdown", root, { x: 30, y: 10, sx: 530, sy: 50 });
    pointer("pointermove", root, { x: 31, y: 10, sx: 531, sy: 50 });
    // A pointer that barely moved is a press, not a drag.
    expect(sent.some(([cmd]) => cmd === "hud_move")).toBe(false);
    pointer("pointermove", root, { x: 30, y: 10, sx: 640, sy: 300 });
    pointer("pointermove", root, { x: 30, y: 10, sx: 700, sy: 320 });
    pointer("pointerup", root, { x: 30, y: 10, sx: 710, sy: 330 });
    const moves = sent.filter(([cmd]) => cmd === "hud_move").map(([, args]) => args);
    expect(moves).toEqual([
      { x: 610, y: 290 },
      { x: 670, y: 310 },
    ]);
    expect(sent.at(-1)).toEqual(["hud_drop", { x: 680, y: 320 }]);
  });

  it("asks for the top centre on a double-click", () => {
    const { hud, sent } = mounted();
    hud.show(view());
    byId("hud").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(sent.at(-1)).toEqual(["hud_reset"]);
  });

  it("never starts a drag from a button", () => {
    const { hud, sent } = mounted();
    hud.show(view({ choices: ["Slack"] }));
    const button = byId("hud-choices").querySelector("button") as HTMLButtonElement;
    pointer("pointerdown", button, { x: 30, y: 40, sx: 530, sy: 80 });
    pointer("pointermove", button, { x: 30, y: 40, sx: 600, sy: 200 });
    pointer("pointerup", button, { x: 30, y: 40, sx: 600, sy: 200 });
    expect(sent.some(([cmd]) => cmd === "hud_move" || cmd === "hud_drop")).toBe(false);
  });

  it("tells the desk its height when it changes", () => {
    const { hud, sent } = mounted();
    let height = 72;
    Object.defineProperty(byId("hud"), "offsetHeight", { get: () => height });
    hud.show(view());
    height = 160;
    hud.show(view({ choices: ["a", "b", "c"] }));
    hud.show(view({ choices: ["a", "b", "c"], heard: "x" }));
    const sizes = sent.filter(([cmd]) => cmd === "hud_size").map(([, args]) => args);
    expect(sizes).toEqual([{ height: 72 }, { height: 160 }]);
  });

  it("says itself in the view's language", async () => {
    const { hud } = mounted();
    hud.show(view({ lang: "ko", ring: "thinking" }));
    await Promise.resolve();
    await Promise.resolve();
    expect(byId("hud-state").textContent).toBe(catalog("ko")["hud.thinking"]);
    expect(byId("hud-close").getAttribute("aria-label")).toBe(catalog("ko")["hud.close"]);
  });
  it("shows how far along her task is, with the kit's bar when the percentage is known (#1322)", () => {
    const { hud } = mounted();
    hud.show(view({ ring: "thinking", progress: { text: "1 of 3 · 33%", percent: 33 } }));
    expect(byId("hud-progress").hidden).toBe(false);
    expect(byId("hud-progress-text").textContent).toBe("1 of 3 · 33%");
    const bar = byId("hud-progress-bar") as HTMLProgressElement;
    expect(bar.hidden).toBe(false);
    expect(bar.value).toBe(33);
    expect(bar.getAttribute("aria-label")).toBe(catalog("en")["hud.progress"]);
    hud.show(view({ ring: "thinking", progress: { text: "Now: sorting." } }));
    expect(bar.hidden).toBe(true);
    hud.show(view({ ring: "speaking" }));
    expect(byId("hud-progress").hidden).toBe(true);
  });
  it("says she works behind the person, with the window's picture while it is covered (#1733)", () => {
    const { hud } = mounted();
    const picture = "data:image/png;base64,iVBORw0KGgo=";
    hud.show(view({ ring: "thinking", behind: { text: "Working behind in Numbers", picture } }));
    expect(byId("hud-behind").hidden).toBe(false);
    expect(byId("hud-behind-text").textContent).toBe("Working behind in Numbers");
    const img = byId("hud-behind-picture") as HTMLImageElement;
    expect(img.hidden).toBe(false);
    expect(img.getAttribute("src")).toBe(picture);
    expect(img.alt).toBe(catalog("en")["hud.behind.picture"]);
    hud.show(view({ ring: "thinking", behind: { text: "Working behind in Numbers" } }));
    expect(img.hidden).toBe(true);
    expect(img.getAttribute("src")).toBeNull();
    hud.show(view({ ring: "speaking" }));
    expect(byId("hud-behind").hidden).toBe(true);
  });
});
