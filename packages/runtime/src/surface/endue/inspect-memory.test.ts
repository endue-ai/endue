// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { ENDUE_AGENT_VIEW, flipCard, loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
import { SEARCH_WAIT } from "./inspect/memory-control";
import { settle, testDesk } from "./test-desk";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

const settled = async (times = 4) => {
  for (let i = 0; i < times; i++) await settle();
};

async function memory(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  flipCard(desk.ctx, `${ENDUE_AGENT_VIEW}${MISO}`, true);
  await settled();
  press(el, "[data-key=studio-sheet-memory]");
  await settled();
  return { ...desk, el, kept: () => desk.studio.memories[MISO] ?? [] };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const panel = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-inspector]");
const texts = (el: ParentNode | null | undefined, selector: string) =>
  [...(el?.querySelectorAll(selector) ?? [])].map((n) => n.textContent);
const group = (el: HTMLElement, name: string) => panel(el)?.querySelector(`[data-group=${name}]`);
const row = (el: HTMLElement, id: string) => panel(el)?.querySelector(`[data-memory=${id}]`);
const type = (el: HTMLElement, selector: string, value: string) => {
  const f = panel(el)?.querySelector<HTMLInputElement>(selector);
  if (!f) throw new Error(`no field at ${selector}`);
  f.value = value;
  f.dispatchEvent(new Event(f.tagName === "SELECT" ? "change" : "input"));
};

