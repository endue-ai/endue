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

async function studio(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  flipCard(desk.ctx, `${ENDUE_AGENT_VIEW}${MISO}`, true);
  await settled(4);
  const miso = desk.studio.records.find((r) => r.agent.id === MISO);
  if (!miso) throw new Error("no Miso");
  return { ...desk, el, miso };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};
const panel = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-inspector]");
const texts = (el: ParentNode | null | undefined, selector: string) =>
  [...(el?.querySelectorAll(selector) ?? [])].map((n) => n.textContent);
const flip = (el: HTMLElement, key: string, on: boolean) => {
  const box = panel(el)?.querySelector<HTMLInputElement>(`[data-switch="${key}"]`);
  if (!box) throw new Error(`no switch ${key}`);
  box.checked = on;
  box.dispatchEvent(new Event("change"));
};

describe("an endue agent's traits, tools and skills in its window's inspector (ADR 0744)", () => {
  it("a_trait_switches_on_endue_ai_and_dream_stays_on_the_web", async () => {
    const { el, miso, bridge } = await studio();
    press(el, "[data-key=studio-sheet-trait]");
    expect(panel(el)?.dataset.inspector).toBe("trait");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Trait");
    expect(texts(panel(el), "[data-ability] .studio-insp-label")).toEqual([
      "Personality",
      "Self-evolving",
      "Dream",
      "Self Configuration",
      "Autonomy",
    ]);
    const dream = panel(el)?.querySelector<HTMLInputElement>('[data-switch="dream"]');
    expect(dream?.disabled).toBe(true);
    flip(el, "self_evolving", true);
    await settled();
    expect(miso.traits?.find((t) => t.key === "self_evolving")?.enabled).toBe(true);
    expect(
      panel(el)?.querySelector<HTMLInputElement>('[data-switch="self_evolving"]')?.checked,
    ).toBe(true);
    flip(el, "personality", false);
    await settled();
    expect(miso.traits?.find((t) => t.key === "personality")?.enabled).toBe(false);
    press(panel(el), "[data-action=ab-web-trait]");
    await settled(2);
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/trait`);
  });

  it("a_tool_group_switches_off_and_back", async () => {
    const { el, miso } = await studio();
    press(el, "[data-key=studio-sheet-tools]");
    expect(panel(el)?.dataset.inspector).toBe("tools");
    expect(texts(panel(el), "[data-ability] .studio-insp-label")).toEqual(["browser", "Devices"]);
    expect(texts(panel(el), "[data-ability=workspace] .studio-insp-hint")).toEqual([
      "Prepares Computer or Chrome when a task needs one.",
    ]);
    flip(el, "workspace", false);
    await settled();
    expect(miso.settings.disabledToolGroups).toEqual(["workspace"]);
    expect(panel(el)?.querySelector<HTMLInputElement>('[data-switch="workspace"]')?.checked).toBe(
      false,
    );
    flip(el, "workspace", true);
    await settled();
    expect(miso.settings.disabledToolGroups).toEqual([]);
  });

  it("an_installed_skill_is_added_switched_and_removed_after_asking", async () => {
    const { el, miso } = await studio();
    press(el, "[data-key=studio-sheet-skills]");
    expect(panel(el)?.dataset.inspector).toBe("skills");
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toBe("No skills attached.");
    press(panel(el), "[data-action=ab-skill-add]");
    await settled();
    expect(texts(panel(el), "[data-installed] .studio-insp-label")).toEqual([
      "Mail triage",
      "Morning brief",
    ]);
    press(panel(el)?.querySelector("[data-installed=sk_triage]"), "[data-action=ab-skill-add-one]");
    await settled();
    expect(miso.skills?.map((s) => s.name)).toEqual(["Mail triage"]);
    expect(panel(el)?.querySelector("[data-form=skills]")).toBeNull();
    const id = miso.skills?.[0]?.id ?? "";
    flip(el, id, false);
    await settled();
    expect(miso.skills?.[0]?.enabled).toBe(false);
    // What is on the agent is not offered again.
    press(panel(el), "[data-action=ab-skill-add]");
    await settled();
    expect(texts(panel(el), "[data-installed] .studio-insp-label")).toEqual(["Morning brief"]);
    press(panel(el), "[data-action=ab-skill-add-cancel]");
    press(panel(el)?.querySelector(`[data-ability="${id}"]`), "[data-action=ab-skill-remove]");
    expect(panel(el)?.textContent).toContain('Remove the "Mail triage" skill?');
    press(panel(el), "[data-action=ab-skill-remove-yes]");
    await settled();
    expect(miso.skills).toEqual([]);
  });

  it("a_failed_change_says_why_and_speaks_the_desks_language", async () => {
    const { el, studio: stub } = await studio("ko");
    press(el, "[data-key=studio-sheet-tools]");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("내장 툴");
    stub.setSignedIn(false);
    flip(el, "workspace", false);
    await settled();
    // Signed out is no fault: it waits for the person, and says so.
    const said = panel(el)?.querySelector(".desk-error-panel");
    expect(said?.getAttribute("role")).toBe("status");
    expect(said?.querySelector(".desk-error-title")?.textContent).toBe(
      "저장하지 못했습니다. 로그아웃되어 있습니다. 로그인한 뒤 다시 시도하세요.",
    );
  });
});
