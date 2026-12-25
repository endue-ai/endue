/** @vitest-environment jsdom */
/** Eris calls a restaurant for the person (ADR 0966), from their words to the calendar. */
import { afterEach, describe, expect, it } from "vitest";
import { Desk } from "./phone-test";
import { HANG_UP } from "./tool";

const SODAM = {
  who: "소담",
  where: "을지로",
  lang: "ko",
  want: "토요일 저녁 7시에 네 명 예약. 룸이면 좋다.",
  first: "토요일 저녁 7시, 네 명, 룸 있을까요?",
  booking: { date: "2026-12-26", time: "19:00", people: 4, name: "이하늘" },
  title: "연말 모임",
  tell: ["예약자 이름: 이하늘"],
};
const FOUND = { ...SODAM, number: "02-1234-5678", from: "소담 홈페이지" };
const OFFER = {
  next: "ask",
  question: "7시 반 룸은 된대요. 어떻게 할까요?",
  choices: ["7시 반 룸", "7시 홀", "다른 날 묻기"],
};
const BOOKED = { next: "booked", booking: { date: "2026-12-26", time: "19:30", note: "룸" } };

let desk: Desk;
afterEach(() => desk.dispose());
const start = (): Desk => {
  desk = new Desk();
  return desk;
};
/** Up to the first request said: allowed, answered, greeted. */
async function talking(): Promise<Promise<Record<string, unknown>>[]> {
  const answer = desk.ask(FOUND);
  await desk.pass(100);
  await desk.say("응");
  await desk.changes("calling");
  await desk.changes("talking", { pid: 77 });
  await desk.they("네, 소담입니다");
  await desk.pass(3200);
  return [answer];
}

describe("a call for the person", () => {
  it("goes as in the design, from the number to the calendar", async () => {
    const d = start();
    const found = await d.ask(SODAM);
    expect(found).toMatchObject({ called: false, needsNumber: true });
    expect(d.now).toMatchObject({ ring: "working", state: "전화번호 찾는 중" });

    const answer = d.ask(FOUND);
    await d.pass(100);
    expect(d.now).toMatchObject({
      state: "답을 기다려요",
      line: "소담(을지로)에 전화할까요? AI 비서라고 먼저 밝힐게요.",
      answers: { yes: "허용", no: "허용 안 함" },
      facts: [{ label: "02-1234-5678", value: "소담 홈페이지" }],
    });
    expect(d.of("call.start")).toEqual([]);

    await d.say("응");
    expect(d.now).toMatchObject({ ring: "working", state: "소담에 거는 중" });
    expect(d.of("call.start")).toEqual([{ number: "02-1234-5678", region: "US" }]);
    await d.changes("calling");
    await d.changes("talking", { pid: 77 });
    expect(d.now).toMatchObject({ ring: "speaking", state: "소담과 통화 중 · 0:00" });
    expect(d.of("audio.capture.start")).toEqual([
      {
        scope: { permission: "audio:capture" },
        app: { pid: 77, quiet: true },
        transcribe: { lang: "ko", lines: true },
      },
    ]);
    await d.they("네, 소담입니다");
    expect(d.lines).toEqual([
      "소담: 네, 소담입니다",
      "Eris: 안녕하세요, 대신 전화드린 AI 비서 에리스예요.",
    ]);
    await d.pass(3200);
    expect(d.lines.at(-1)).toBe("Eris: 토요일 저녁 7시, 네 명, 룸 있을까요?");

    d.moves.push(OFFER);
    await d.they("7시는 룸이 다 찼어요. 7시 반은 돼요.");
    await d.pass(400);
    expect(d.now).toMatchObject({
      state: "소담과 통화 중 · 0:04",
      line: "7시 반 룸은 된대요. 어떻게 할까요?",
      choices: ["7시 반 룸", "7시 홀", "다른 날 묻기"],
    });
    await d.pass(2000);
    // The clock goes on under the question.
    expect(d.now.state).toBe("소담과 통화 중 · 0:06");

    d.moves.push({ next: "say", say: "7시 반 룸으로 부탁드려요. 이름은 이하늘이에요." });
    await d.press({ act: "pick", n: 1 });
    await d.pass(3500);
    expect(d.lines.at(-1)).toBe("Eris: 7시 반 룸으로 부탁드려요. 이름은 이하늘이에요.");
    d.moves.push(BOOKED);
    await d.they("네, 토요일 7시 반 룸, 네 분 예약됐습니다.");
    await d.pass(400);
    expect(d.now).toMatchObject({
      ring: "done",
      line: "**토요일 저녁 7시 반, 룸으로 예약했어요.**",
      facts: [
        { label: "소담 · 을지로", value: "4명 · 이하늘" },
        { label: "통화 11초", value: "글로 남긴 통화 보기", open: true },
      ],
    });
    expect(await answer).toEqual({
      called: true,
      booked: { ...BOOKED.booking, people: 4, name: "이하늘" },
      say: "토요일 저녁 7시 반, 룸으로 예약했어요.",
    });
    expect(d.ran.filter((r) => r.id === "desk.calendar.save")).toEqual([
      {
        id: "desk.calendar.save",
        args: {
          calendar: "home",
          changes: [
            {
              do: "add",
              title: "소담 · 연말 모임",
              start: new Date(2026, 11, 26, 19, 30).toISOString(),
              end: new Date(2026, 11, 26, 21, 30).toISOString(),
              location: "소담, 을지로",
              notes: "룸 · 4명 · 이하늘\n02-1234-5678",
            },
          ],
        },
      },
    ]);
    // She says goodbye and hangs up; the island keeps what came of it.
    await d.pass(3500);
    expect(d.spoken.at(-1)).toBe("안녕히 계세요.");
    expect(d.of("call.end")).toHaveLength(1);
    expect(d.of("audio.capture.stop")).toHaveLength(1);
    expect(d.now.ring).toBe("done");
    await d.press({ act: "pick", n: 2 });
    expect(d.store.get().taskPanel).toBe(true);
    expect(d.store.get().erisTasks[0]?.called?.lines).toHaveLength(8);
    await d.pass(8000);
    expect(d.now?.facts).toBeUndefined();
  });

  it("dials nothing when the person says no, says nothing or closes with a stop", async () => {
    const d = start();
    const no = d.ask(FOUND);
    await d.pass(100);
    await d.say("아니");
    expect(await no).toEqual({ called: false, say: "알겠어요. 전화하지 않을게요." });

    const stopped = d.ask(FOUND);
    await d.pass(100);
    expect(await d.run(HANG_UP)).toEqual({ ended: true });
    expect((await stopped).called).toBe(false);

    const silent = d.ask(FOUND);
    await d.pass(150_100);
    expect(await silent).toMatchObject({ called: false, state: "unanswered" });
    expect(d.of("call.start")).toEqual([]);
    expect(await d.run(HANG_UP)).toEqual({ ended: false });
  });
});

