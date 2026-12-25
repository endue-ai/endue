// Her question for a held call says plainly when the desk cannot undo it (ADR 0655); a tier 3
// call already says so when it asks for the number.
import type { PermApprovalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { approvalLine, approvalTier, sends } from "./ask-words";

const held = (more: Partial<PermApprovalData> = {}): PermApprovalData => ({
  approvalId: "a-1",
  caller: "agent:codex",
  action: "cmd.invoke",
  permission: { permission: "cmd:invoke", ids: ["example.notes.add"] },
  target: "example.notes.add",
  ...more,
});

describe("approval questions name what cannot be undone", () => {
  it("a held command, which names no undo, says it cannot be undone", () => {
    expect(approvalLine("en", held(), "Codex", "Add a note")).toBe(
      "Codex wants to run “Add a note”: example.notes.add. Shall it? It can’t be undone.",
    );
    expect(approvalLine("ko", held(), null, "메모 추가")).toMatch(/되돌릴 수 없는 일이에요\.$/u);
  });

  it("a click on the computer says it too", () => {
    const click = held({
      action: "computer.input.click",
      permission: { permission: "computer:control" },
      target: "Mail",
      preview: { kind: "input", text: "Click Archive in Mail" },
    });
    expect(approvalLine("en", click, "Codex")).toMatch(/It can’t be undone\.$/u);
  });

  it("an act that borrows the person's hands says so in their language, and the act alone", () => {
    const borrow = held({
      caller: "agent:eris",
      action: "computer.input.click",
      permission: { permission: "computer:control" },
      target: "Numbers (com.apple.iWork.Numbers)",
      preview: { kind: "input", text: 'borrow your mouse and keyboard: click "합계" in Numbers' },
    });
    expect(approvalLine("en", borrow, null)).toBe(
      'May I borrow your mouse and keyboard for a moment: click "합계" in Numbers? It can’t be undone.',
    );
    const ko = approvalLine("ko", borrow, null);
    expect(ko).toMatch(/^마우스와 키보드 잠깐 빌리기: click "합계" in Numbers\. 진행할까요\?/u);
    expect(ko).not.toContain("borrow");
  });

  it("a costly press on the computer leaves it to the number's sentence", () => {
    const pay = held({
      action: "computer.input.click",
      permission: { permission: "computer:control" },
      target: "Safari (com.apple.Safari)",
      preview: { kind: "input", text: 'click "주문하기" in Safari' },
      risk: "pay",
    });
    expect(approvalLine("en", pay, "Codex")).toMatch(/Shall it\?$/u);
  });

  it("a file write, which the desk can undo, does not", () => {
    const write = held({
      caller: "agent:eris",
      action: "fs.write",
      permission: { permission: "fs:write", paths: ["/tmp/notes.txt"] },
      target: "/tmp/notes.txt",
    });
    expect(approvalLine("en", write, null)).toBe("May I save a file: /tmp/notes.txt?");
  });

  it("a tier 3 call leaves it to the number's sentence", () => {
    const send = held({ target: "example.mail.send" });
    expect(approvalLine("en", send, "Codex", "Send message")).toBe(
      "Codex wants to run “Send message”: example.mail.send. Shall it?",
    );
  });
});

describe("an act on a web page is asked in the core's words (ADR 0974)", () => {
  const web = (text: string, more: Partial<PermApprovalData> = {}) =>
    held({
      caller: "agent:eris",
      action: "web.act",
      permission: { permission: "web:control", hosts: ["shop.example.com"] },
      target: "https://shop.example.com",
      preview: { kind: "input", text },
      ...more,
    });

  it("names what is pressed and where, in every language", () => {
    const order = web("shop.example.com에서 “주문하기” 버튼 누르기", { risk: "pay" });
    expect(approvalLine("ko", order, null)).toBe(
      "웹 페이지 조작: shop.example.com에서 “주문하기” 버튼 누르기. 진행할까요?",
    );
    for (const lang of ["en", "ja", "zh", "fr", "de"] as const) {
      const line = approvalLine(lang, web('press "Order" (button) in shop.example.com'), "Codex");
      expect(line, lang).toContain('press "Order" (button) in shop.example.com');
      expect(line, lang).not.toMatch(/[{}]|https:/u);
    }
  });

  it("says a long act to its end, where Korean and Japanese say what is done", () => {
    const name = "가".repeat(60);
    const act = `…bdomain.of-a-shop-with-a-long-name.example에서 “${name}…” 입력 칸에 “${name}…” 입력, 이어서 “${name}…” 버튼에서 Return 키 누르기`;
    expect(approvalLine("ko", web(`${act}\n받는 분께 보낼 긴 글`, { risk: "send" }), null)).toBe(
      `웹 페이지 조작: ${act}. 진행할까요?`,
    );
    // What the core did not word is cut to a line's length.
    const long = held({ action: "fs.write", target: "a".repeat(200) });
    expect(approvalLine("en", long, null)).toContain(`${"a".repeat(79)}…`);
  });

  it("never counts down for a page the desk could not read, whatever words it holds", () => {
    const unread = web("send.example.com에서 “보내 줘” 입력, 이어서 Return 키 누르기", {
      target: "https://send.example.com",
    });
    expect(approvalTier(unread)).toBe(3);
    expect(sends(unread)).toBe(false);
    expect(sends({ ...unread, risk: "send" })).toBe(true);
  });
});