describe("an endue agent's memory in its window's Studio inspector (ADR 0743)", () => {
  it("the_memories_stand_in_endue_ais_groups", async () => {
    const { el } = await memory();
    expect(panel(el)?.dataset.inspector).toBe("memory");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Memory");
    expect(panel(el)?.querySelector("[data-total]")?.textContent).toBe(
      "What this agent remembers persistently outside conversations · 13 total",
    );
    expect(texts(group(el, "commitments"), ".studio-mem-text")).toEqual([
      "Send the weekly report by Friday morning.",
      "Book the dentist for next month.",
    ]);
    expect(texts(group(el, "commitments"), "[data-status]")).toEqual([
      "Not started",
      "In progress",
    ]);
    // Pinned knowledge first.
    expect(texts(group(el, "knowledge"), ".studio-mem-text")[0]).toBe(
      "Put a source link on every summary.",
    );
    expect(texts(group(el, "knowledge"), "[data-kind]").slice(0, 4)).toEqual([
      "Rule",
      "Rule",
      "Rule",
      "Fact",
    ]);
    expect(texts(group(el, "log"), ".studio-mem-text")).toHaveLength(3);
    // The archive is folded.
    expect(group(el, "archived")?.querySelector("[data-memory]")).toBeNull();
    press(group(el, "archived"), "[data-action=mem-fold-archived]");
    expect(texts(group(el, "archived"), ".studio-mem-text")).toEqual(["Old: liked coffee."]);
    // No footer Save: Memory changes row by row.
    expect(panel(el)?.querySelector("[data-action=inspect-save]")).toBeNull();
  });

  it("a_memory_is_added_with_its_kind_key_and_pin", async () => {
    const { el, kept, store } = await memory();
    press(panel(el), "[data-action=mem-add]");
    expect(panel(el)?.querySelector("[data-field=mem-add-key]")).not.toBeNull();
    type(el, "[data-field=mem-add-type]", "episodic");
    expect(panel(el)?.querySelector("[data-field=mem-add-key]")).toBeNull();
    type(el, "[data-field=mem-add-type]", "procedural");
    type(el, "[data-field=mem-add-key]", "tone");
    type(el, "[data-field=mem-add-text]", "Keep the tone warm.");
    const pin = panel(el)?.querySelector<HTMLInputElement>("[data-field=mem-add-pinned]");
    if (pin) {
      pin.checked = true;
      pin.dispatchEvent(new Event("change"));
    }
    press(panel(el), "[data-action=mem-add-save]");
    await settled(6);
    expect(kept()[0]).toMatchObject({
      category: "procedural",
      key: "tone",
      text: "Keep the tone warm.",
      pinned: true,
    });
    expect(panel(el)?.querySelector("[data-form=memory]")).toBeNull();
    expect(texts(group(el, "knowledge"), ".studio-mem-text")).toContain("Keep the tone warm.");
    // The board's count follows.
    const facets = store.get().endue.facets[MISO];
    expect(facets?.state === "ready" && facets.value.memory?.rules).toBe(4);
  });

  it("a_row_is_pinned_edited_put_away_restored_and_deleted_after_asking", async () => {
    const { el, kept } = await memory();
    const tea = "mem_sample009";
    press(row(el, tea), "[data-action=mem-pin]");
    await settled(6);
    expect(kept().find((m) => m.id === tea)?.pinned).toBe(true);
    press(row(el, tea), "[data-action=mem-edit]");
    const area = row(el, tea)?.querySelector<HTMLTextAreaElement>("textarea");
    if (!area) throw new Error("no editor");
    area.value = "Likes jasmine tea.";
    area.dispatchEvent(new Event("input"));
    press(row(el, tea), "[data-action=mem-edit-save]");
    await settled(6);
    expect(kept().find((m) => m.id === tea)?.text).toBe("Likes jasmine tea.");
    press(row(el, tea), "[data-action=mem-archive]");
    await settled(6);
    expect(kept().find((m) => m.id === tea)?.archived).toBe(true);
    press(group(el, "archived"), "[data-action=mem-fold-archived]");
    press(row(el, tea), "[data-action=mem-restore]");
    await settled(6);
    expect(kept().find((m) => m.id === tea)?.archived).toBe(false);
    press(row(el, tea), "[data-action=mem-delete]");
    expect(row(el, tea)?.textContent).toContain("Delete this memory?");
    press(row(el, tea), "[data-action=mem-delete-cancel]");
    expect(kept().some((m) => m.id === tea)).toBe(true);
    press(row(el, tea), "[data-action=mem-delete]");
    press(row(el, tea), "[data-action=mem-delete-yes]");
    await settled(6);
    expect(kept().some((m) => m.id === tea)).toBe(false);
    expect(row(el, tea)).toBeNull();
  });

  it("a_promise_moves_on", async () => {
    const { el, kept } = await memory();
    const report = "mem_sample001";
    press(row(el, report), "[data-action=mem-advance]");
    await settled(6);
    expect(kept().find((m) => m.id === report)?.status).toBe("waiting");
    expect(row(el, report)?.querySelector("[data-action=mem-advance]")).toBeNull();
    press(row(el, report), "[data-action=mem-complete]");
    await settled(6);
    expect(kept().find((m) => m.id === report)?.status).toBe("done");
    expect(row(el, report)?.querySelector("[data-action=mem-complete]")).toBeNull();
  });

  it("the_search_reads_endue_ais_matches", async () => {
    const { el } = await memory();
    type(el, "[data-field=mem-search]", "green");
    await new Promise((resolve) => setTimeout(resolve, SEARCH_WAIT + 20));
    await settled();
    expect(texts(panel(el), ".studio-mem-text")).toEqual(["Likes green tea."]);
    type(el, "[data-field=mem-search]", "nothing like this");
    await new Promise((resolve) => setTimeout(resolve, SEARCH_WAIT + 20));
    await settled();
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toBe("No results found.");
  });

  it("a_failed_change_says_why_and_speaks_the_desks_language", async () => {
    const { el, studio } = await memory("ko");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("메모리");
    expect(texts(panel(el), "[data-group] > h3")).toEqual(["약속", "지식", "기록", "보관됨"]);
    studio.setSignedIn(false);
    press(row(el, "mem_sample001"), "[data-action=mem-pin]");
    await settled(6);
    // Signed out is no fault: it waits for the person, and says so.
    const said = panel(el)?.querySelector(".desk-error-panel");
    expect(said?.getAttribute("role")).toBe("status");
    expect(said?.querySelector(".desk-error-title")?.textContent).toBe(
      "저장하지 못했습니다. 로그아웃되어 있습니다. 로그인한 뒤 다시 시도하세요.",
    );
  });
});
