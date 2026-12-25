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

async function studio(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  flipCard(desk.ctx, `${ENDUE_AGENT_VIEW}${MISO}`, true);
  for (let i = 0; i < 4; i++) await settle();
  const miso = desk.studio.records.find((r) => r.agent.id === MISO);
  if (!miso) throw new Error("no Miso");
  return { ...desk, el, miso };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const inspector = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-inspector]");
const field = <T extends HTMLElement = HTMLInputElement>(el: HTMLElement, name: string) => {
  const found = inspector(el)?.querySelector<T>(`[data-field="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};
const type = (el: HTMLElement, name: string, value: string) => {
  const f = field(el, name);
  f.value = value;
  f.dispatchEvent(new Event(f.tagName === "SELECT" ? "change" : "input"));
};
const saveButton = (el: HTMLElement) =>
  inspector(el)?.querySelector<HTMLButtonElement>("[data-action=inspect-save]");
const save = async (el: HTMLElement) => {
  press(inspector(el), "[data-action=inspect-save]");
  for (let i = 0; i < 4; i++) await settle();
};

describe("an endue agent's Studio inspector in its window (ADR 0742)", () => {
  it("the_profile_saves_only_what_changed", async () => {
    const { el, miso, store } = await studio();
    press(el, "[data-key=studio-profile]");
    expect(inspector(el)?.hidden).toBe(false);
    expect(inspector(el)?.dataset.inspector).toBe("profile");
    expect(inspector(el)?.querySelector("h2")?.textContent).toBe("Profile");
    expect(field(el, "name").value).toBe("Miso");
    expect(inspector(el)?.querySelector("[data-handle]")?.textContent).toBe(`@${miso.agent.slug}`);
    expect(field<HTMLSelectElement>(el, "language").value).toBe("ko");
    expect(saveButton(el)?.disabled).toBe(true);
    type(el, "name", "Miso Kim");
    type(el, "language", "en");
    expect(saveButton(el)?.disabled).toBe(false);
    // Typing back what endue AI has changes nothing.
    type(el, "language", "ko");
    await save(el);
    expect(miso.agent.name).toBe("Miso Kim");
    expect(miso.identity.languages).toEqual(["ko", "en"]);
    expect(store.get().endue.agents.find((a) => a.id === MISO)?.name).toBe("Miso Kim");
    expect(inspector(el)?.querySelector("[data-saved]")?.textContent).toBe("Saved");
    expect(field(el, "name").value).toBe("Miso Kim");
    expect(saveButton(el)?.disabled).toBe(true);
  });

  it("the_prompt_saves_a_revision_and_restores_an_earlier_one", async () => {
    const { el, miso } = await studio();
    press(el, "[data-key=studio-sheet-prompt]");
    expect(inspector(el)?.querySelector("[data-rev]")?.textContent).toBe("Active rev 1");
    expect(field<HTMLTextAreaElement>(el, "content").value).toBe("Answer briefly, in Korean.");
    type(el, "content", "Answer in English, with sources.");
    await save(el);
    expect(miso.revisions.map((r) => r.rev)).toEqual([1, 2]);
    expect(inspector(el)?.querySelector("[data-rev]")?.textContent).toBe("Active rev 2");
    const earlier = inspector(el)?.querySelector("[data-revision='1']");
    expect(earlier?.textContent).toContain("Manual");
    press(earlier, "[data-action=inspect-restore]");
    for (let i = 0; i < 4; i++) await settle();
    expect(miso.revisions.at(-1)?.content).toBe("Answer briefly, in Korean.");
    expect(inspector(el)?.querySelector("[data-revision='3']")?.textContent).toContain(
      "Restored (←1)",
    );
    expect(inspector(el)?.querySelector("[data-revision='3'] .studio-insp-inuse")).not.toBeNull();
  });

  it("the_model_is_chosen_from_the_agents_models", async () => {
    const { el, miso } = await studio();
    press(el, "[data-key=studio-sheet-model]");
    await settle();
    const options = [...field<HTMLSelectElement>(el, "model").options].map((o) => o.value);
    expect(options).toEqual([
      "",
      "anthropic/claude-sonnet-4.5",
      "openai/gpt-5.1",
      "google/gemini-3-pro",
    ]);
    expect(field<HTMLSelectElement>(el, "model").value).toBe("anthropic/claude-sonnet-4.5");
    type(el, "model", "openai/gpt-5.1");
    await save(el);
    expect(miso.settings.model.default).toBe("openai/gpt-5.1");
    // Platform default clears it.
    type(el, "model", "");
    await save(el);
    expect(miso.settings.model.default).toBeUndefined();
  });

  it("settings_change_visibility_turn_the_agent_off_and_delete_it_after_asking", async () => {
    const { el, miso, store } = await studio();
    press(el, "[data-key=studio-foot-settings]");
    const choice = (value: string) =>
      inspector(el)?.querySelector<HTMLInputElement>(`[data-key=insp-visibility-${value}]`);
    expect(choice("private")?.checked).toBe(true);
    choice("unlisted")?.click();
    await save(el);
    expect(miso.settings.visibility).toBe("unlisted");
    press(inspector(el), "[data-action=inspect-status]");
    for (let i = 0; i < 4; i++) await settle();
    expect(miso.agent.status).toBe("inactive");
    expect(inspector(el)?.querySelector("[data-action=inspect-status]")?.textContent).toBe(
      "Turn on",
    );
    press(inspector(el), "[data-action=inspect-delete]");
    expect(inspector(el)?.querySelector("[data-group=delete]")?.textContent).toContain(
      "Delete Miso?",
    );
    press(inspector(el), "[data-action=inspect-delete-cancel]");
    expect(miso.agent.status).toBe("inactive");
    press(inspector(el), "[data-action=inspect-delete]");
    press(inspector(el), "[data-action=inspect-delete-yes]");
    for (let i = 0; i < 4; i++) await settle();
    expect(miso.agent.status).toBe("deleted");
    expect(store.get().endue.agents.some((a) => a.id === MISO)).toBe(false);
  });

  it("endue_ai_only_parts_close_it_and_escape_closes", async () => {
    const { el } = await studio();
    press(el, "[data-key=studio-sheet-prompt]");
    expect(inspector(el)?.hidden).toBe(false);
    press(el, "[data-key=studio-foot-analytics]");
    expect(inspector(el)?.hidden).toBe(true);
    press(el, "[data-key=studio-sheet-prompt]");
    expect(inspector(el)?.hidden).toBe(false);
    inspector(el)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(inspector(el)?.hidden).toBe(true);
  });

  it("a_failed_save_says_why_and_keeps_the_words", async () => {
    const { el, studio: stub } = await studio();
    press(el, "[data-key=studio-profile]");
    type(el, "role", "Plans my week");
    stub.setSignedIn(false);
    await save(el);
    expect(inspector(el)?.querySelector(".desk-error-title")?.textContent).toBe(
      "Could not save. You are signed out. Sign in, then try again.",
    );
    expect(field<HTMLTextAreaElement>(el, "role").value).toBe("Plans my week");
    expect(saveButton(el)?.disabled).toBe(false);
  });

  it("speaks_the_desks_language", async () => {
    const { el } = await studio("ko");
    press(el, "[data-key=studio-foot-settings]");
    expect(inspector(el)?.querySelector("h2")?.textContent).toBe("설정");
    expect(inspector(el)?.querySelector("[data-group=visibility] legend")?.textContent).toBe(
      "공개 범위",
    );
    expect(saveButton(el)?.textContent).toBe("저장");
  });
});
