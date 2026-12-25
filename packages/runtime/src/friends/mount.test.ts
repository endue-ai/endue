/** @vitest-environment jsdom */
/** Two Erises make an appointment (ADR 0963), from the person's words to both calendars. */
import { afterEach, describe, expect, it } from "vitest";
import type { HudView } from "../eris/hud";
import { MEETS_KEY } from "./meets";
import { event, NOW, settle, type Town, town } from "./town-test";

const DINNER = { friend: "지민이", what: "dinner", from: "2026-12-28", to: "2027-01-01" };
const PLACE = { ...DINNER, friend: "지민", place: "성수" };

let all: Town | undefined;
afterEach(() => all?.dispose());
const start = (options?: Parameters<typeof town>[0]): Town => {
  all = town(options);
  return all;
};

const now = (desk: Town["sky"]) => desk.island.at(-1) as HudView;
const lines = (view: HudView | null | undefined) =>
  view?.subtitles?.lines.map((l) => `${l.who}: ${l.text}`);
const calendar = (desk: Town["sky"]) =>
  desk.ran.filter((r) => r.id === "desk.calendar.save").map((r) => r.args);

describe("an appointment between two Erises", () => {
  it("is asked about first, settled by the two, and made once both say yes", async () => {
    const { sky, jimin, pass } = start();
    const answer = sky.meet(PLACE);
    await settle();
    expect(now(sky)).toMatchObject({
      ring: "asking",
      state: "답을 기다려요",
      line: "지민 님의 Eris에게 물어볼까요? 비어 있는 저녁만 알려 줄게요.",
      answers: { yes: "허용", no: "허용 안 함" },
    });
    expect(sky.sent).toEqual([]);

    await sky.say("응");
    expect(now(sky)).toMatchObject({ ring: "working", state: "지민 님의 Eris와 맞추는 중" });
    expect(lines(now(sky))).toEqual(["내 Eris: 다음 주 저녁은 화 · 수 · 목이 비어요"]);
    // Only times went: no title, no place, nobody's name.
    const told = JSON.stringify(sky.sent[0]);
    expect(told).toContain("meet.free");
    expect(told).not.toMatch(/치과|디자인|가족|회의|성수|하늘/u);

    await pass(2600);
    expect(lines(now(sky))).toEqual([
      "내 Eris: 다음 주 저녁은 화 · 수 · 목이 비어요",
      "지민의 Eris: 화는 안 되고, 수 · 목 7시가 좋아요",
    ]);
    expect(now(jimin)).toMatchObject({ ring: "working", state: "하늘 님의 Eris가 물어요" });
    await pass(2500);
    expect(lines(now(sky))?.at(-1)).toBe("내 Eris: 그럼 수요일 7시, 성수로 할게요");

    await pass(3000);
    const mine = "**12월 30일 (수) 저녁 7시, 성수.** 이렇게 잡을까요?";
    const theirs = "하늘 님과 저녁, **12월 30일 (수) 7시, 성수.** 괜찮아요?";
    expect(now(sky)).toMatchObject({ ring: "asking", line: mine });
    expect(now(jimin)).toMatchObject({ ring: "asking", line: theirs });
    expect(jimin.aloud.at(-1)).toBe("하늘 님과 저녁, 12월 30일 (수) 7시, 성수. 괜찮아요?");
    expect(calendar(sky)).toEqual([]);

    await sky.say("좋아");
    await pass(500);
    expect(calendar(sky)).toEqual([]);
    expect(now(sky)).toMatchObject({ ring: "working", state: "지민 님의 Eris와 맞추는 중" });
    await jimin.press(true);
    await pass(700);
    const time = {
      start: new Date(2026, 11, 30, 19).toISOString(),
      end: new Date(2026, 11, 30, 21).toISOString(),
    };
    expect(calendar(sky)).toEqual([
      {
        calendar: "home",
        changes: [{ do: "add", title: "지민과 저녁", ...time, location: "성수" }],
      },
    ]);
    expect(calendar(jimin)).toEqual([
      {
        calendar: "home",
        changes: [{ do: "add", title: "하늘과 저녁", ...time, location: "성수" }],
      },
    ]);
    const done = "지민 님과 약속을 잡았어요. 수요일 저녁 7시, 성수예요.";
    expect(await answer).toEqual({ made: true, say: done });
    expect(now(sky)).toMatchObject({ ring: "done", line: done });
    expect(now(jimin).line).toBe("하늘 님과 약속을 잡았어요. 수요일 저녁 7시, 성수예요.");
    // Her turn says it; the desk does not say it a second time.
    expect(sky.aloud).not.toContain(done);
    expect(sky.kept.get(MEETS_KEY)).toEqual([]);
    expect(jimin.kept.get(MEETS_KEY)).toEqual([]);
  });

  it("shows the free evenings in the Calendar, then the chosen one, then none", async () => {
    const { sky, jimin, pass } = start();
    void sky.meet(PLACE);
    await settle();
    const free = () => sky.ran.filter((r) => r.id === "endue.calendar.free").map((r) => r.args);
    expect(free()).toEqual([]);
    await sky.say("응");
    expect(sky.ran.find((r) => r.id === "endue.calendar.show")?.args).toEqual({
      date: "2026-12-29",
      view: "week",
    });
    expect(free()[0]?.times).toHaveLength(3);
    await pass(8100);
    const chosen = free().find((args) => args.chosen);
    expect(chosen).toMatchObject({
      chosen: { start: new Date(2026, 11, 30, 19).toISOString().replace(".000", "") },
    });
    // Both are asked: the marks go, and the Calendar stays.
    expect(free().at(-1)).toEqual({ times: [] });
    await sky.say("응");
    await jimin.say("좋아요");
    await pass(700);
    // Nobody opened a window on the friend's desk.
    expect(jimin.ran.some((r) => r.id === "desk.apps.open")).toBe(false);
  });

  it("keeps the whole exchange with her task, on both sides", async () => {
    const { sky, jimin, pass } = start();
    void sky.meet(PLACE);
    await settle();
    await sky.say("응");
    await pass(8100);
    const passed = (desk: Town["sky"]) => desk.store.get().erisTasks.at(-1)?.passed;
    expect(passed(sky)).toEqual({
      name: "지민",
      what: "dinner",
      lines: [
        { text: "다음 주 저녁은 화 · 수 · 목이 비어요", mine: true },
        { text: "화는 안 되고, 수 · 목 7시가 좋아요" },
        { text: "그럼 수요일 7시, 성수로 할게요", mine: true },
      ],
    });
    expect(passed(jimin)?.lines).toEqual([
      { text: "다음 주 저녁은 화 · 수 · 목이 비어요" },
      { text: "화는 안 되고, 수 · 목 7시가 좋아요", mine: true },
    ]);
  });
});

