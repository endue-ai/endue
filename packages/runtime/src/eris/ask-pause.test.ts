// Her own send counts down instead of asking for the number (ADR 0786): in a turn the person
// started, while they are with her, at the "important" level; it goes ahead when its seconds run
// out, a no stops it, any other line holds it for its number. Payments, deletions, posts, other
// agents' sends and her sends outside a turn still take the number.
import type { PermApprovalData } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { SEND_PAUSE } from "./ask-approvals";
import { askDesk, settle } from "./ask-desk-test";
import { answerAsk, PRESENT_MS } from "./ask-mount";
import { sends } from "./ask-words";
import { asksFor } from "./asks";

const MANAGE = { permission: "perm:manage" };
const TITLES = {
  "endue.mail.send": "Send the mail",
  "endue.mail.delete": "Delete the mail",
  "endue.notes.add": "Add a note",
};
const call = (id: string, more: Partial<PermApprovalData> = {}): PermApprovalData => ({
  approvalId: id,
  caller: "agent:eris",
  action: "cmd.invoke",
  permission: { permission: "cmd:invoke", ids: ["endue.mail.send"] },
  target: "endue.mail.send",
  task: "turn-1",
  ...more,
});
const PAUSE = "I’ll run “Send the mail”: endue.mail.send in 5 seconds. Say “cancel” to stop it.";

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});
const desk = (options: Parameters<typeof askDesk>[0] = {}) => {
  const d = askDesk({ titles: TITLES, ...options });
  offs.push(d.off);
  return d;
};

describe("which calls count down", () => {
  const title = (data: PermApprovalData) => TITLES[data.target as keyof typeof TITLES];
  it("a send, and only a send", () => {
    const send = call("a");
    expect(sends(send, title(send))).toBe(true);
    const click = call("b", { action: "computer.input.click", target: "Mail" });
    expect(sends({ ...click, preview: { kind: "input", text: "click Send in Mail" } })).toBe(true);
    const remove = call("c", { target: "endue.mail.delete" });
    expect(sends(remove, title(remove))).toBe(false);
    const note = call("d", { target: "endue.notes.add" });
    expect(sends(note, title(note))).toBe(false);
    expect(sends(call("e", { target: "send and delete" }))).toBe(false);
    expect(sends(call("f", { action: "net.fetch", target: "https://example.com/send" }))).toBe(
      false,
    );
  });
});

describe("her own send counts down", () => {
  it("says what it sends and goes ahead when the seconds run out", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: call("a-1") });
    expect(d.said.at(-1)).toBe(PAUSE);
    expect(d.said.at(-1)).not.toContain("Number");
    d.advance(4_900);
    await settle();
    expect(d.calls("perm.approve")).toEqual([]);
    d.advance(100);
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-1", answer: "once", scope: MANAGE }]);
    expect(d.said.at(-1)).toBe("Done, going ahead.");
  });

  it("a yes sends at once, a cancel stops it", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: call("a-2") });
    await answerAsk(d.ctx, "yes");
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-2", answer: "once", scope: MANAGE }]);
    await settle(d);
    d.emit({ event: "perm.approval", data: call("a-3") });
    expect(await answerAsk(d.ctx, "cancel")).toBe("All right, I won’t.");
    d.advance(10_000);
    await settle(d);
    expect(d.calls("perm.approve").at(-1)).toEqual({
      approvalId: "a-3",
      answer: "deny",
      scope: MANAGE,
    });
  });

  it("any other line holds it: it waits for its number", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: call("a-4") });
    expect(await answerAsk(d.ctx, "hmm")).toBe(
      "Stopped. To go ahead, say the number on the screen.",
    );
    d.advance(10_000);
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([]);
    expect(asksFor(d.store).asked()?.code).toBe(38);
    expect(d.said.at(-1)).toContain("Number: 38");
    await answerAsk(d.ctx, "38");
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-4", answer: "once", scope: MANAGE }]);
  });

  it("counts from when she has said it, and hears a stop said over her", async () => {
    const d = desk({ slowVoice: true, manner: { voice: true } });
    await settle(d);
    d.emit({ event: "perm.approval", data: call("a-5") });
    d.advance(8_000);
    await settle();
    // Not before she finished saying it.
    expect(d.calls("perm.approve")).toEqual([]);
    expect(await answerAsk(d.ctx, "cancel", { spoken: true })).toBe("All right, I won’t.");
    await d.spoken();
    d.advance(10_000);
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "a-5", answer: "deny", scope: MANAGE }]);
  });

  it("a send that is settled elsewhere while it counts goes no further", async () => {
    const d = desk();
    await settle(d);
    d.emit({ event: "perm.approval", data: call("a-6") });
    d.emit({ event: "perm.settled", data: { kind: "approval", id: "a-6" } });
    d.advance(10_000);
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([]);
  });
});

describe("what still takes the number", () => {
  const asksNumber = async (d: ReturnType<typeof desk>, data: PermApprovalData) => {
    await settle(d);
    d.emit({ event: "perm.approval", data });
    expect(d.said.at(-1)).toContain("Number: 38");
    d.advance(10_000);
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([]);
  };

  it("a delete, another agent's send, and a send outside a turn", async () => {
    await asksNumber(desk(), call("b-1", { target: "endue.mail.delete" }));
    await asksNumber(desk(), call("b-2", { caller: "agent:codex" }));
    const { task: _, ...untasked } = call("b-3");
    await asksNumber(desk(), untasked);
  });

  it("when the person wants every call asked, or turned the pause off", async () => {
    await asksNumber(desk({ settings: { "desk.eris.approvals": "every" } }), call("c-1"));
    await asksNumber(desk({ settings: { [SEND_PAUSE]: 0 } }), call("c-2"));
  });

  it("when the person has not been with her for a while", async () => {
    const d = desk();
    d.advance(PRESENT_MS + 1);
    await asksNumber(d, call("c-3"));
  });

  it("follows the seconds the person chose", async () => {
    const d = desk({ settings: { [SEND_PAUSE]: 3 } });
    await settle(d);
    d.emit({ event: "perm.approval", data: call("c-4") });
    expect(d.said.at(-1)).toContain("in 3 seconds");
    d.advance(3_000);
    await settle(d);
    expect(d.calls("perm.approve")).toEqual([{ approvalId: "c-4", answer: "once", scope: MANAGE }]);
  });
});
