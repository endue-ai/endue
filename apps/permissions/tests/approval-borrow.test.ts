// Working behind the person (ADR 0826): an agent putting text into a field without the keyboard has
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
});