describe("a no", () => {
  it("to asking sends nothing", async () => {
    const { sky, jimin, pass } = start();
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("아니");
    expect(await answer).toEqual({ made: false, say: "알겠어요. 잡지 않을게요." });
    await pass(3000);
    expect(sky.sent).toEqual([]);
    expect(jimin.island.every((view) => view?.state === undefined)).toBe(true);
  });

  it("of the person's own is told to the friend, with the other time that suits", async () => {
    const { sky, jimin, pass } = start();
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    await jimin.say("응");
    await sky.say("아니");
    expect(await answer).toEqual({
      made: false,
      say: "알겠어요. 잡지 않을게요.",
      others: ["2026-12-31T19:00"],
    });
    await pass(1000);
    expect(now(jimin).line).toBe("하늘 님과의 약속은 잡지 않기로 했어요. 12월 30일 (수) 저녁 7시.");
    expect(calendar(sky)).toEqual([]);
    expect(calendar(jimin)).toEqual([]);
    // Then that one: she may still ask, so nobody is asked about asking again.
    void sky.meet({
      ...DINNER,
      from: "2026-12-31",
      to: "2026-12-31",
      hours: { from: "19:00" },
    });
    await settle();
    expect(lines(now(sky))).toEqual(["내 Eris: 12월 31일 (목) 저녁은 비어 있어요"]);
  });

  it("of the friend's takes the question away here", async () => {
    const { sky, jimin, pass } = start();
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    expect(await jimin.say("아니")).toBe("알겠어요. 하늘 님의 Eris에게 어렵다고 전할게요.");
    await pass(500);
    expect(await answer).toMatchObject({ made: false, say: "지민 님이 그때는 어렵대요." });
    expect(now(sky).answers).toBeUndefined();
    expect(await sky.say("응")).toBeUndefined();
    await pass(1000);
    expect(calendar(jimin)).toEqual([]);
  });
});

