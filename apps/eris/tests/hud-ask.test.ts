// @vitest-environment jsdom
// A question of its own kind on the island (ADR 0951): the things it is about, the words of its own
// buttons, and the seconds before what was agreed to goes ahead, with what stops it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { countdownOf, drawFacts, FACTS } from "../ui/hud-ask.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const send = () => {};
const t = (id: string, params: Record<string, string | number> = {}) =>
  String(catalog("ko")[id] ?? id).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ""));

beforeEach(() => {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
});

describe("what a question is about", () => {
  const list = () => byId("hud-facts");
  const texts = () => [...list().querySelectorAll("li")].map((li) => li.textContent);

  it("lists each thing with its value, as text and nothing else", () => {
    drawFacts(
      document,
      list(),
      [{ label: "견적서 40석 · 12개월", value: "15,120,000원" }, { label: "<img src=x>" }],
      send,
    );
    expect(texts()).toEqual(["견적서 40석 · 12개월15,120,000원", "<img src=x>"]);
    expect(list().querySelector("img")).toBeNull();
    expect(list().hidden).toBe(false);
  });

  it("a value that opens the rest of it is a press: what it opens first, then the desk", () => {
    const sent: unknown[] = [];
    drawFacts(
      document,
      list(),
      [
        { label: "소담 · 을지로", value: "4명 · 이하늘" },
        { label: "통화 1분 4초", value: "글로 남긴 통화 보기", open: true },
        { label: "소리", open: true },
      ],
      (cmd, args) => sent.push([cmd, args]),
    );
    for (const value of list().querySelectorAll<HTMLElement>(".value")) value.click();
    expect([...list().querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "글로 남긴 통화 보기",
    ]);
    expect(sent).toEqual([
      ["hud_pick", { n: 2 }],
      ["hud_open", undefined],
    ]);
  });

  it("is hidden with none, and shows no more than the island has room for", () => {
    drawFacts(document, list(), Array(9).fill({ label: "x", value: "y" }), send);
    expect(texts()).toHaveLength(FACTS);
    for (const none of [undefined, [], "x", [{ label: "" }, null]]) {
      drawFacts(document, list(), none as never, send);
      expect(list().hidden).toBe(true);
      expect(texts()).toEqual([]);
    }
  });
});

describe("the seconds before it goes", () => {
  const box = () => byId("hud-countdown");
  const label = () => box().querySelector(".label")?.textContent;
  const mounted = () => {
    let now = 10_000;
    const ticks = new Set<() => void>();
    const draw = countdownOf(
      box(),
      t,
      () => now,
      (_, run) => {
        ticks.add(run);
        return () => ticks.delete(run);
      },
    );
    const pass = (ms: number) => {
      now += ms;
      for (const tick of [...ticks]) tick();
    };
    return { draw, pass, ticks };
  };

  it("counts down and never says none are left while it still runs", () => {
    const { draw, pass } = mounted();
    draw({ at: 13_000, length: 3000 }, true);
    expect(box().hidden).toBe(false);
    expect(label()).toBe("3초 뒤 보냅니다 · “잠깐”이라고 하면 멈춰요");
    pass(1001);
    expect(label()).toContain("2초");
    pass(1990);
    expect(label()).toContain("1초");
    pass(500);
    expect(label()).toContain("1초");
  });

  it("names the word that stops it only while she hears", () => {
    const { draw } = mounted();
    draw({ at: 13_000, length: 3000 }, false);
    expect(label()).not.toContain("잠깐");
    draw({ at: 13_000, length: 3000 }, true);
    expect(label()).toContain("잠깐");
  });

  it("begins where it stands when it is drawn late, and stops counting once it is gone", () => {
    const { draw, ticks } = mounted();
    draw({ at: 11_500, length: 3000 }, true);
    expect(box().style.getPropertyValue("--hud-gone")).toBe("0.500");
    expect(box().style.getPropertyValue("--hud-left")).toBe("1500ms");
    draw(undefined, true);
    expect(box().hidden).toBe(true);
    expect(ticks.size).toBe(0);
    for (const odd of [
      { at: Number.NaN, length: 3000 },
      { at: 1, length: 0 },
    ]) {
      draw(odd, true);
      expect(box().hidden).toBe(true);
    }
  });
});
