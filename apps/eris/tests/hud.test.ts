// @vitest-environment jsdom
// Acceptance tests of #1262 (VC-04): the island's page (ui/hud.html) through her spoken turn. It
// draws her, the words heard so far, the result line with the number to say set apart, and the
// choices; it tells the desk its size, and nothing it does moves its window (ADR 0846). It has no
// bridge: everything goes to the desk as one of its `hud_*` commands. At rest and under the
// pointer: hud-island.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { leftText, lineParts, mountHud, OPEN } from "../ui/hud.js";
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

describe("hud.html", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("links every stylesheet it is drawn with, each a file of the app", () => {
    // The island's own, her turn's and what it says at rest: one left out draws that part unstyled.
    const sheets = [...html.matchAll(/<link rel="stylesheet" href="\.\/([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(sheets).toEqual(["hud.css", "hud-turn.css", "hud-rest.css"]);
    for (const sheet of sheets)
      expect(readFileSync(join(import.meta.dirname, "../ui", String(sheet)), "utf8")).not.toBe("");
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

  it("sets apart no other number of a question: none where a yes answers it", () => {
    const { hud } = mounted("ko");
    const apart = () => [...byId("hud-line").querySelectorAll(".code")].map((b) => b.textContent);
    const answers = { id: "approval:c1", yes: "허용", no: "허용 안 함" };
    const question =
      "웹 페이지 조작: 11st.co.kr에서 “24시간 특가 99,000원” 버튼 누르기. 진행할까요?";
    hud.show(view({ ring: "asking", line: question, answers }));
    expect(byId("hud-line").textContent).toBe(question);
    expect(apart()).toEqual([]);
    const costly = `${question} 확인 숫자: 42`;
    hud.show(view({ ring: "asking", line: costly, answers: { ...answers, code: 42 } }));
    expect(byId("hud-line").textContent).toBe(costly);
    expect(apart()).toEqual(["42"]);
    // The number itself, not one it is a part of.
    expect(lineParts("142원, 4200원, 42", "asking", 42).filter((p) => p.code)).toEqual([
      { text: "42", code: true },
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

  it("moves nothing: a drag and a double-click on it say nothing to the desk (ADR 0846)", () => {
    const { hud, sent } = mounted();
    hud.show(view({ heard: "open", choices: ["Slack"] }));
    const root = byId("hud");
    const said = sent.length;
    const at = (type: string, x: number, y: number) =>
      root.dispatchEvent(
        new MouseEvent(type, { bubbles: true, button: 0, screenX: x, screenY: y }),
      );
    at("pointerdown", 530, 50);
    at("pointermove", 640, 300);
    at("pointermove", 700, 320);
    at("pointerup", 710, 330);
    root.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(sent).toHaveLength(said);
    for (const gone of ["hud_move", "hud_drop", "hud_reset"])
      expect(sent.some(([cmd]) => cmd === gone)).toBe(false);
  });

  it("tells the desk its size when it changes: her turn is as wide as the island come down", () => {
    const { hud, sent } = mounted();
    let height = 72;
    Object.defineProperty(byId("hud"), "offsetHeight", { get: () => height });
    hud.show(view());
    height = 160;
    hud.show(view({ choices: ["a", "b", "c"] }));
    hud.show(view({ choices: ["a", "b", "c"], heard: "x" }));
    const sizes = sent.filter(([cmd]) => cmd === "hud_size").map(([, args]) => args);
    expect(sizes).toEqual([
      { height: 72, width: OPEN },
      { height: 160, width: OPEN },
    ]);
  });

  it("says nothing of a size while it has none to measure", () => {
    // A page not laid out yet (hidden window, first frame) measures nothing: no size of zero.
    const { hud, sent } = mounted();
    hud.show(view());
    hud.show(view({ heard: "x" }));
    expect(sent.some(([cmd]) => cmd === "hud_size")).toBe(false);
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
