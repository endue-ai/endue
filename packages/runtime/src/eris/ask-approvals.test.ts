// Agents' held calls asked in words (ADR 0621): perm.approval becomes her question, the answer
// goes back with perm.approve, and what sends or deletes takes the number on screen.
import type { PermApprovalData, Permission } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { answerAsk } from "./ask-mount";
import { approvalTier } from "./ask-words";
import { asksFor } from "./asks";

const MANAGE = { permission: "perm:manage" };
const PUSH: Permission = { permission: "cmd:invoke", ids: ["example.notes.add"] };
const approval = (id: string, more: Partial<PermApprovalData> = {}): PermApprovalData => ({
  approvalId: id,
  caller: "agent:codex",
  action: "cmd.invoke",
  permission: { permission: "cmd:invoke", ids: ["example.notes.add"] },
  target: "example.notes.add",
  ...more,
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});
const desk = (options: Parameters<typeof askDesk>[0] = {}) => {
  const d = askDesk({ titles: { "example.notes.add": "Add a note" }, ...options });
  offs.push(d.off);
  d.store.set({ localAgents: [{ id: "codex", name: "Codex" }] as never });
  return d;
};

describe("agents' held calls, asked in words", () => {
  it("asks who, what and on what; yes approves once, no denies", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: approval("a-1") });
    d.emit({ event: "perm.approval", data: approval("a-2") });
    expect(d.said.at(-1)).toBe(
      "Codex wants to run “Add a note”: example.notes.add. Shall it? It can’t be undone.",
    );
    // Whose question it is: her island says it (ADR 0832). Her own call has no one to name.
    expect(asksFor(d.store).list()[0]?.from).toBe("Codex");
    await answerAsk(d.ctx, "yes");
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-1", answer: "once", scope: MANAGE }]);
    await settle(d);
    await answerAsk(d.ctx, "no");
    expect(d.calls("perm.approve").at(-1)).toEqual({
      approvalId: "a-2",
      answer: "deny",
      scope: MANAGE,
    });
  });

  it("for this conversation answers task where the call offers it, else once; never a lasting grant", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: approval("a-6", { task: "turn-9", always: PUSH }) });
    await answerAsk(d.ctx, "for this conversation");
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-6", answer: "task", scope: MANAGE }]);
    await settle(d);
    d.emit({
      event: "perm.approval",
      data: approval("a-7", { always: PUSH, untilStopApp: "com.apple.Safari" }),
    });
    await answerAsk(d.ctx, "for this conversation");
    expect(d.calls("perm.approve").at(-1)).toEqual({
      approvalId: "a-7",
      answer: "once",
      scope: MANAGE,
    });
    const answers = d.calls("perm.approve").map((c) => (c as { answer: string }).answer);
    expect(answers).not.toContain("always");
    expect(answers).not.toContain("app");
  });

  it("a no that says more: her own call is denied and the line goes on to her", async () => {
    const d = desk();
    await settle(d);
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    const mine = approval("a-3", {
      caller: "agent:eris",
      action: "fs.write",
      permission: { permission: "fs:write", paths: ["/tmp/notes.txt"] },
      target: "/tmp/notes.txt",
      task: "turn-1",
    });
    d.emit({ event: "perm.approval", data: mine });
    expect(d.said.at(-1)).toBe("May I save a file: /tmp/notes.txt?");
    expect(answerAsk(d.ctx, "no, change the title first")).toBeUndefined();
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-3", answer: "deny", scope: MANAGE }]);
    // Another agent's call is simply denied: three answers, no change.
    d.emit({ event: "perm.approval", data: approval("a-4") });
    d.store.set((s) => ({ eris: { ...s.eris, state: "idle" } }));
    await settle(d);
    await expect(answerAsk(d.ctx, "no, change the title first")).resolves.toBe(
      "All right, I won’t.",
    );
    expect(d.calls("perm.approve").at(-1)).toEqual({
      approvalId: "a-4",
      answer: "deny",
      scope: MANAGE,
    });
  });

  it("asks what waited at start, and drops what another answerer settled", async () => {
    const d = desk({ pending: [approval("a-5")] });
    await settle(d);
    expect(d.said.at(-1)).toContain("Add a note");
    d.emit({ event: "perm.settled", data: { kind: "approval", id: "a-5" } });
    expect(asksFor(d.store).list()).toEqual([]);
  });

  it("takes the number for what sends, pays, publishes or deletes, and a yes for the rest", () => {
    expect(approvalTier(approval("t", { target: "endue.mail.send" }))).toBe(3);
    expect(approvalTier(approval("t"), "Delete the note")).toBe(3);
    const click = approval("t", {
      action: "computer.input.click",
      target: "Mail (com.apple.mail)",
      preview: { kind: "input", text: 'click "Send" in Mail' },
    });
    expect(approvalTier(click)).toBe(3);
    const fetch = (text: string) =>
      approval("t", { action: "net.fetch", preview: { kind: "url", text } });
    expect(approvalTier(fetch("DELETE https://example.com/a"))).toBe(3);
    expect(approvalTier(fetch("POST https://example.com/a"))).toBe(2);
    expect(approvalTier(approval("t", { action: "proc.spawn", target: "rm -rf /tmp/x" }))).toBe(2);
    expect(approvalTier(approval("t", { action: "fs.write", target: "/tmp/a" }))).toBe(2);
    expect(approvalTier(approval("t", { action: "system.act", target: "restart" }))).toBe(2);
    expect(approvalTier(approval("t"))).toBe(2);
  });

  it("names the program, folder and session a held desk.agents.work continues, read from its files", async () => {
    const session = { title: "Group the notices", cwd: "/Users/you/work/desk" };
    const transcript = vi.fn(async () => ({ session, messages: [], truncated: false }));
    const d = desk({ localAgents: { transcript } });
    await settle(d);
    const args = { agent: "claude", prompt: "Finish grouping and run the tests", sessionId: "s-1" };
    const work = (id: string, text: string) =>
      approval(id, {
        caller: "agent:eris",
        target: "desk.agents.work",
        permission: { permission: "cmd:invoke", ids: ["desk.agents.work"] },
        preview: { kind: "args", text },
      });
    d.emit({ event: "perm.approval", data: work("w-1", JSON.stringify(args)) });
    await settle(d);
    expect(transcript).toHaveBeenCalledWith("claude", "s-1", 1);
    expect(d.said.at(-1)).toBe(
      "May I let Claude Code change files in the folder desk, continuing “Group the notices”: Finish grouping and run the tests? It can’t be undone.",
    );
    await answerAsk(d.ctx, "no");
    // Cut before its session: the plain question. Settled while the session is read: none.
    d.emit({ event: "perm.approval", data: work("w-2", '{"agent":"claude","prompt":"Fin') });
    await settle(d);
    expect(d.said.at(-1)).toContain("desk.agents.work");
    await answerAsk(d.ctx, "no");
    await settle(d);
    const asked = d.said.length;
    d.emit({ event: "perm.approval", data: work("w-3", JSON.stringify(args)) });
    d.emit({ event: "perm.settled", data: { kind: "approval", id: "w-3" } as never });
    await settle(d);
    expect(d.said.length).toBe(asked);
  });
});
