// @vitest-environment jsdom
// The feed's calendar and mail ask the person the first time. The question waits for the desk's
// start, when the person's settings are read (one who turned the calendar off was asked for it at
// every start), and for a desk with no overlay on it (it came over the first run).
import { afterEach, describe, expect, it } from "vitest";
import { SETTLE_MS } from "./clear";
import { desk, notice, standup } from "./fixtures";

afterEach(() => document.body.replaceChildren());

type Desk = ReturnType<typeof desk>;

/** The kinds the feed asked the person for. */
const asked = (d: Desk) =>
  d.core.call.mock.calls.flatMap(([method, params]) =>
    method === "perm.request" ? (params.permission?.kinds ?? []) : [],
  );

/** A desk whose start is not over yet, and what ends it. */
function starting(settings: Record<string, unknown> = {}, settle = 0) {
  let end = () => {};
  const started = new Promise<void>((resolve) => {
    end = resolve;
  });
  const d = desk(settings, [standup], undefined, { started, settle });
  return { d, end };
}

function overlay(): HTMLElement {
  const section = document.createElement("section");
  section.className = "desk-surface desk-surface--overlay";
  document.body.append(section);
  return section;
}

describe("the feed's first question", () => {
  it("waits for the desk's start, then asks once for each kind and tells what it read", async () => {
    const { d, end } = starting();
    await d.settle();
    await d.look();
    expect(asked(d)).toEqual([]);
    end();
    await d.settle();
    await d.look();
    await d.look();
    expect(asked(d)).toEqual(["event", "message"]);
    expect(d.said).toEqual(["10분 뒤에 ‘Standup’ 일정이 있어요. 회의 링크 열까요?"]);
    d.off();
  });

  it("never asks for a source the person turned off, as their settings say once read", async () => {
    const { d, end } = starting();
    await d.settle();
    d.set("desk.eris.feed.calendar", false);
    end();
    await d.settle();
    await d.look();
    expect(asked(d)).toEqual(["message"]);
    d.set("desk.eris.feed.mail", false);
    d.set("desk.eris.feed.calendar", true);
    await d.look();
    expect(asked(d)).toEqual(["message", "event"]);
    d.off();
  });

  it("does not come over the first run, nor right after it", async () => {
    const first = overlay();
    const { d, end } = starting({}, SETTLE_MS);
    end();
    await d.settle();
    await d.look();
    d.later(SETTLE_MS * 10);
    await d.look();
    expect(asked(d)).toEqual([]);
    first.hidden = true;
    await d.look();
    d.later(SETTLE_MS - 1);
    await d.look();
    expect(asked(d)).toEqual([]);
    d.later(1);
    await d.look();
    expect(asked(d)).toEqual(["event", "message"]);
    d.off();
  });

  it("starts the wait again when another overlay comes, and asks in spite of one afterwards", async () => {
    const { d, end } = starting({}, SETTLE_MS);
    end();
    await d.settle();
    await d.look();
    const palette = overlay();
    d.later(SETTLE_MS);
    await d.look();
    palette.remove();
    await d.look();
    expect(asked(d)).toEqual([]);
    d.later(SETTLE_MS);
    await d.look();
    expect(asked(d)).toEqual(["event", "message"]);
    // Asked, the sources go on under an overlay: a meeting is told while the palette is open.
    document.body.append(palette);
    const reads = () => d.core.call.mock.calls.filter(([method]) => method === "data.query").length;
    const before = reads();
    await d.look();
    expect(reads()).toBeGreaterThan(before);
    d.off();
  });

  it("turns a source off when the person says no, and asks again when they turn it on", async () => {
    const d = desk({}, [standup], undefined, { answers: { event: false } });
    await d.settle();
    await d.settle();
    expect(d.value("desk.eris.feed.calendar")).toBe(false);
    expect(d.value("desk.eris.briefing.schedule")).toBe(false);
    expect(d.value("desk.eris.feed.mail")).toBeUndefined();
    expect(d.value("desk.eris.briefing.mail")).toBeUndefined();
    await d.look();
    expect(asked(d)).toEqual(["event", "message"]);
    // The next start of the desk, with the settings this one left: no question.
    d.off();
    const next = desk({ "desk.eris.feed.calendar": false }, [standup]);
    await next.settle();
    await next.look();
    expect(asked(next)).toEqual(["message"]);
    next.off();
  });

  it("asks at once when the switch goes on, past the no of this session", async () => {
    const answers: Record<string, boolean> = { event: false };
    const d = desk({}, [standup], undefined, { answers });
    await d.settle();
    await d.settle();
    answers.event = true;
    d.set("desk.eris.feed.calendar", true);
    await d.settle();
    await d.settle();
    expect(asked(d)).toEqual(["event", "message", "event"]);
    const last = d.core.call.mock.calls.filter(([method]) => method === "perm.request").at(-1);
    expect(last?.[1]).toMatchObject({ again: true });
    expect(d.said).toEqual(["10분 뒤에 ‘Standup’ 일정이 있어요. 회의 링크 열까요?"]);
    // On already, set once more: no question.
    d.set("desk.eris.feed.calendar", true);
    await d.settle();
    expect(asked(d)).toHaveLength(3);
    d.off();
  });

  it("leaves the switch on when the question could not be asked", async () => {
    const d = desk({}, [standup], undefined, { answers: { event: Error("cancelled") } });
    await d.settle();
    await d.settle();
    await d.look();
    expect(d.value("desk.eris.feed.calendar")).toBeUndefined();
    d.off();
  });

  it("hears the desk's notices meanwhile, and asks nothing once the desk is gone", async () => {
    const { d, end } = starting();
    await d.settle();
    d.push(notice("이번 주 한도가 거의 찼어요"));
    await d.settle();
    expect(d.said).toEqual(["이번 주 한도가 거의 찼어요. 사용량 열어볼까요?"]);
    d.off();
    end();
    await d.settle();
    expect(asked(d)).toEqual([]);
  });
});
