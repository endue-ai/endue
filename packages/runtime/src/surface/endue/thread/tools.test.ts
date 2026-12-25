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

const settled = async (times = 6) => {
  for (let i = 0; i < times; i++) await settle();
};
const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Miso's window on its newest conversation. */
async function window(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  await settled(8);
  return { ...desk, el };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const tools = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-thread-tools]");
const find = async (el: HTMLElement, words: string) => {
  const field = tools(el)?.querySelector<HTMLInputElement>("[data-field=find]");
  if (!field) throw new Error("no find field");
  field.value = words;
  field.dispatchEvent(new Event("input"));
  await rest(300);
  await settled();
};

describe("find in an endue agent's conversation and its pins (ADR 0750)", () => {
  it("the_find_bar_counts_the_matches_and_moves_to_each", async () => {
    const { el } = await window();
    expect(tools(el)?.hidden).toBe(true);
    press(el, "[data-action=find-open]");
    expect(tools(el)?.hidden).toBe(false);
    const count = () => tools(el)?.querySelector("[data-find-count]")?.textContent;
    await find(el, "f");
    expect(count()).toBe("Type at least 2 characters");
    await find(el, "o");
    await find(el, " zzz ");
    expect(count()).toBe("No results");
    await find(el, "on");
    expect(count()).toBe("1 / 2");
    const found = () => el.querySelector("[data-found]")?.getAttribute("data-message");
    expect(found()).toMatch(/_3$/);
    expect(tools(el)?.querySelector("[data-find-snippet] mark")?.textContent).toBe("on");
    press(tools(el), "[data-action=find-next]");
    await settled();
    expect(count()).toBe("2 / 2");
    expect(found()).toMatch(/_4$/);
    press(tools(el), "[data-action=find-close]");
    expect(tools(el)?.hidden).toBe(true);
    expect(el.querySelector("[data-found]")).toBeNull();
  });

  it("ctrl_f_opens_it_and_escape_closes_it", async () => {
    const { el } = await window();
    el.querySelector(".thread-list")?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }),
    );
    expect(tools(el)?.hidden).toBe(false);
    const field = tools(el)?.querySelector("[data-field=find]");
    field?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tools(el)?.hidden).toBe(true);
  });

  it("a_message_is_pinned_listed_and_unpinned_in_korean", async () => {
    const { el, bridge } = await window("ko");
    const row = () => el.querySelector<HTMLElement>(".thread-row.is-agent[data-message]");
    const id = row()?.getAttribute("data-message") ?? "";
    press(row(), "[data-action=pin-message]");
    await settled();
    const kept = Object.values(bridge.fake.thread.messages)
      .flat()
      .find((m) => m.id === id);
    expect(kept?.pinnedAt).toBeDefined();
    expect(row()?.querySelector("[data-pinned]")?.textContent).toBe("고정됨");
    expect(el.querySelector(".thread-head [data-action=pins-open]")?.textContent).toBe("1");
    press(el, "[data-action=pins-open]");
    await settled();
    const pin = tools(el)?.querySelector(`[data-pin="${id}"]`);
    expect(pin?.querySelector(".thread-pin-who")?.textContent).toBe("에이전트");
    press(pin, "[data-action=pin-remove]");
    await settled();
    expect(kept?.pinnedAt).toBeUndefined();
    expect(tools(el)?.querySelector("[data-none]")?.textContent).toContain(
      "아직 고정한 것이 없어요",
    );
    expect(row()?.querySelector("[data-pinned]")).toBeNull();
  });
});