describe("a call that cannot be made", () => {
  it("says what is missing, before the person is asked anything", async () => {
    const d = start();
    for (const [check, say] of [
      [{ needs: ["phone", "voice"] }, /iPhone/u],
      [{ needs: ["voice"] }, /가상 마이크/u],
      [{ needs: ["screen", "voice"] }, /화면 기록/u],
      [{ needs: ["unsupported"] }, /14\.2/u],
      // Never a word about what to install for an emergency.
      [{ needs: ["voice"], refused: "emergency" }, /직접 걸어/u],
      [{ needs: [], refused: "premium" }, /유료/u],
    ] as const) {
      d.check = check as never;
      expect(await d.ask(FOUND)).toMatchObject({ called: false, say: expect.stringMatching(say) });
    }
    d.check = { needs: [] };
    d.signedIn = false;
    expect(await d.ask(FOUND)).toMatchObject({ say: expect.stringMatching(/endue ID/u) });
    d.fails.add("call.check");
    expect(await d.ask(FOUND)).toMatchObject({ say: expect.stringMatching(/macOS/u) });
    expect(d.now?.answers).toBeUndefined();
  });

  it("is not placed when her voice does not come, or when the Mac refuses", async () => {
    const d = start();
    d.mute = "closed";
    const mute = d.ask(FOUND);
    await d.pass(100);
    await d.say("응");
    expect(await mute).toEqual({ called: false, say: "소담에 전화를 걸지 못했어요." });
    expect(d.of("call.start")).toEqual([]);
    d.mute = undefined;
    d.fails.add("call.start");
    const refused = d.ask(FOUND);
    await d.pass(100);
    await d.say("응");
    expect(await refused).toEqual({ called: false, say: "소담에 전화를 걸지 못했어요." });
    expect(d.now).toMatchObject({ ring: "problem", line: "소담에 전화를 걸지 못했어요." });
  });

  it("tells how it ended when nobody answered, and which numbers the contacts have", async () => {
    const d = start();
    d.contacts = [{ name: "소담", phones: [{ value: "02-9999-0000", label: "work" }, "x"] }, null];
    expect(await d.ask(SODAM)).toMatchObject({
      contacts: [
        { name: "소담", phone: "02-9999-0000" },
        { name: "소담", phone: "x" },
      ],
    });
    for (const [reason, say] of [
      ["unanswered", "소담에서 전화를 받지 않아요."],
      ["hung_up", "소담에서 전화를 받지 않아요."],
      ["unpressed", "Mac에서 통화를 누르지 않아 전화하지 않았어요."],
      ["failed", expect.stringMatching(/전화가 걸리지 않았어요.*iPhone/u)],
      ["voice", expect.stringMatching(/바로 끊었어요.*가상 마이크/u)],
    ] as const) {
      const answer = d.ask(FOUND);
      await d.pass(100);
      await d.say("응");
      await d.changes("press");
      expect(d.now.state).toBe("Mac에 뜬 창에서 통화를 눌러 주세요");
      await d.changes("ended", { reason });
      expect(await answer).toEqual({ called: false, say });
      expect(d.now.facts).toBeUndefined();
    }
  });
});

