// @vitest-environment jsdom
// Eris gives the morning briefing and the evening wrap-up when the moment allows (ADR 0626, #1274).
import type { AttentionState } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayOf } from "../eris/manner";
import { GREETED_KEY } from "../eris/speak-up";
import { waitingFor } from "../eris/waiting";
import { mountPhoneTell } from "../phone/tell";
import { at, cleared, desk, offs } from "./fixtures";
import { BRIEFING_KEY } from "./settings";

afterEach(cleared);

describe("Eris's briefing", () => {
  it("at the first show after the morning time she gives the briefing once, with its card", async () => {
    const d = desk();
    expect(d.briefing.due()).toBe(true);
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]?.startsWith("Good morning.")).toBe(true);
    expect(d.said[0]).toContain("Stand-up");
    expect(d.aloud).toHaveBeenCalledOnce();
    const card = d.card();
    expect(card?.hidden).toBe(false);
    expect(card?.querySelectorAll("[data-part]").length).toBeGreaterThan(0);
    expect(d.kept.get(BRIEFING_KEY)).toMatchObject({ morning: dayOf(at(7, 5)) });
    expect(d.kept.get(GREETED_KEY)).toBe(dayOf(at(7, 5)));
    expect(d.briefing.due()).toBe(false);
    document.dispatchEvent(new Event("visibilitychange"));
    d.tick();
    await d.settle();
    expect(d.said).toHaveLength(1);
  });

  // ADR 0998: on the day a desk is new nothing ended and nothing waits. Told unasked that is noise.
  it("with nothing to tell she gives no briefing by herself, and keeps her greeting", async () => {
    const nothing = new Set(["event", "message", "net:fetch"]);
    const d = desk({ refuses: nothing });
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.aloud).not.toHaveBeenCalled();
    expect(d.card()?.hidden ?? true).toBe(true);
    // Not made again at every look today, and the day's greeting is still hers to give.
    expect(d.kept.get(BRIEFING_KEY)).toMatchObject({ morning: dayOf(at(7, 5)) });
    expect(d.kept.get(GREETED_KEY)).not.toBe(dayOf(at(7, 5)));
    expect(d.briefing.due()).toBe(false);
    d.tick();
    await d.settle();
    expect(d.said).toEqual([]);
    // Asked for, it is answered and shown all the same: one quiet line.
    const show = d.commands.get("desk.briefing.show");
    const asked = (await show?.run({}, undefined as never)) as { sentences: string[] };
    expect(asked.sentences.length).toBeGreaterThan(0);
    expect(d.card()?.hidden).toBe(false);
    expect(d.said).toEqual([]);
  });

  it("an evening with nothing to tell passes too, and one event is enough for a morning", async () => {
    const nothing = new Set(["event", "message", "net:fetch"]);
    const evening = desk({
      now: at(18, 5),
      refuses: nothing,
      stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } },
    });
    await evening.settle();
    expect(evening.said).toEqual([]);
    expect(evening.kept.get(BRIEFING_KEY)).toMatchObject({ evening: dayOf(at(18, 5)) });
    // The calendar alone tells something: the briefing is given as ever.
    const morning = desk({ refuses: new Set(["message", "net:fetch"]) });
    await morning.settle();
    expect(morning.said).toHaveLength(1);
    expect(morning.said[0]).toContain("Stand-up");
  });

  it("held while do-not-disturb, a locked screen or her listening, then given", async () => {
    const dnd = desk({ settings: { "desk.notify.dnd": true } });
    await dnd.settle();
    expect(dnd.said).toEqual([]);
    dnd.set("desk.notify.dnd", false);
    await dnd.settle();
    expect(dnd.said).toHaveLength(1);

    const locked = desk({ locked: true });
    await locked.settle();
    expect(locked.said).toEqual([]);
    locked.lock(false);
    await locked.settle();
    expect(locked.said).toHaveLength(1);

    const listening = desk({ now: at(7, 30) });
    listening.store.set({ eris: { ...listening.store.get().eris, state: "listening" } });
    await listening.settle();
    expect(listening.said).toEqual([]);
    listening.store.set({ eris: { ...listening.store.get().eris, state: "idle" } });
    await listening.settle();
    expect(listening.said).toHaveLength(1);
  });

  it("the evening wrap-up comes at its time while the desk shows", async () => {
    const d = desk({ now: at(17, 59), stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } } });
    await d.settle();
    expect(d.said).toEqual([]);
    d.later(60_000);
    d.tick();
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.kept.get(BRIEFING_KEY)).toMatchObject({ evening: dayOf(at(18)) });
  });

  it("desk.briefing.show answers the lines and shows the card", async () => {
    const d = desk({ now: at(9), stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } } });
    await d.settle();
    expect(d.said).toEqual([]);
    const spec = d.commands.get("desk.briefing.show");
    expect(spec?.agent?.readOnly).toBe(true);
    const answer = (await spec?.run({}, undefined as never)) as { speech: string; rows: unknown[] };
    expect(answer.speech).toContain("Stand-up");
    expect(answer.rows.length).toBeGreaterThan(0);
    expect(d.said).toEqual([]);
    expect(d.card()?.hidden).toBe(false);
  });

  it("desk.briefing.show never waits on a question the person has not answered (#1643)", async () => {
    const d = desk({
      now: at(9),
      stored: { [BRIEFING_KEY]: { morning: dayOf(at(7)) } },
      unanswered: true,
    });
    await d.settle();
    const show = d.commands.get("desk.briefing.show");
    const started = Date.now();
    const first = (await show?.run({}, undefined as never)) as { speech: string; late?: string[] };
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(first.late).toEqual(expect.arrayContaining(["schedule", "mail"]));
    expect(first.speech).not.toContain("Stand-up");
    // The question stays open: once the person answers, the next briefing has the schedule.
    d.answer();
    await d.settle();
    const next = (await show?.run({}, undefined as never)) as { speech: string; late?: string[] };
    expect(next.late).toBeUndefined();
    expect(next.speech).toContain("Stand-up");
  });

  it("a briefing due at its time is given though a question stays unanswered (#1643)", async () => {
    const d = desk({ unanswered: true });
    // Something to tell beside what the questions would bring: a routine's run that failed.
    waitingFor(d.store).add({ id: "failed:r-1", kind: "failed", name: "Backup" });
    await new Promise((resolve) => setTimeout(resolve, 60));
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).not.toContain("Stand-up");
    expect(d.said[0]).toContain("Backup");
    expect(d.briefing.due()).toBe(false);
  });

  // ADR 0998: with only the open questions to wait on she says nothing yet, and gives the
  // briefing once they are answered, instead of "nothing ended" over an open question.
  it("with nothing to tell but a question still open she waits for its answer, then gives it", async () => {
    const d = desk({ unanswered: true });
    await new Promise((resolve) => setTimeout(resolve, 60));
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.card()?.hidden ?? true).toBe(true);
    expect(d.briefing.due()).toBe(true);
    expect(d.kept.get(GREETED_KEY)).not.toBe(dayOf(at(7, 5)));
    // The next look still waits, and asks the person nothing new.
    const asked = d.asked().length;
    d.tick();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(d.said).toEqual([]);
    expect(d.asked()).toHaveLength(asked);
    // Answered: the same day's briefing comes, once.
    d.answer();
    d.tick();
    await new Promise((resolve) => setTimeout(resolve, 60));
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).toContain("Stand-up");
    expect(d.briefing.due()).toBe(false);
    d.tick();
    await d.settle();
    expect(d.said).toHaveLength(1);
  });

  it("on speakers she gives the quiet speech, in full with headphones, and waits out a meeting (ADR 0629)", async () => {
    const d = desk();
    await d.settle();
    expect(d.said[0]).toContain("Stand-up");
    const spoken = String(d.aloud.mock.calls[0]?.[0]);
    expect(spoken).not.toContain("Stand-up");
    expect(spoken).toContain("10:00");

    const OPEN: AttentionState = {
      active: [],
      unknown: [],
      voice: true,
      hud: true,
      listen: true,
      since: "",
    };
    const ears = desk({ room: { ...OPEN, output: "headphones" } as AttentionState });
    await ears.settle();
    expect(ears.aloud).toHaveBeenCalledWith(ears.said[0], "en");

    const meeting = desk({ room: { ...OPEN, active: ["meeting"], voice: false } });
    await meeting.settle();
    expect(meeting.said).toEqual([]);
    meeting.attention.take(OPEN);
    await meeting.settle();
    expect(meeting.said).toHaveLength(1);
  });

  it("away holds the briefing until the person is back (#1350)", async () => {
    const OPEN: AttentionState = {
      active: [],
      unknown: [],
      voice: true,
      hud: true,
      listen: true,
      since: "",
    };
    const d = desk({ room: { ...OPEN, active: ["away"], voice: false, listen: false } });
    await d.settle();
    expect(d.said).toEqual([]);
    d.attention.take(OPEN);
    await d.settle();
    expect(d.said).toHaveLength(1);
  });

  it("the briefing's speech is noted as said first (#1312)", async () => {
    const d = desk();
    await d.settle();
    expect(d.said).toHaveLength(1);
    expect(d.attention.lastSpoken()?.line).toBe(d.said[0]);
  });

  it("a briefing due while away goes to an open phone page and is not said again (#1371)", async () => {
    const OPEN: AttentionState = {
      active: [],
      unknown: [],
      voice: true,
      hud: true,
      listen: true,
      since: "",
    };
    const d = desk({ room: { ...OPEN, active: ["away"], voice: false, listen: false } });
    const phone = { call: vi.fn(async () => ({ delivered: 1 })) };
    offs.push(mountPhoneTell(phone as never, d.attention));
    await d.settle();
    expect(phone.call).toHaveBeenCalledOnce();
    const [method, params] = phone.call.mock.calls[0] as unknown as [
      string,
      { text: string; kind: string },
    ];
    expect(method).toBe("phone.tell");
    expect(params.kind).toBe("briefing");
    expect(params.text).toContain("Stand-up");
    expect(d.said).toEqual([]);
    expect(d.card()?.hidden).toBe(false);
    d.attention.take(OPEN);
    await d.settle();
    expect(d.said).toEqual([]);
    expect(d.aloud).not.toHaveBeenCalled();
  });
});
