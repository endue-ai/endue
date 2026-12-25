// Working behind the person (ADR 0830): an agent putting text into a field without the keyboard has
// a card of its own, and a card that borrows the person's mouse and keyboard says so in their
// language, its preview the act alone.
import { describe, expect, it } from "vitest";
import type { PermApprovalData } from "../../../packages/bridge/src/index";
import { approvalModel } from "../ui/approval.js";
import { sayIn } from "./say";

const base = {
  approvalId: "a-1",
  caller: "agent:eris",
  permission: { permission: "computer:control" },
  target: "Numbers (com.apple.iWork.Numbers)",
} as const;

describe("cards for working behind the person", () => {
  it("a field filled by its element has its own title", () => {
    const set: PermApprovalData = {
      ...base,
      action: "computer.ax.set",
      preview: { kind: "input", text: "set the value of Amount in Numbers" },
    };
    const model = approvalModel(set, [], 0, sayIn("en"));
    expect(model.title).toBe(`${model.caller.name} wants to fill in a field`);
    const ko = approvalModel(set, [], 0, sayIn("ko"));
    expect(ko.title).toBe(`${ko.caller.name}의 칸 채우기 요청`);
  });

  it("a borrow says it borrows the mouse and keyboard, and shows the act alone", () => {
    const borrow: PermApprovalData = {
      ...base,
      action: "computer.input.click",
      preview: {
        kind: "input",
        text: "borrow your mouse and keyboard: click left at (800, 100) in Numbers",
      },
    };
    const en = approvalModel(borrow, [], 0, sayIn("en"));
    expect(en.title).toBe(`${en.caller.name} wants to borrow your mouse and keyboard for a moment`);
    expect(en.preview?.lines.map((l) => l.text)).toEqual(["click left at (800, 100) in Numbers"]);
    const ko = approvalModel(borrow, [], 0, sayIn("ko"));
    expect(ko.title).toBe(`${ko.caller.name}의 마우스와 키보드 잠깐 빌리기 요청`);
  });

  it("any act that borrows says so, a press of a control and an app's verb too", () => {
    for (const action of ["computer.ax.perform", "computer.do", "computer.windows.act"]) {
      const text = 'borrow your mouse and keyboard: press "합계" in Numbers';
      const model = approvalModel(
        { ...base, action, preview: { kind: "input", text } },
        [],
        0,
        sayIn("en"),
      );
      expect(model.title, action).toBe(
        `${model.caller.name} wants to borrow your mouse and keyboard for a moment`,
      );
      expect(model.preview?.lines.map((l) => l.text)).toEqual(['press "합계" in Numbers']);
    }
  });
});

describe("cards that say what an act may cost", () => {
  const press = (risk?: PermApprovalData["risk"]): PermApprovalData => ({
    ...base,
    action: "computer.input.click",
    preview: { kind: "input", text: 'click "보내기" in KakaoTalk' },
    ...(risk && { risk }),
  });

  it("an act the core found costly says why it asks every time, in the person's language", () => {
    const en = approvalModel(press("send"), [], 0, sayIn("en"));
    expect(en.risk).toEqual({
      title: "It asks every time.",
      text: "This sends something to other people.",
    });
    const ko = approvalModel(press("pay"), [], 0, sayIn("ko"));
    expect(ko.risk).toEqual({ title: "매번 묻는 일입니다.", text: "돈이 나갈 수 있습니다." });
    expect(ko.lasts).toBe("이 일은 매번 묻습니다. 허용은 이번 한 번에만 적용됩니다.");
  });

  it("every cost has words of its own, and an act without one shows no warning", () => {
    const costs = ["pay", "delete", "run", "send", "record", "move", "agree"] as const;
    const said = costs.map((risk) => approvalModel(press(risk), [], 0, sayIn("ko")).risk?.text);
    expect(new Set(said).size).toBe(costs.length);
    expect(approvalModel(press(), [], 0, sayIn("ko")).risk).toBeNull();
  });

  it("a cost this card has no words for still says it asks every time", () => {
    const later = { ...press(), risk: "later" } as unknown as PermApprovalData;
    const model = approvalModel(later, [], 0, sayIn("en"));
    expect(model.risk).toEqual({ title: "It asks every time.", text: "" });
  });
});
