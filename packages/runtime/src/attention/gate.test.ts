// Acceptance tests of #1281 and #1283: the gate says a line at once while her voice is free, holds it
// while the person is busy and says it at the next pause, says what waited through a meeting in one
// line, shows an urgent line without a sound, drops what no longer stands, and after the person was
// away says how many things came up and lists them on the HUD. Of #1311 (ADR 0646): while away, a
// line goes to an open phone page and is not said again; with no page open it is held.
import type { AttentionSignal, AttentionState } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Gate, type Line, verdictOf } from "./gate";
import { Attention, OPEN } from "./state";

const busy = (...active: AttentionSignal[]): AttentionState => ({
  ...OPEN,
  active,
  voice: false,
  hud: !active.includes("sharing"),
  since: "2026-12-12T10:00:00.000Z",
});

function gate(lang: "en" | "ko" = "ko", pages?: () => number) {
  const attention = new Attention();
  const said: string[] = [];
  const shown: string[] = [];
  const briefed: string[] = [];
  const told: Line[] = [];
  const phone = pages
    ? async (line: Line) => {
        told.push(line);
        return pages() > 0;
      }
    : undefined;
  const g = new Gate(
    attention,
    {
      say: (l) => said.push(l),
      show: (l) => shown.push(l),
      brief: (l) => briefed.push(l),
      ...(phone ? { phone } : {}),
    },
    () => lang,
  );
  return { attention, g, said, shown, briefed, told };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the gate", () => {
  it("says at once while her voice is free", () => {
    const { g, said, shown } = gate();
    expect(g.offer({ line: "보고서가 준비됐어요." })).toBe("say");
    expect(said).toEqual(["보고서가 준비됐어요."]);
    expect(shown).toEqual([]);
    expect(verdictOf(OPEN)).toBe("say");
  });

  it("holds while the person types or speaks and says it at the next pause", () => {
    const { attention, g, said } = gate();
    attention.take(busy("typing"));
    expect(g.offer({ line: "빌드가 끝났어요." })).toBe("hold");
    attention.take(busy("speaking"));
    expect(g.offer({ line: "메일이 왔어요." })).toBe("hold");
    expect(said).toEqual([]);
    attention.take(OPEN);
    // A short wait ends at the pause, and the lines come as they were.
    expect(said).toEqual(["빌드가 끝났어요. 메일이 왔어요."]);
    expect(g.held()).toEqual([]);
  });

  it("after a meeting says what was held in one line", () => {
    const { attention, g, said } = gate();
    attention.take({ ...busy("meeting"), app: "Zoom" });
    g.offer({ line: "빌드가 끝났어요.", short: "빌드 완료" });
    g.offer({ line: "디자인 리뷰 요청이 왔어요.", short: "리뷰 요청" });
    attention.take(busy("meeting", "typing"));
    expect(said).toEqual([]);
    attention.take(OPEN);
    expect(said).toEqual(["회의하시는 동안 두 가지가 있었어요: 빌드 완료, 리뷰 요청."]);

    const en = gate("en");
    en.attention.take(busy("presenting"));
    en.g.offer({ line: "The build is done.", short: "the build" });
    en.g.offer({ line: "A review came in.", short: "a review" });
    en.attention.take(OPEN);
    expect(en.said).toEqual(["While you were busy, two things came up: the build, a review."]);
  });

  it("urgent lines show silently", () => {
    const { attention, g, said, shown } = gate();
    attention.take(busy("meeting"));
    expect(g.offer({ line: "10분 뒤 비행기 탑승이에요.", urgent: true })).toBe("show");
    expect(shown).toEqual(["10분 뒤 비행기 탑승이에요."]);
    expect(said).toEqual([]);
    // While her HUD is hidden for a shared screen, even an urgent line waits.
    attention.take(busy("sharing"));
    expect(g.offer({ line: "배터리가 5% 남았어요.", urgent: true })).toBe("hold");
    expect(shown).toHaveLength(1);
  });

  it("drops what no longer stands", () => {
    const { attention, g, said } = gate();
    let answered = false;
    attention.take(busy("focus"));
    g.offer({ line: "루틴이 승인을 기다려요.", stands: () => !answered });
    g.offer({ line: "보고서가 준비됐어요." });
    answered = true;
    attention.take(OPEN);
    expect(said).toEqual(["보고서가 준비됐어요."]);
    g.dispose();
  });

  it("after being away, several held lines become one spoken line and a list on the HUD", () => {
    const { attention, g, said, briefed } = gate();
    attention.take({ ...busy("idle", "away"), listen: false });
    g.offer({ line: "빌드가 실패했어요.", short: "빌드 실패" });
    g.offer({ line: "10분 뒤 회의가 있어요.", short: "회의 10분 전" });
    g.offer({ line: "배터리가 20% 남았어요.", short: "배터리 20%" });
    expect(said).toEqual([]);
    // Back, but typing at once: she waits for the pause, and still counts them as from away.
    attention.take(busy("typing"));
    expect(said).toEqual([]);
    attention.take(OPEN);
    expect(said).toEqual(["그동안 세 가지가 있었어요."]);
    expect(briefed).toEqual(["그동안: 빌드 실패, 회의 10분 전, 배터리 20%"]);

    const en = gate("en");
    en.attention.take(busy("away"));
    en.g.offer({ line: "The build failed.", short: "the build failed" });
    en.g.offer({ line: "A review came in.", short: "a review" });
    en.attention.take(OPEN);
    expect(en.said).toEqual(["While you were away, two things came up."]);
    expect(en.briefed).toEqual(["While you were away: the build failed, a review"]);
  });

  it("one line held while away is said as it was", () => {
    const { attention, g, said, briefed } = gate();
    attention.take(busy("away"));
    g.offer({ line: "보고서가 준비됐어요.", short: "보고서" });
    attention.take(OPEN);
    expect(said).toEqual(["보고서가 준비됐어요."]);
    expect(briefed).toEqual([]);
  });

  it("while away, a line she would say first goes to an open phone page and is not said again", async () => {
    const { attention, g, said, briefed, told } = gate("ko", () => 1);
    // Held while typing, before the person went away: it goes once they are away.
    attention.take(busy("typing"));
    g.offer({ line: "빌드가 끝났어요." });
    expect(told).toEqual([]);
    attention.take(busy("idle", "away"));
    g.offer({ line: "회의가 10분 뒤에 있어요.", short: "회의 10분 전", kind: "feed" });
    await settle();
    expect(told.map((l) => l.line)).toEqual(["빌드가 끝났어요.", "회의가 10분 뒤에 있어요."]);
    expect(told[1]?.kind).toBe("feed");
    expect(g.held()).toEqual([]);
    attention.take(OPEN);
    expect(said).toEqual([]);
    expect(briefed).toEqual([]);
    // Back at the desk, she speaks again.
    g.offer({ line: "보고서가 준비됐어요." });
    expect(said).toEqual(["보고서가 준비됐어요."]);
    expect(told).toHaveLength(2);
  });

  it("with no page open it is held", async () => {
    const { attention, g, said, told } = gate("ko", () => 0);
    attention.take(busy("away"));
    g.offer({ line: "보고서가 준비됐어요." });
    await settle();
    expect(told).toHaveLength(1);
    expect(g.held()).toHaveLength(1);
    attention.take(OPEN);
    expect(said).toEqual(["보고서가 준비됐어요."]);
  });
});
