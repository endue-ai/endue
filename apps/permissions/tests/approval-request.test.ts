// How long a yes to Eris lasts on the card (ADR 0974): it covers more of the same in the app or on the
// site until the request is done, but for a payment, code, a plan and a quit, which ask every time.
import { describe, expect, it } from "vitest";
import type { PermApprovalData } from "../../../packages/bridge/src/index";
import { approvalModel } from "../ui/approval.js";
import { sayIn } from "./say";

const press: PermApprovalData = {
  approvalId: "a-1",
  caller: "agent:eris",
  action: "computer.ax.perform",
  permission: { permission: "computer:control" },
  target: "KakaoTalk (com.kakao.KakaoTalkMac)",
  preview: { kind: "input", text: "“전송” 버튼 누르기" },
  turn: "t-1",
  risk: "send",
};
const lasts = (more: Partial<PermApprovalData>, lang: "en" | "ko" = "en") =>
  approvalModel({ ...press, ...more }, [], 0, sayIn(lang)).lasts;
const once = "This is asked every time: Allow covers this call only.";

describe("how long a yes to Eris lasts", () => {
  it("covers more of the same in the app until the request is done", () => {
    expect(lasts({})).toBe(
      "Allow also covers more of the same in KakaoTalk (com.kakao.KakaoTalkMac) until this request is done, unless Eris is set to ask every time.",
    );
    expect(lasts({}, "ko")).toMatch(/^허용은 이 부탁이 끝날 때까지 KakaoTalk .*같은 일에도/u);
    for (const risk of ["delete", "record", "move", "agree"] as const)
      expect(lasts({ risk }), risk).not.toBe(once);
    expect(
      lasts({ action: "web.act", target: "https://mail.example.com", risk: "delete" }),
    ).toContain("https://mail.example.com");
  });

  it("covers this call alone where the core asks every time", () => {
    for (const risk of ["pay", "run"] as const) expect(lasts({ risk }), risk).toBe(once);
    for (const action of ["computer.plan", "computer.apps.quit"] as const)
      expect(lasts({ action }), action).toBe(once);
    expect(lasts({ caller: "agent:mira" })).toBe(once);
    const { turn: _, ...alone } = press;
    expect(approvalModel(alone, [], 0, sayIn("en")).lasts, "in no request").toBe(once);
    expect(lasts({ target: "the frontmost app" }), "no known app").toBe(once);
    expect(lasts({ action: "web.act", target: "the current page" })).toBe(once);
  });
});