describe("a friend who takes their time", () => {
  it("does not hold her turn: the desk tells it once they answer", async () => {
    const { sky, jimin, pass } = start();
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    await sky.say("응");
    await pass(45_100);
    expect(await answer).toEqual({
      made: false,
      state: "waiting",
      say: "지민 님에게 물어봤어요. 답이 오면 바로 알려 줄게요.",
    });
    await pass(120_000);
    await jimin.say("응");
    await pass(700);
    const done = "지민 님과 약속을 잡았어요. 수요일 저녁 7시예요.";
    expect(sky.aloud.at(-1)).toBe(done);
    expect(calendar(sky)).toHaveLength(1);
  });

  it("is still asked, and heard, after either desk started again", async () => {
    const { sky, jimin, pass } = start();
    void sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    sky.restart();
    jimin.restart();
    await pass(500);
    expect(now(sky)).toMatchObject({ ring: "asking" });
    await sky.say("응");
    await jimin.say("응");
    await pass(1500);
    expect(calendar(sky)).toHaveLength(1);
    expect(calendar(jimin)).toHaveLength(1);
    expect(sky.aloud.at(-1)).toContain("지민 님과 약속을 잡았어요.");
  });

  it("whose computer sleeps hears that it is made once it wakes", async () => {
    const { sky, jimin, pass } = start();
    void sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    await jimin.say("응");
    await pass(400);
    jimin.asleep = true;
    await sky.say("응");
    await pass(60_000);
    expect(calendar(jimin)).toEqual([]);
    jimin.asleep = false;
    await pass(700);
    expect(calendar(jimin)).toHaveLength(1);
  });
});

describe("what cannot be", () => {
  it("is said: their Eris is off, turned it away, or none of the times suits", async () => {
    for (const [lose, say] of [
      ["offline", "지민 님의 Eris가 지금 답하지 않아요. 컴퓨터가 꺼져 있을 수 있어요."],
      ["refused", "지민 님의 Eris가 받지 않았어요."],
      ["limit", "이번 주에 보낼 수 있는 메시지를 다 썼어요."],
    ] as const) {
      const place = start();
      place.lose = lose;
      const answer = place.sky.meet(DINNER);
      await settle();
      await place.sky.say("응");
      await place.pass(3000);
      expect(await answer).toEqual({ made: false, say });
      place.dispose();
    }
    const { sky, jimin, pass } = start();
    jimin.events.push(event(30, 9, 23, "출장"), event(31, 9, 23, "출장"));
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    expect(await answer).toEqual({ made: false, say: "지민 님은 그때 다 어렵대요." });
    expect(lines(sky.island.findLast((view) => view?.subtitles))?.at(-1)).toBe(
      "지민의 Eris: 그때는 다 안 돼요",
    );
  });

  it("is told to her turn without asking anybody: no such friend, no free time, no calendar", async () => {
    const { sky } = start();
    expect(await sky.meet({ ...DINNER, friend: "서윤" })).toMatchObject({
      noFriend: true,
      friends: ["지민"],
    });
    for (const day of [29, 30, 31]) sky.events.push(event(day, 18, 22, "야근"));
    expect(await sky.meet(DINNER)).toMatchObject({ made: false, why: /not free/u });
    sky.status = { ...sky.status, state: "off" };
    expect(await sky.meet(DINNER)).toMatchObject({ noFriend: true, why: /turned off/u });
    expect(sky.island.filter((view) => view?.answers)).toEqual([]);
  });

  it("a calendar that takes no event is said, and the appointment stands", async () => {
    const { sky, jimin, pass } = start();
    sky.fails.add("desk.calendar.save");
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(8100);
    await jimin.say("응");
    await sky.say("응");
    await pass(700);
    expect(await answer).toEqual({
      made: true,
      say: "지민 님과 약속을 잡았어요. 수요일 저녁 7시예요. 캘린더에는 넣지 못했어요.",
    });
    expect(calendar(jimin)).toHaveLength(1);
  });
});

