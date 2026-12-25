// @vitest-environment jsdom
// The briefing at the desk's start (ADR 0626). It came before the person's settings were read: one
// who had turned it off got it, its questions came in the computer's language, and all of it came
// over the first run. It waits for the end of the start and for a desk no overlay covers.
import { afterEach, describe, expect, it } from "vitest";
import { SETTLE_MS } from "../feed/clear";
import { readsOf } from "../feed/reads";
import { sourceKey } from "../feed/settings";
import { at, cleared, desk, offs } from "./fixtures";
import { BRIEFING_KEY, kindKey, partKey } from "./settings";

afterEach(cleared);

/** The end of a desk's start, for the test to give. */
function start() {
  let end = () => {};
  const started = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { started, end };
}

describe("Eris's briefing as the desk starts", () => {
  it("is not given, and asks nothing, when the person turned it off", async () => {
    const { started, end } = start();
    const d = desk({ started });
    await d.settle();
    d.tick();
    await d.settle();
    expect([d.said, d.asked()]).toEqual([[], []]);
    d.set("desk.eris.briefing.morning", false);
    end();
    await d.settle();
    d.tick();
    await d.settle();
    expect([d.said, d.asked()]).toEqual([[], []]);
    expect(d.kept.get(BRIEFING_KEY)).toBeUndefined();
  });

  it("asks in the desk's language, once the start is over", async () => {
    const { started, end } = start();
    const d = desk({ started });
    d.store.set({ lang: "ko" });
    await d.settle();
    d.store.set({ lang: "en" });
    end();
    await d.settle();
    expect(d.said).toHaveLength(1);
    const reasons = d.core.call.mock.calls.flatMap(([method, { reason }]) =>
      method === "perm.request" ? [reason ?? ""] : [],
    );
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.filter((reason) => /[가-힣]/.test(reason))).toEqual([]);
  });

  it("does not come over the first run; it comes once the desk has been clear for a while", async () => {
    const first = document.createElement("section");
    first.className = "desk-surface desk-surface--overlay";
    document.body.append(first);
    const d = desk({ settle: SETTLE_MS });
    await d.settle();
    d.later(SETTLE_MS * 2);
    d.tick();
    await d.settle();
    expect([d.said, d.asked()]).toEqual([[], []]);
    first.remove();
    d.tick();
    d.later(SETTLE_MS);
    d.tick();
    await d.settle();
    expect(d.said).toHaveLength(1);
  });

  it("knows meanwhile that today's was given, so that the greeting is not held for it", async () => {
    const { started } = start();
    const today = { morning: "2026-12-14" };
    const d = desk({ started, now: at(9), stored: { [BRIEFING_KEY]: today } });
    expect(d.briefing.due()).toBe(true);
    await d.settle();
    expect(d.briefing.due()).toBe(false);
  });

  it("gives nothing once the desk is gone", async () => {
    const { started, end } = start();
    const d = desk({ started });
    await d.settle();
    d.briefing.dispose();
    end();
    await d.settle();
    expect([d.said, d.asked()]).toEqual([[], []]);
  });
});

