// @vitest-environment jsdom
// Acceptance tests of #1735 (ADR 0850): live subtitles on the HUD's page (ui/hud.html). It draws
// the lines the desk hands over, the newest last, with the app heard in its state line; a question
// carries its mark and one asked to the person a stronger one; the words heard while their
// translation comes are set apart; the person's own words are named; without subtitles the list
// hides.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mountHud } from "../ui/hud.js";
import { catalog } from "./english";

const html = readFileSync(join(import.meta.dirname, "../ui/hud.html"), "utf8");

function mounted(language = "en") {
  const words = {
    t: (id: string, params: Record<string, string | number> = {}) =>
      String(catalog(language)[id] ?? id).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")),
    load: async () => {},
    language: () => language,
  };
  return mountHud(document, () => {}, words, { frame: (run: () => void) => run() });
}

const byId = (id: string) => document.getElementById(id) as HTMLElement;

type Line = {
  text: string;
  pending?: boolean;
  asked?: "question" | "you";
  mine?: boolean;
  who?: string;
};

const view = (subtitles?: { app: string; pid?: number; lines: Line[] }) => ({
  ring: "subtitles",
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "en",
  ...(subtitles ? { subtitles } : {}),
});

describe("subtitles on the HUD page", () => {
  beforeEach(() => {
    document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  });

  it("draws the lines, the newest last, with the app in its state line", () => {
    const hud = mounted();
    hud.show(
      view({
        app: "zoom.us",
        pid: 600,
        lines: [
          { text: "We could ship on Friday." },
          { text: "Can you send the deck?", asked: "you" },
        ],
      }),
    );
    const list = byId("hud-subtitles");
    expect(list.hidden).toBe(false);
    expect(byId("hud-state").textContent).toBe("Subtitles · zoom.us");
    const items = [...list.querySelectorAll("li")];
    expect(items.map((li) => li.querySelector(".words")?.textContent)).toEqual([
      "We could ship on Friday.",
      "Can you send the deck?",
    ]);
    expect(items[1]?.dataset.asked).toBe("you");
    expect(items[1]?.querySelector(".asked")?.textContent).toBe("Asks you");
    expect(items[0]?.dataset.asked).toBeUndefined();
  });

  it("sets apart words while their translation comes, and names the person's own", () => {
    const hud = mounted();
    hud.show(
      view({
        app: "zoom.us",
        lines: [
          { text: "On sort en mai ?", pending: true, asked: "question" },
          { text: "I'll send it.", mine: true },
        ],
      }),
    );
    const [first, second] = [...byId("hud-subtitles").querySelectorAll("li")];
    expect(first?.dataset.pending).toBe("on");
    expect(first?.title).toBe("Translating");
    expect(first?.querySelector(".asked")?.textContent).toBe("Question");
    expect(second?.dataset.mine).toBe("on");
    expect(second?.querySelector(".who")?.textContent).toBe("You");
  });

  it("names both Erises where two of them talk, under what they do (ADR 0963)", () => {
    const hud = mounted();
    hud.show({
      ...view({
        app: "지민의 Eris",
        lines: [
          { text: "다음 주 저녁은 화 · 수 · 목이 비어요", mine: true, who: "내 Eris" },
          { text: "화는 안 되고, 수 · 목 7시가 좋아요", who: "지민의 Eris" },
        ],
      }),
      ring: "working",
      state: "지민 님의 Eris와 맞추는 중",
    });
    const items = [...byId("hud-subtitles").querySelectorAll("li")];
    expect(items.map((li) => li.querySelector(".who")?.textContent)).toEqual([
      "내 Eris",
      "지민의 Eris",
    ]);
    expect(byId("hud-state").textContent).toBe("지민 님의 Eris와 맞추는 중");
  });

  it("hides the list without subtitles, and with no view", () => {
    const hud = mounted();
    hud.show(view({ app: "zoom.us", lines: [{ text: "Hello." }] }));
    hud.show({ ...view(), ring: "listening" });
    expect(byId("hud-subtitles").hidden).toBe(true);
    expect(byId("hud-state").textContent).toBe("Listening");
    hud.show(null);
    expect(byId("hud-subtitles").hidden).toBe(true);
  });
});