describe("a call that is cut short", () => {
  it("ends with the person's stop, wherever they stop it", async () => {
    const d = start();
    for (const stop of [
      () => d.run(HANG_UP),
      () => d.tell({ event: "brain.halted", data: { halted: true } }),
      () =>
        d.store.set((s) => ({
          erisTasks: s.erisTasks.map((t) => ({ ...t, state: "stopped" as const })),
        })),
    ]) {
      const [answer] = await talking();
      const before = d.of("call.end").length;
      await stop();
      await d.pass(100);
      expect(d.of("call.end")).toHaveLength(before + 1);
      expect(await answer).toEqual({ called: true, say: "전화를 끊었어요. 정한 것은 없어요." });
      d.store.set((s) => ({
        erisTasks: s.erisTasks.map((t) => ({ ...t, state: "running" as const })),
      }));
    }
  });

  it("their hanging up while the person decides takes the question away", async () => {
    const d = start();
    const [answer] = await talking();
    d.moves.push(OFFER);
    await d.they("7시 반은 돼요.");
    await d.pass(400);
    expect(d.now.choices).toHaveLength(3);
    await d.changes("ended", { reason: "hung_up" });
    expect(await answer).toEqual({
      called: true,
      say: "소담과 통화가 중간에 끊겨서 정하지 못했어요.",
    });
    expect(d.now).toMatchObject({ ring: "problem", choices: [] });
    expect(d.ran.some((r) => r.id === "desk.calendar.save")).toBe(false);
  });

  it("is hung up when she cannot hear them", async () => {
    const d = start();
    d.fails.add("audio.capture.start");
    const answer = d.ask(FOUND);
    await d.pass(100);
    await d.say("응");
    await d.changes("talking", { pid: 77 });
    expect(await answer).toMatchObject({ say: expect.stringMatching(/끝까지 하지 못했어요/u) });
    expect(d.of("call.end")).toHaveLength(1);
  });

  it("stays away once the person closed it, and still says what came of it", async () => {
    const d = start();
    const [answer] = await talking();
    await d.press({ act: "close" });
    await d.pass(3000);
    expect(d.now?.subtitles).toBeUndefined();
    d.moves.push({ next: "no", summary: "토요일은 자리가 없대요." });
    await d.they("토요일은 다 찼어요.");
    await d.pass(400);
    expect(await answer).toEqual({ called: true, say: "토요일은 자리가 없대요." });
    expect(d.now).toMatchObject({ ring: "done", line: "토요일은 자리가 없대요." });
  });

  it("one call at a time, and a long one ends by itself after her turn", async () => {
    const d = start();
    const [answer] = await talking();
    expect(await d.ask(FOUND)).toEqual({
      called: false,
      say: "지금 다른 통화를 하고 있어요.",
    });
    for (let i = 0; i < 16; i++) {
      d.moves.push({ next: "say", say: "네, 기다릴게요." });
      await d.they("잠시만요.");
      await d.pass(9400);
    }
    expect(await answer).toEqual({ called: true, state: "calling", say: "" });
    const before = d.told.length;
    d.moves.push({ next: "no", summary: "토요일은 자리가 없대요." });
    await d.they("다 찼어요.");
    await d.pass(400);
    expect(d.told.slice(before)).toEqual(["토요일은 자리가 없대요."]);
  });
});
