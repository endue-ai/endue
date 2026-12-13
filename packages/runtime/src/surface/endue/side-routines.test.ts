// @vitest-environment jsdom
import type { StudioWork } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { sampleAgentId } from "../../bridge/studio-fixtures";
import { loadEndue } from "../../system/endue";
import { endueAgentBody } from "./agent";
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

/** Miso's window with its Routines list shown. */
async function routines(lang: "en" | "ko" = "en") {
  const desk = testDesk(lang);
  desk.signIn();
  await loadEndue(desk.ctx);
  const { el, off } = endueAgentBody(desk.ctx, MISO);
  if (off) offs.push(off);
  document.body.append(el);
  await settled();
  press(el, "[data-panel=routines]");
  const row = (id: string) => el.querySelector<HTMLElement>(`.thread-panel [data-routine=${id}]`);
  const note = (id: string) => row(id)?.querySelector("[data-note]")?.textContent;
  return { ...desk, el, side: desk.studio.side, row, note };
}

const press = (el: ParentNode | null | undefined, selector: string) => {
  const button = el?.querySelector<HTMLElement>(selector);
  if (!button) throw new Error(`nothing to press at ${selector}`);
  button.click();
};

describe("an agent's routines changed from the side of its window (ADR 0753)", () => {
  it("the_switch_pauses_and_resumes_and_says_when_it_could_not", async () => {
    const { el, side, row, note } = await routines();
    const toggle = () => {
      const box = row("rt_brief")?.querySelector<HTMLInputElement>("[data-switch]");
      if (!box) throw new Error("no switch");
      box.click();
    };
    const brief = () => side.routines[MISO]?.find((r) => r.id === "rt_brief");
    toggle();
    await settled();
    expect(brief()?.enabled).toBe(false);
    expect(row("rt_brief")?.querySelector<HTMLInputElement>("[data-switch]")?.checked).toBe(false);
    // The tile counts the routines that are on.
    expect(el.querySelector("[data-count=routines]")?.textContent).toBe("1");
    expect(el.querySelector("[data-summary]")?.textContent).toBe("1 on · 2 paused");
    side.failing["studio.routines.update"] = "endue AI did not answer";
    toggle();
    await settled();
    expect(brief()?.enabled).toBe(false);
    expect(note("rt_brief")).toBe("Couldn’t resume the routine");
    delete side.failing["studio.routines.update"];
    toggle();
    await settled();
    expect(brief()?.enabled).toBe(true);
    expect(note("rt_brief")).toBeUndefined();
  });

  it("run_now_starts_a_run_and_says_why_endue_ai_would_not", async () => {
    const { side, row, note } = await routines();
    side.routines[MISO]?.push({
      id: "rt_once",
      name: "Remind me",
      enabled: true,
      oneTime: true,
      trigger: { kind: "schedule", text: "On Dec 20 at 9:00" },
    });
    press(row("rt_brief"), "[data-action=routine-run]");
    await settled();
    expect(note("rt_brief")).toBe("Started");
    expect(side.running).toEqual(["rt_brief"]);
    // Starting one reads the routines again, which lists the one-time routine.
    expect(side.reads.filter((r) => r === `routines:${MISO}`)).toHaveLength(2);
    press(row("rt_brief"), "[data-action=routine-run]");
    await settled();
    expect(note("rt_brief")).toBe("The previous run is still going. Try again when it finishes.");
    expect(row("rt_brief")?.querySelector("[data-note]")?.getAttribute("role")).toBe("alert");
    // A one-time routine is neither paused nor run early, as on endue.ai.
    expect(row("rt_once")?.querySelector("[data-switch]")).toBeNull();
    press(row("rt_once"), "[data-action=routine-run]");
    await settled();
    expect(note("rt_once")).toBe("This routine can’t be run right now.");
    // The note moves to the routine changed last.
    expect(note("rt_brief")).toBeUndefined();
  });

  it("delete_asks_first_and_cancel_keeps_it", async () => {
    const { side, row, el } = await routines();
    press(row("rt_digest"), "[data-action=routine-delete]");
    const ask = row("rt_digest")?.querySelector("[data-asking]");
    expect(ask?.textContent).toContain(
      "Delete “Weekly digest”? The routine is cancelled and removed from the list.",
    );
    expect(row("rt_digest")?.querySelector("[data-action=routine-run]")).toBeNull();
    press(ask, "[data-action=routine-keep]");
    expect(row("rt_digest")?.querySelector("[data-asking]")).toBeNull();
    side.failing["studio.routines.remove"] = "endue AI did not answer";
    press(row("rt_digest"), "[data-action=routine-delete]");
    press(row("rt_digest"), "[data-action=routine-delete-yes]");
    await settled();
    expect(row("rt_digest")?.querySelector("[data-note]")?.textContent).toBe(
      "Couldn’t delete the routine",
    );
    delete side.failing["studio.routines.remove"];
    press(row("rt_digest"), "[data-action=routine-delete]");
    press(row("rt_digest"), "[data-action=routine-delete-yes]");
    await settled();
    expect(side.routines[MISO]?.map((r) => r.id)).toEqual(["rt_brief", "rt_lead"]);
    expect(row("rt_digest")).toBeNull();
    expect(el.querySelectorAll(".thread-panel [data-routine]")).toHaveLength(2);
  });

  it("a_routine_and_new_routine_open_on_endue_ai_in_korean", async () => {
    const { el, bridge, row } = await routines("ko");
    press(row("rt_lead"), "[data-action=routine-open]");
    await settle();
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/routines/rt_lead`);
    const create = el.querySelector("[data-action=routine-new]");
    expect(create?.textContent).toBe("새 예약");
    press(el, "[data-action=routine-new]");
    await settle();
    expect(bridge.fake.opened.at(-1)).toBe(`https://endue.ai/agents/${MISO}/routines`);
    expect(row("rt_lead")?.querySelector("[data-action=routine-run]")?.textContent).toBe(
      "지금 실행",
    );
    press(row("rt_lead"), "[data-action=routine-delete]");
    expect(row("rt_lead")?.querySelector("[data-asking] p")?.textContent).toBe(
      "“New lead” 예약을 삭제할까요? 예약이 취소되고 목록에서 제거됩니다. 지난 실행 대화는 남습니다.",
    );
  });
});

describe("a reply that drew a widget on endue.ai (ADR 0753)", () => {
  it("says_so_and_opens_its_conversation", async () => {
    const desk = testDesk();
    desk.signIn();
    await loadEndue(desk.ctx);
    const drew: StudioWork = {
      phase: "completed",
      attempted: 2,
      succeeded: 2,
      failed: 0,
      groups: [
        { label: "web_search", calls: 1, failed: 0 },
        { label: "visualize", calls: 1, failed: 0 },
      ],
    };
    // Every conversation's last answer drew a chart, whichever conversation shows.
    for (const m of Object.values(desk.bridge.fake.thread.messages).flat())
      if (m.role === "assistant" && m.id.endsWith("_4")) m.work = drew;
    const { el, off } = endueAgentBody(desk.ctx, MISO);
    if (off) offs.push(off);
    document.body.append(el);
    await settled(8);
    const notes = el.querySelectorAll("[data-widgets]");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.textContent).toContain(
      "This reply made a chart, card or picture. It shows on endue.ai.",
    );
    press(notes[0], "[data-action=open-widgets]");
    await settle();
    expect(desk.bridge.fake.opened.at(-1)).toMatch(
      new RegExp(`^https://endue.ai/agents/${MISO}/conversations/`),
    );
  });
});
