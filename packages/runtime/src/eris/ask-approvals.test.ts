// Agents' held calls asked in words (ADR 0621): perm.approval becomes her question, the answer
// goes back with perm.approve, and what sends or deletes takes the number on screen.
import type { PermApprovalData, Permission } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { answerAsk } from "./ask-mount";
import { approvalTier, sends } from "./ask-words";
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
  it("asks who, what and on what; yes allows (once, where nothing longer is offered), no denies", async () => {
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

  it('"don\'t take my mouse" is a no to an act on the computer, and no answer to another call', async () => {
    const d = desk();
    await settle(d);
    const drag: Partial<PermApprovalData> = { action: "computer.input.drag", target: "Slides" };
    d.emit({ event: "perm.approval", data: approval("a-20", { caller: "agent:eris", ...drag }) });
    await answerAsk(d.ctx, "내 마우스 가져가지 마");
    expect(d.calls("perm.approve").at(-1)).toEqual({
      approvalId: "a-20",
      answer: "deny",
      scope: MANAGE,
    });
    await settle(d);
    d.emit({ event: "perm.approval", data: approval("a-21") });
    expect(answerAsk(d.ctx, "내 마우스 가져가지 마")).toBeUndefined();
    expect(d.calls("perm.approve")).toHaveLength(1);
  });

  it("a yes never lasts past the conversation, even where the core offers always (ADR 0941)", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: approval("a-11", { task: "turn-9", always: PUSH }) });
    await answerAsk(d.ctx, "yes");
    await settle(d);
    d.emit({ event: "perm.approval", data: approval("a-12", { task: "turn-9" }) });
    await answerAsk(d.ctx, "yes");
    await settle(d);
    d.emit({ event: "perm.approval", data: approval("a-13", { always: PUSH }) });
    await answerAsk(d.ctx, "yes");
    expect(d.calls("perm.approve")).toEqual([
      { approvalId: "a-11", answer: "task", scope: MANAGE },
      { approvalId: "a-12", answer: "task", scope: MANAGE },
      { approvalId: "a-13", answer: "once", scope: MANAGE },
    ]);
  });

  it("only for this conversation, said, answers task where the call offers it, else once; never a lasting grant", async () => {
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

  it("her own call of a turn is asked at once while she thinks, also one asked every time", async () => {
    const d = desk();
    await settle(d);
    // She is at work on the turn, and the person is not at the desk: only her own turn's call
    // may be asked now, or it would wait on itself.
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    const borrow = approval("a-8", {
      caller: "agent:eris",
      action: "computer.input.keys",
      permission: { permission: "computer:control" },
      target: "Google Chrome (com.google.Chrome)",
      preview: {
        kind: "input",
        text: "borrow your mouse and keyboard: press cmd+t in Google Chrome",
      },
      turn: "turn-3",
    });
    d.emit({ event: "perm.approval", data: borrow });
    const front = asksFor(d.store).asked();
    expect(front?.ask.id).toBe("approval:a-8");
    expect(front?.ask.urgent).toBe(true);
    // No task answer is offered: yes allows this call once.
    await answerAsk(d.ctx, "yes");
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-8", answer: "once", scope: MANAGE }]);
  });

  it("another agent's call, and hers outside a turn, wait while she thinks", async () => {
    const d = desk();
    await settle(d);
    d.store.set((s) => ({ eris: { ...s.eris, state: "thinking" } }));
    d.emit({ event: "perm.approval", data: approval("a-9", { turn: "turn-3" }) });
    d.emit({ event: "perm.approval", data: approval("a-10", { caller: "agent:eris" }) });
    expect(asksFor(d.store).asked()).toBeUndefined();
    expect(
      asksFor(d.store)
        .list()
        .map((a) => a.id),
    ).toEqual(["approval:a-9", "approval:a-10"]);
  });

  it("asks what waited at start, and drops what another answerer settled", async () => {
    const d = desk({ pending: [approval("a-5")] });
    await settle(d);
    expect(d.said.at(-1)).toContain("Add a note");
    d.emit({ event: "perm.settled", data: { kind: "approval", id: "a-5" } });
    expect(asksFor(d.store).list()).toEqual([]);
  });

  it("a command line of hers keeps all of a long command beside the question, and takes task", async () => {
    const d = desk();
    await settle(d);
    const command = `npm install ${"left-pad ".repeat(20).trim()}`;
    const line = approval("a-8", {
      caller: "agent:eris",
      action: "proc.spawn",
      permission: { permission: "fs:work", folders: ["~/src/shop"], access: "edit" },
      target: "npm",
      preview: { kind: "command", text: command },
      task: "turn-1",
      work: { folder: "~/src/shop", waits: ["outside"], hosts: ["registry.npmjs.org"] },
    });
    d.emit({ event: "perm.approval", data: line });
    expect(d.said.at(-1)).toContain("all of it is on the desk’s screen");
    expect(asksFor(d.store).list()[0]?.whole?.text).toBe(command);
    await answerAsk(d.ctx, "for this conversation");
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-8", answer: "task", scope: MANAGE }]);
  });

  it("takes the number for what sends, pays, publishes or deletes, and a yes for the rest", () => {
    expect(approvalTier(approval("t", { target: "endue.mail.send" }))).toBe(3);
    expect(approvalTier(approval("t"), "Delete the note")).toBe(3);
    // An act on the computer is what the core found it to cost, whatever words its preview holds.
    const click = approval("t", {
      action: "computer.input.click",
      target: "Mail (com.apple.mail)",
      preview: { kind: "input", text: 'click "보내기" in Mail' },
      risk: "send",
    });
    expect(approvalTier(click)).toBe(3);
    const typed = approval("t", {
      action: "computer.input.type",
      target: "Notes (com.apple.Notes)",
      preview: { kind: "input", text: 'type into "Body" in Notes: send Kim the plan, pay rent' },
    });
    expect(approvalTier(typed)).toBe(2);
    for (const risk of ["pay", "delete", "run"] as const)
      expect(approvalTier({ ...click, risk }), risk).toBe(3);
    for (const risk of ["record", "move", "agree"] as const)
      expect(approvalTier({ ...click, risk }), risk).toBe(2);
    // And one on a page, where the core could read it; its words count where it could not.
    const press = { ...click, action: "web.act", target: "https://www.korail.com" } as const;
    expect(approvalTier({ ...press, risk: "pay" })).toBe(3);
    expect(approvalTier({ ...press, risk: "agree" })).toBe(2);
    const { risk: _, ...unread } = press;
    expect(approvalTier(unread)).toBe(3);
    expect(sends(press) && !sends({ ...press, risk: "pay" })).toBe(true);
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
