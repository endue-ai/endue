// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { ENDUE_AGENT_VIEW, flipCard, loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
import { inspectPart } from "./inspect/inspect";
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

/** Miso's window on its Studio tab. */
async function sheet(lang: "en" | "ko" = "en") {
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

describe("the rest of an endue agent's sheet, in its window's inspector (ADR 0748)", () => {
  it("only_a_host_that_reads_them_opens_them_here", () => {
    for (const section of ["character", "wallpaper", "artifacts", "workspaces"]) {
      expect(inspectPart(section, { sheet: true })).toBe(section);
      expect(inspectPart(section)).toBeUndefined();
    }
    expect(inspectPart("analytics", { sheet: true })).toBeUndefined();
  });

  it("the_character_shows_its_face_and_changes_on_endue_ai", async () => {
    const { el, bridge } = await sheet();
    press(el, "[data-key=studio-character]");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Character");
    expect(panel(el)?.querySelector("[data-character] img")?.getAttribute("src")).toMatch(
      /^data:image\/svg\+xml;base64,/,
    );
    expect(panel(el)?.querySelector("[data-character]")?.textContent).toContain("Miso");
    press(panel(el), "[data-action=rc-web-character]");
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/character`);
  });

  it("a_built_in_wallpaper_is_chosen_and_turned_off", async () => {
    const { el, miso } = await sheet();
    press(el, "[data-key=studio-sheet-wallpaper]");
    const now = () => panel(el)?.querySelector("[data-wallpaper-now] .studio-insp-label");
    expect(now()?.textContent).toBe("Constellation");
    expect(
      panel(el)?.querySelector("[data-wallpaper=constellation] [data-current]"),
    ).not.toBeNull();
    expect(texts(panel(el), "[data-wallpaper] .studio-insp-label")).toEqual([
      "Glyph rain",
      "Constellation",
      "Flow",
      "Ripple grid",
      "Nebula",
      "No wallpaper",
    ]);
    press(panel(el), "[data-action=sh-wallpaper-nebula]");
    await settled();
    expect(miso.rows?.theme).toEqual({ wallpaper: { source: "builtin", id: "nebula" } });
    expect(now()?.textContent).toBe("Nebula");
    press(panel(el), "[data-action=sh-wallpaper-off]");
    await settled();
    expect(miso.rows?.theme).toEqual({});
    expect(now()?.textContent).toBe("No wallpaper");
    expect(panel(el)?.querySelector("[data-wallpaper=off] [data-current]")).not.toBeNull();
  });

  it("the_agents_files_are_listed_and_each_opens_on_endue_ai", async () => {
    const { el, bridge, studio } = await sheet();
    press(el, "[data-key=studio-row-outputs]");
    await settled(1);
    press(el, "[data-key=studio-outputs-outputs]");
    await settled();
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("Outputs");
    expect(texts(panel(el), "[data-output] .studio-insp-label")).toEqual([
      "week-plan.md",
      "inbox-summary.pdf",
      "calendar.png",
      "contacts.csv",
    ]);
    expect(panel(el)?.querySelector("[data-output=art_sample2]")?.textContent).toContain(
      "PDF · 182 kB",
    );
    press(panel(el)?.querySelector("[data-output=art_sample2]"), "[data-action=sh-output-open]");
    expect(bridge.fake.opened.at(-1)).toBe("https://endue.ai/outputs/art_sample2");
    expect(panel(el)?.querySelector("[data-action=sh-outputs-more]")).toBeNull();
    studio.outputs[MISO] = [];
    press(el, "[data-key=studio-outputs-workspace]");
    press(el, "[data-key=studio-outputs-outputs]");
    await settled();
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toBe(
      "No outputs yet. They’ll appear here once created in a conversation.",
    );
  });

  it("the_workspace_lists_none_and_looks_inside_on_endue_ai_in_korean", async () => {
    const { el, bridge } = await sheet("ko");
    press(el, "[data-key=studio-row-outputs]");
    await settled(1);
    press(el, "[data-key=studio-outputs-workspace]");
    expect(panel(el)?.querySelector("h2")?.textContent).toBe("워크스페이스");
    expect(panel(el)?.querySelector("[data-none]")?.textContent).toBe(
      "파일은 에이전트가 처음 Computer 를 쓸 때부터 여기에 보입니다.",
    );
    press(panel(el), "[data-action=rc-web-workspaces]");
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/workspaces`);
  });

  it("analytics_and_relations_open_endue_ai", async () => {
    const { el, bridge } = await sheet();
    press(el, "[data-key=studio-foot-analytics]");
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/analytics`);
    press(el, "[data-key=studio-foot-relations]");
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/studio/relations`);
    expect(panel(el)?.hidden).toBe(true);
  });
});