// ADR 0998: three cards in a row met a person who had just arrived. What the desk asks, it asks
// at one moment, so the questions share a sheet.
describe("the weather is asked for beside the calendar and the mail", () => {
  const early = { now: at(5) };

  it("asks for its hosts the moment the feed asks for a kind, though no briefing is due", async () => {
    const d = desk(early);
    await d.settle();
    expect(d.asked()).toEqual([]);
    void readsOf(d.core as never, () => "en").allowed("event");
    void readsOf(d.core as never, () => "en").allowed("message");
    await d.settle();
    // With the questions that brought it, and after them: the sheet lists it last.
    expect(d.asked()).toEqual(["event", "message", "net:fetch"]);
    // Asked once: the same answer serves the briefing when it is due.
    void readsOf(d.core as never, () => "en").allowed("event");
    expect(d.asked()).toHaveLength(3);
  });

  it("asks for none where the weather is off, or no briefing is ever given", async () => {
    const off = desk({ ...early, settings: { [partKey("weather")]: false } });
    void readsOf(off.core as never, () => "en").allowed("event");
    await off.settle();
    expect(off.asked()).toEqual(["event"]);
    const never = desk({
      ...early,
      settings: { [kindKey("morning")]: false, [kindKey("evening")]: false },
    });
    void readsOf(never.core as never, () => "en").allowed("message");
    await never.settle();
    expect(never.asked()).toEqual(["message"]);
  });

  it("asks for none beside a kind the desk holds already: no question comes for that", async () => {
    const d = desk(early);
    const call = d.core.call.getMockImplementation();
    // The calendar was chosen in the first run: the desk holds its read, the mail's not.
    const held = async (method: string, params: { permission?: { kinds?: string[] } }) => {
      if (method === "perm.query")
        return { grants: params.permission?.kinds?.[0] === "event" ? [{ grantId: "g-1" }] : [] };
      return call?.(method, params as never);
    };
    d.core.call.mockImplementation(held as never);
    await readsOf(d.core as never, () => "en").allowed("event");
    await d.settle();
    expect(d.asked()).toEqual(["event"]);
    // The mail's is a question: the weather's comes with it.
    void readsOf(d.core as never, () => "en").allowed("message");
    await d.settle();
    expect(d.asked()).toEqual(["event", "message", "net:fetch"]);
  });

  it("stops listening when the briefing is taken down", async () => {
    const d = desk(early);
    for (const off of offs.splice(0)) off();
    void readsOf(d.core as never, () => "en").allowed("event");
    await d.settle();
    expect(d.asked()).toEqual(["event"]);
  });
});

describe("a no to one of the briefing's questions", () => {
  it("turns that part off, so no later briefing asks, and leaves the others", async () => {
    const d = desk({ refuses: new Set(["event", "net:fetch"]) });
    await d.settle();
    // Nothing is left to tell (no mail came), so she says nothing by herself (ADR 0998); the no
    // is kept all the same.
    expect(d.said).toEqual([]);
    expect(d.value(partKey("schedule"))).toBe(false);
    // The question named her reminders too, so the no is for them as well.
    expect(d.value(sourceKey("calendar"))).toBe(false);
    expect(d.value(partKey("weather"))).toBe(false);
    expect([d.value(partKey("mail")), d.value(sourceKey("mail"))]).toEqual([undefined, undefined]);
    await d.commands.get("desk.briefing.show")?.run({}, undefined as never);
    expect(d.asked().sort()).toEqual(["event", "message", "net:fetch"]);
  });

  it("is asked again once the person turns the part on", async () => {
    const refuses = new Set(["event", "net:fetch"]);
    const d = desk({ refuses });
    await d.settle();
    refuses.clear();
    d.set(partKey("schedule"), true);
    d.set(partKey("weather"), true);
    await d.commands.get("desk.briefing.show")?.run({}, undefined as never);
    expect(d.asked().sort()).toEqual(["event", "event", "message", "net:fetch", "net:fetch"]);
    const again = d.core.call.mock.calls.filter(([, params]) => params.again === true);
    expect(again).toHaveLength(2);
    expect(d.value(partKey("schedule"))).toBe(true);
    expect(d.value(partKey("weather"))).toBe(true);
  });

  it("is no answer while the question still waits: the part stays on", async () => {
    const d = desk({ unanswered: true });
    await new Promise((resolve) => setTimeout(resolve, 60));
    // With nothing to tell yet she waits for the answers (ADR 0998); no part is switched off.
    expect(d.said).toEqual([]);
    expect(d.briefing.due()).toBe(true);
    expect(d.value(partKey("schedule"))).toBeUndefined();
    expect(d.value(partKey("weather"))).toBeUndefined();
  });
});