describe("what a friend's Eris may do", () => {
  const meets = { kind: "meet.kept", meet: "m-9", kept: true } as const;
  const from = (desk: Town["sky"]) => desk.status.friends[0] as never;

  it("is not to write in the calendar without the person's own yes", async () => {
    const { jimin, pass } = start();
    await jimin.tell({
      event: "friends.message",
      data: { task: "x", from: from(jimin), message: meets },
    });
    const time = {
      start: new Date(NOW + 86_400_000).toISOString(),
      end: new Date(NOW + 90_000_000).toISOString(),
    };
    const settles = { kind: "meet.settle", meet: "m-9", what: "coffee", time } as const;
    await jimin.tell({
      event: "friends.message",
      data: { task: "y", from: from(jimin), message: settles },
    });
    await jimin.tell({
      event: "friends.message",
      data: { task: "z", from: from(jimin), message: meets },
    });
    await pass(1000);
    expect(calendar(jimin)).toEqual([]);
    // The question still waits for the person.
    expect(now(jimin).answers).toBeDefined();
  });

  it("is told no times where the person said so, before they say yes", async () => {
    const { sky, jimin, pass } = start();
    const [one] = jimin.status.friends;
    if (one) one.freeTimes = false;
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    await pass(2000);
    expect(now(jimin)).toMatchObject({
      ring: "asking",
      line: "하늘 님의 Eris가 저녁 약속을 잡으려고 비어 있는 시간을 물어요. 알려 줄까요?",
    });
    expect(JSON.stringify(jimin.sent)).not.toContain("meet.times");
    await jimin.say("아니");
    await pass(1000);
    expect(await answer).toEqual({ made: false, say: "지민 님의 Eris가 받지 않았어요." });
  });

  it("asks once more after ten answers in a day", async () => {
    const { jimin, pass } = start();
    const span = {
      start: new Date(2026, 11, 30, 18, 30).toISOString(),
      end: new Date(2026, 11, 30, 21).toISOString(),
    };
    for (let i = 0; i < 11; i++) {
      const message = { kind: "meet.free", meet: `m-${i}`, what: "dinner", minutes: 60 } as const;
      await jimin.tell({
        event: "friends.message",
        data: { task: `r-${i}`, from: from(jimin), message: { ...message, free: [span] } },
      });
    }
    await pass(100);
    const times = jimin.sent.filter((s) => JSON.stringify(s).includes("meet.times"));
    expect(times).toHaveLength(10);
    expect(now(jimin).answers).toBeDefined();
  });

  it("offers only what was asked for: a time of its own making is no answer", async () => {
    const { sky, jimin, pass } = start();
    // It answers with a time outside the evenings told.
    jimin.asleep = true;
    const answer = sky.meet(DINNER);
    await settle();
    await sky.say("응");
    const task = "t-1";
    const time = { start: "2026-12-30T01:00:00Z", end: "2026-12-30T03:00:00Z" };
    await sky.tell({
      event: "friends.answered",
      data: { task, message: { kind: "meet.times", meet: "any", times: [time] } },
    });
    await pass(8100);
    expect(await answer).toEqual({ made: false, say: "지민 님은 그때 다 어렵대요." });
  });
});
