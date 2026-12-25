// @vitest-environment jsdom
import type { StudioQuestion } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../../bridge/studio-fixtures";
import { loadEndue } from "../../../system/endue";
import { endueAgentBody } from "../agent";
import { settle, testDesk } from "../test-desk";
import { DECIDE } from "./ask";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

async function mounted(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  await settle();
  await settle();
  return { ...desk, el };
}

/** Send a line and hold its run open, so the test can make it ask. */
async function asking(el: HTMLElement, bridge: ReturnType<typeof testDesk>["bridge"]) {
  const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
  if (!field) throw new Error("no composer");
  bridge.fake.thread.hold();
  field.value = "Invite the team";
  el.querySelector<HTMLButtonElement>("[data-action=send]")?.click();
  await settle();
  const run = bridge.fake.thread.held();
  if (!run) throw new Error("no run held");
  return run;
}

const approval: StudioQuestion = {
  correlationId: "call_ask_1",
  kind: "approval",
  text: "Send the invitation to 4 people?",
  options: [
    { value: "approve", label: "Send" },
    { value: "cancel", label: "Cancel" },
  ],
  multi: false,
  approve: "approve",
  safe: "cancel",
  always: true,
};

const click = (el: HTMLElement, selector: string) =>
  el.querySelector<HTMLButtonElement>(selector)?.click();

describe("an endue agent's question in its window (ADR 0729)", () => {
  it("an approval is answered in the window and the run goes on", async () => {
    const { el, bridge } = await mounted();
    const run = await asking(el, bridge);
    run.delta("Before I send it:");
    run.needs(approval.text, approval);
    const card = el.querySelector(".thread-run .ask-card[data-question=approval]");
    expect(card?.querySelector(".ask-question")?.textContent).toBe(approval.text);
    // Two answers (ADR 0941): the go-ahead is kept for the agent, and the line says for how long.
    const buttons = [...(card?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
    expect(buttons).toEqual(["Send", "Cancel"]);
    expect(card?.querySelector(".ask-lasts")?.textContent).toBe(
      "Won't ask again for this connection and tool for 90 days · Revoke in Settings › Tool allowances",
    );
    expect(card?.querySelector(".btn-primary")?.textContent).toBe("Cancel");
    expect(el.querySelector(".thread-run [data-action=open-web]")).toBeNull();
    click(el, "[data-action=ask-approve]");
    await settle();
    await settle();
    const [answer] = bridge.fake.thread.answers;
    expect(answer).toMatchObject({
      agentId: MISO,
      correlationId: "call_ask_1",
      selected: "approve",
      always: true,
    });
    expect(answer?.messageId).toMatch(/^desk_[0-9a-f]{24}$/);
    const folded = el.querySelector(".ask-card.is-answered");
    expect(folded?.querySelector(".ask-answer-words")?.textContent).toBe("Send");
    expect(folded?.closest(".thread-row")?.querySelector(".thread-prose")?.textContent).toBe(
      "Before I send it:",
    );
  });

  it("an approval that offers nothing lasting is allowed this once and says nothing of how long", async () => {
    const { el, bridge } = await mounted();
    const run = await asking(el, bridge);
    run.needs(approval.text, { ...approval, always: false });
    const card = el.querySelector(".thread-run .ask-card[data-question=approval]");
    expect(card?.querySelector(".ask-lasts")).toBeNull();
    click(el, "[data-action=ask-approve]");
    await settle();
    await settle();
    const [answer] = bridge.fake.thread.answers;
    expect(answer).toMatchObject({ correlationId: "call_ask_1", selected: "approve" });
    expect(answer).not.toHaveProperty("always");
  });

  it("a choice in steps goes one step at a time and sends every step", async () => {
    const { el, bridge } = await mounted("ko");
    const run = await asking(el, bridge);
    run.needs("How should it look?", {
      correlationId: "call_ask_2",
      kind: "choice",
      text: "How should it look?",
      options: [],
      multi: false,
      always: false,
      steps: [
        {
          id: "length",
          text: "How long?",
          options: [
            { value: "short", label: "Short" },
            { value: "long", label: "Long" },
          ],
          multi: false,
        },
        {
          id: "parts",
          text: "Which parts?",
          options: [
            { value: "sales", label: "Sales" },
            { value: "costs", label: "Costs" },
          ],
          multi: true,
        },
      ],
    });
    expect(el.querySelector(".ask-step")?.textContent).toBe("1/2");
    click(el, "[data-value=long]");
    expect(el.querySelector(".ask-question")?.textContent).toBe("Which parts?");
    expect(el.querySelector("[data-action=ask-send]")?.textContent).toBe("전송");
    click(el, "[data-value=sales]");
    click(el, "[data-value=costs]");
    click(el, "[data-action=ask-send]");
    await settle();
    expect(bridge.fake.thread.answers[0]?.selections).toEqual([
      { stepId: "length", selected: "long" },
      { stepId: "parts", selectedValues: ["sales", "costs"] },
    ]);
  });

  it("Type your own and Decide for me answer in words", async () => {
    const { el, bridge } = await mounted();
    const run = await asking(el, bridge);
    run.needs("Which time?", {
      correlationId: "call_ask_3",
      kind: "choice",
      text: "Which time?",
      options: [
        { value: "14", label: "2 pm" },
        { value: "16", label: "4 pm" },
      ],
      recommended: "14",
      multi: false,
      always: false,
    });
    expect(el.querySelector(".ask-buttons .btn-primary")?.textContent).toBe("2 pm");
    click(el, "[data-action=ask-type-own]");
    const own = el.querySelector<HTMLTextAreaElement>(".ask-field");
    if (!own) throw new Error("no field of my own");
    own.value = "Friday at noon";
    own.dispatchEvent(new Event("input"));
    click(el, "[data-action=ask-send-own]");
    await settle();
    expect(bridge.fake.thread.answers[0]?.selected).toBe("Friday at noon");

    const next = await asking(el, bridge);
    next.needs("Which room?", {
      correlationId: "call_ask_4",
      kind: "choice",
      text: "Which room?",
      options: [{ value: "a", label: "A" }],
      multi: false,
      always: false,
    });
    click(el, ".thread-run [data-action=ask-decide]");
    await settle();
    expect(bridge.fake.thread.answers[1]?.selected).toBe(DECIDE);
  });

  it("a card endue.ai draws in its own way still sends the person there", async () => {
    const { el, bridge } = await mounted();
    const run = await asking(el, bridge);
    run.needs("Connect Notion?", {
      correlationId: "call_ask_5",
      kind: "elsewhere",
      text: "Connect Notion?",
      options: [],
      multi: false,
      always: false,
    });
    expect(el.querySelector(".ask-card")).toBeNull();
    expect(el.querySelector(".thread-callout[data-tone=warning]")?.textContent).toContain(
      "Connect Notion?",
    );
    expect(el.querySelector(".thread-run [data-action=open-web]")).not.toBeNull();
  });
});
