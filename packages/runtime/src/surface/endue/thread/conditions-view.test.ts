// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../../bridge/studio-fixtures";
import { loadEndue } from "../../../system/endue";
import { endueAgentBody } from "../agent";
import { settle, testDesk } from "../test-desk";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

async function mounted() {
  const desk = testDesk("en");
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  await settle();
  await settle();
  return { ...desk, el };
}

const pick = (el: HTMLElement, id: string, value: string) => {
  const select = el.querySelector<HTMLSelectElement>(`#${id}`);
  if (!select) throw new Error(`no ${id}`);
  select.value = value;
  select.dispatchEvent(new Event("change"));
};

describe("an endue agent's composer sets a request's conditions (ADR 0730)", () => {
  it("the panel sets the model, Chrome, Slides and the mode; the line goes with them", async () => {
    const { el, bridge } = await mounted();
    el.querySelector<HTMLButtonElement>("[data-action=conditions]")?.click();
    const panel = el.querySelector<HTMLElement>(".cond-panel");
    expect(panel?.hidden).toBe(false);
    expect(
      [...(panel?.querySelectorAll("#cond-model option") ?? [])].map((o) => o.textContent),
    ).toEqual(["claude-sonnet-4.5 · default", "gpt-5.1", "gemini-3-pro"]);
    pick(el, "cond-model", "openai/gpt-5.1");
    el.querySelector<HTMLButtonElement>("[data-environment=chrome]")?.click();
    pick(el, "cond-format", "presentation");
    el.querySelector<HTMLButtonElement>("[data-level=ask]")?.click();
    await settle();
    expect(el.querySelector("[data-conditions]")?.textContent).toBe(
      "Chrome · Slides · Ask every time",
    );
    const t = bridge.fake.thread;
    const conversation = Object.keys(t.levels)[0];
    expect(conversation && t.levels[conversation]).toBe("ask");
    const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
    if (!field) throw new Error("no composer");
    field.value = "Make the quarterly deck";
    el.querySelector<HTMLButtonElement>("[data-action=send]")?.click();
    await settle();
    expect(t.lines.at(-1)).toMatchObject({
      text: "Make the quarterly deck",
      model: "openai/gpt-5.1",
      environment: "chrome",
      outputFormat: "presentation",
    });
    expect(t.lines.at(-1)?.approvalLevel).toBeUndefined();
  });

  it("a new chat starts with the mode chosen, but not with Allow all", async () => {
    const { el, bridge } = await mounted();
    el.querySelector<HTMLButtonElement>("[data-action=new-chat]")?.click();
    await settle();
    el.querySelector<HTMLButtonElement>("[data-action=conditions]")?.click();
    el.querySelector<HTMLButtonElement>("[data-level=allowAll]")?.click();
    await settle();
    el.querySelector<HTMLButtonElement>("[data-action=new-chat]")?.click();
    await settle();
    expect(el.querySelector("[data-conditions]")?.textContent).toBe("");
    el.querySelector<HTMLButtonElement>("[data-level=ask]")?.click();
    const field = el.querySelector<HTMLTextAreaElement>(".thread-field");
    if (!field) throw new Error("no composer");
    field.value = "Plan my week";
    el.querySelector<HTMLButtonElement>("[data-action=send]")?.click();
    await settle();
    expect(bridge.fake.thread.lines.at(-1)?.approvalLevel).toBe("ask");
  });
});
