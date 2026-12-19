// What an endue agent asks about a line the talk line sent it is asked by Eris too (ADR 0797): an
// approval takes a yes or a no, a choice an option's name or other words; once it is answered
// anywhere, or put away, she no longer asks it.
import type { StudioQuestion } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { asksFor } from "../eris/asks";
import { markSaid } from "./agent-said-marks";
import { optionSaid, voiceAskId, watchSendAsks } from "./talk-asks";
import { MIRA, talkDesk } from "./talk-fixtures";
import { sendToAgent } from "./talk-send";
import { saidIdOf } from "./talk-sends";

const question = (more: Partial<StudioQuestion>): StudioQuestion => ({
  correlationId: "call_1",
  kind: "approval",
  text: "Open a pull request?",
  options: [
    { value: "approve", label: "Open the PR" },
    { value: "deny", label: "Not yet" },
  ],
  multi: false,
  approve: "approve",
  safe: "deny",
  always: false,
  ...more,
});

async function asking(q: StudioQuestion) {
  const desk = talkDesk();
  desk.store.set((s) => ({
    endue: {
      ...s.endue,
      agents: [{ id: "a_mira", name: "Mira" } as (typeof s.endue.agents)[number]],
    },
  }));
  const off = watchSendAsks(desk.ctx);
  await sendToAgent(desk.ctx, MIRA, "fix the login bug");
  desk.emit({ conversationId: "c_new", kind: "needsInput", message: q.text, question: q });
  const send = desk.store.get().agentSends[0];
  if (!send) throw new Error("no line");
  const asks = asksFor(desk.store);
  return {
    ...desk,
    off,
    send,
    asks,
    ask: () => asks.list().find((a) => a.id === voiceAskId(send)),
  };
}

describe("what an agent asks, asked by Eris too", () => {
  it("matches a spoken answer to the option it names", () => {
    const options = [
      { value: "work", label: "Work calendar" },
      { value: "home", label: "Home" },
      { value: "pr", label: "PR 열어줘" },
    ];
    expect(optionSaid(options, "the work calendar, please")).toBe("work");
    expect(optionSaid(options, "PR 열어줘")).toBe("pr");
    expect(optionSaid(options, "pr 열어 줘!")).toBe("pr");
    expect(optionSaid(options, "neither")).toBeUndefined();
  });

  it("asks an approval as a yes or a no, which answers it", async () => {
    const { ask, answer, off, asks } = await asking(question({}));
    const mine = ask();
    expect(mine).toMatchObject({ kind: "input", tier: 2, from: "Mira" });
    expect(mine?.line).toContain("Mira");
    expect(mine?.line).toContain("Open a pull request?");
    await mine?.yes?.();
    expect(answer).toHaveBeenCalledWith(expect.objectContaining({ selected: "approve" }));
    expect(ask(), "answered: she no longer asks it").toBeUndefined();
    off();
    expect(asks.list()).toEqual([]);
  });

  it("takes an option's name, or other words, for a choice", async () => {
    const choice = question({
      kind: "choice",
      text: "Which calendar?",
      options: [
        { value: "work", label: "Work" },
        { value: "home", label: "Home" },
      ],
    });
    const first = await asking(choice);
    expect(first.ask()?.line).toContain("(Work / Home)");
    await first.ask()?.reply?.("home, please");
    expect(first.answer).toHaveBeenLastCalledWith(
      expect.objectContaining({ correlationId: "call_1", selected: "home" }),
    );
    first.off();
    const second = await asking(choice);
    await second.ask()?.reply?.("the shared one");
    expect(second.answer).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected: "the shared one" }),
    );
    second.off();
  });

  it("no longer asks once the bubble is put away, or it was answered in the window", async () => {
    const first = await asking(question({}));
    markSaid(first.ctx, MIRA.view, { id: saidIdOf(first.send, "asks") }, true);
    expect(first.ask()).toBeUndefined();
    first.off();
    const second = await asking(question({}));
    expect(second.ask()).toBeDefined();
    second.emit({ conversationId: "c_new", runId: "run_w", kind: "started" });
    expect(second.store.get().agentSends).toEqual([]);
    expect(second.ask()).toBeUndefined();
    second.off();
  });
});
