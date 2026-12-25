// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { ENDUE_AGENT_VIEW, flipCard, loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
import { settle, testDesk } from "./test-desk";

const MISO = sampleAgentId(1);
const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  document.body.replaceChildren();
});

const settled = async (times = 6) => {
  for (let i = 0; i < times; i++) await settle();
};

async function documents(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  flipCard(desk.ctx, `${ENDUE_AGENT_VIEW}${MISO}`, true);
  await settled(4);
  press(el, "[data-key=studio-sheet-knowledge]");
  await settled();
  return { ...desk, el, kept: () => desk.studio.knowledge[MISO] ?? [] };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const panel = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-inspector]");
const row = (el: HTMLElement, id: string) => panel(el)?.querySelector(`[data-document=${id}]`);
const type = (scope: ParentNode | null | undefined, field: string, value: string) => {
  const f = scope?.querySelector<HTMLInputElement>(`[data-field=${field}]`);
  if (!f) throw new Error(`no field ${field}`);
  f.value = value;
  f.dispatchEvent(new Event("input"));
};

describe("an endue agent's documents in its window's inspector (ADR 0746)", () => {
  it("the_board_opens_the_documents_and_one_is_added", async () => {
    const { el, kept } = await documents();
    expect(panel(el)?.dataset.inspector).toBe("knowledge");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Documents");
    expect(row(el, "kd_sample1")?.querySelector("[data-doc-state]")?.textContent).toBe(
      "Searchable",
    );
    press(panel(el), "[data-action=kn-add]");
    const form = panel(el)?.querySelector("[data-form=knowledge-add]");
    type(form, "kn-title", "Office hours");
    type(form, "kn-content", "From 9 to 18.");
    press(form, "[data-action=kn-add-save]");
    await settled();
    expect(kept().map((d) => d.document.title)).toEqual(["Office hours", "Refund policy 2026"]);
    expect(panel(el)?.querySelector("[data-form=knowledge-add]")).toBeNull();
  });

  it("a_document_is_opened_edited_excluded_archived_and_deleted_after_asking", async () => {
    const { el, kept } = await documents();
    press(row(el, "kd_sample1"), "[data-action=kn-open]");
    await settled();
    expect(row(el, "kd_sample1")?.querySelector("pre")?.textContent).toBe(
      "Refunds within 14 days of purchase, to the card that paid.",
    );
    press(row(el, "kd_sample1"), "[data-action=kn-edit]");
    await settled();
    const form = row(el, "kd_sample1")?.querySelector("[data-form=knowledge-edit]");
    expect(form?.querySelector<HTMLTextAreaElement>("[data-field=kn-content]")?.value).toBe(
      "Refunds within 14 days of purchase, to the card that paid.",
    );
    type(form, "kn-content", "Refunds within 30 days.");
    press(form, "[data-action=kn-edit-save]");
    await settled();
    const doc = () => kept()[0]?.document;
    expect(doc()?.versionNo).toBe(2);
    expect(row(el, "kd_sample1")?.textContent).toContain("v2");
    const box = row(el, "kd_sample1")?.querySelector<HTMLInputElement>("[data-switch=kd_sample1]");
    if (!box) throw new Error("no switch");
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await settled();
    expect(doc()?.state).toBe("excluded");
    press(row(el, "kd_sample1"), "[data-action=kn-archive]");
    await settled();
    expect(doc()?.archived).toBe(true);
    expect(row(el, "kd_sample1")?.querySelector("[data-action=kn-archive]")?.textContent).toBe(
      "Restore",
    );
    press(row(el, "kd_sample1"), "[data-action=kn-delete]");
    expect(row(el, "kd_sample1")?.textContent).toContain('Delete "Refund policy 2026"?');
    press(row(el, "kd_sample1"), "[data-action=kn-delete-yes]");
    await settled();
    expect(kept()).toEqual([]);
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toContain("No documents yet");
  });

  it("a_document_that_moved_on_says_so_and_reads_the_list_again", async () => {
    const { el, kept } = await documents("ko");
    const stub = kept()[0];
    if (stub) stub.document.version = 5;
    press(row(el, "kd_sample1"), "[data-action=kn-archive]");
    await settled();
    const moved = panel(el)?.querySelector('.desk-error-panel[data-tone="warning"]');
    expect(moved?.textContent).toBe(
      "그 사이 자료가 바뀌었어요. 목록을 새로 불러왔으니 다시 시도해 주세요.",
    );
    press(row(el, "kd_sample1"), "[data-action=kn-archive]");
    await settled();
    expect(kept()[0]?.document.archived).toBe(true);
  });
});
