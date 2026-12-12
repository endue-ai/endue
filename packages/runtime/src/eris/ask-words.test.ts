// Her question for a held call says plainly when the desk cannot undo it (ADR 0655); a tier 3
// call already says so when it asks for the number.
import type { PermApprovalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { approvalLine } from "./ask-words";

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
