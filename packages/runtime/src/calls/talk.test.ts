import { describe, expect, it } from "vitest";
import { HOLD_MS, SILENT_MS } from "./talk";
import { Phone, SODAM } from "./talk-test";

const OFFER = {
  next: "ask",
  question: "7시 반 룸은 된대요. 어떻게 할까요?",
  choices: ["7시 반 룸", "7시 홀", "다른 날 묻기"],
};
const BOOKED = {
  next: "booked",
  booking: { date: "2026-12-26", time: "19:30", people: 4, name: "이하늘", note: "룸" },
};

/** Up to the first request: they answered the phone and she said what she calls for. */
async function begun(phone = new Phone()): Promise<Phone> {
  await phone.they("네, 소담입니다");
  return phone;
}

describe("a call for a table", () => {
  it("goes as in the design: an offer asked about, the answer taken, the booking read back", async () => {
    const phone = await begun();
    expect(phone.hers).toEqual([
      "안녕하세요, 대신 전화드린 AI 비서 에리스예요.",
      "토요일 저녁 7시, 네 명, 룸 있을까요?",
    ]);
    phone.moves.push(OFFER);
    await phone.they("7시는 룸이 다 찼어요. 7시 반은 돼요.");
    expect(phone.asked).toEqual([{ question: OFFER.question, choices: OFFER.choices }]);
    expect(phone.hers.at(-1)).toBe("잠시만요, 확인하고 말씀드릴게요.");
    phone.moves.push({ next: "say", say: "7시 반 룸으로 부탁드려요. 이름은 이하늘이에요." });
    await phone.answer("7시 반 룸");
    expect(phone.hers.at(-1)).toBe("7시 반 룸으로 부탁드려요. 이름은 이하늘이에요.");
    expect(phone.prompts.at(-1)).toContain("7시 반 룸은 된대요. 어떻게 할까요? -> 7시 반 룸");
    phone.moves.push(BOOKED);
    await phone.they("네, 토요일 7시 반 룸, 네 분 예약됐습니다.");
    expect(phone.end).toEqual({ kind: "booked", booking: BOOKED.booking });
    expect(phone.settled).toEqual([phone.end]);
    expect(phone.hers.at(-1)).toBe("감사합니다. 안녕히 계세요.");
  });

  it("says who she is first, though nobody says a word", async () => {
    const phone = new Phone();
    await phone.clock.pass(2000);
    expect(phone.lines).toEqual([]);
    await phone.clock.pass(600);
    expect(phone.hers[0]).toBe("안녕하세요, 대신 전화드린 AI 비서 에리스예요.");
  });

  it("reads the booking back herself where they only said yes", async () => {
    const phone = await begun();
    const booked = { next: "booked", booking: { date: "2026-12-26", time: "19:00", people: 4 } };
    phone.moves.push(booked);
    await phone.they("네, 됩니다.");
    expect(phone.end).toBeUndefined();
    expect(phone.hers.at(-1)).toBe(
      "토요일 저녁 7시, 4명, 이하늘 이름으로, 이렇게 예약되는 것 맞나요?",
    );
    phone.moves.push(booked);
    await phone.they("네, 맞아요.");
    expect(phone.end).toEqual({ kind: "booked", booking: booked.booking });
  });

  it("settles on no time the person did not decide on, whatever the brain gives", async () => {
    const phone = await begun();
    phone.moves.push({ next: "say", say: "그럼 7시 반으로 할게요." }, OFFER);
    await phone.they("7시 반만 돼요.");
    expect(phone.hers.join()).not.toContain("7시 반");
    expect(phone.prompts.at(-1)).toContain("Your last move was not taken");
    expect(phone.asked).toHaveLength(1);
  });

  it("asks the person about a booking that is not what they asked for", async () => {
    const phone = await begun();
    phone.moves.push(BOOKED);
    await phone.they("7시 반으로 잡아 드렸어요.");
    expect(phone.asked[0]?.question).toBe(
      "소담에서 토요일 저녁 7시 반, 4명, 이하늘 이름으로 된대요. 이대로 예약할까요?",
    );
    phone.moves.push(BOOKED);
    await phone.answer("응");
    // Theirs to confirm: she reads it back, since she never said the time before.
    expect(phone.hers.at(-1)).toContain("이렇게 예약되는 것 맞나요?");
    phone.moves.push(BOOKED);
    await phone.they("네네.");
    expect(phone.end).toEqual({ kind: "booked", booking: BOOKED.booking });
  });

  it("goes on when the person does not want it", async () => {
    const phone = await begun();
    phone.moves.push(BOOKED);
    await phone.they("7시 반으로 잡아 드렸어요.");
    phone.moves.push({ next: "no", summary: "7시 룸은 다 찼대요." });
    await phone.answer("예약하지 마");
    expect(phone.end).toEqual({ kind: "no", summary: "7시 룸은 다 찼대요." });
  });

  it("holds the line a minute, thanks them for waiting, then ends politely", async () => {
    const phone = await begun();
    phone.moves.push(OFFER);
    await phone.they("7시 반은 돼요.");
    await phone.clock.pass(HOLD_MS - 1000);
    expect(phone.end).toBeUndefined();
    expect(phone.hers.filter((l) => l.startsWith("조금만 더"))).toHaveLength(2);
    // What they say meanwhile is heard, and answered by nobody yet.
    await phone.they("여보세요?");
    expect(phone.prompts).toHaveLength(1);
    await phone.clock.pass(2000);
    expect(phone.end).toEqual({ kind: "not", why: "noWord" });
    expect(phone.dropped).toBe(1);
    expect(phone.hers.at(-1)).toContain("다시 전화드릴게요");
  });

  it("takes a late second thought of theirs into the same answer", async () => {
    const phone = await begun();
    phone.talk.heard(10, "7시는 안 되고", true);
    await phone.clock.pass(300);
    phone.talk.heard(11, "아 7시 반은", false);
    await phone.clock.pass(400);
    expect(phone.prompts).toHaveLength(0);
    phone.moves.push(OFFER);
    phone.talk.heard(11, "아 7시 반은 돼요", true);
    await phone.clock.pass(600);
    expect(phone.prompts).toHaveLength(1);
    expect(phone.prompts[0]).toContain("아 7시 반은 돼요");
  });

  it("thinks again when they went on while she thought", async () => {
    const phone = await begun();
    const first = phone.later();
    await phone.they("잠시만요.");
    phone.talk.heard(20, "네 됩니다, 성함이요?", true);
    phone.moves.push({ next: "say", say: "이하늘이에요." });
    first({ next: "say", say: "네, 기다릴게요." });
    await phone.clock.pass(600);
    expect(phone.hers.at(-1)).toBe("이하늘이에요.");
    expect(phone.hers).not.toContain("네, 기다릴게요.");
  });
});

describe("a call that does not go well", () => {
  it("says a word while the brain is slow, once", async () => {
    const phone = await begun();
    const move = phone.later();
    await phone.they("몇 분이세요?");
    await phone.clock.pass(10_000);
    expect(phone.hers.filter((l) => l === "네, 잠시만요.")).toHaveLength(1);
    move({ next: "say", say: "네 명이에요." });
    await phone.clock.pass(0);
    expect(phone.hers.at(-1)).toBe("네 명이에요.");
  });

  it("asks the person when the brain keeps failing, and gives up when it goes on", async () => {
    const phone = await begun();
    await phone.they("보증금이 있는데 괜찮으세요?");
    expect(phone.prompts).toHaveLength(3);
    expect(phone.asked[0]).toEqual({
      question: "소담에서 “보증금이 있는데 괜찮으세요?”라고 해요. 뭐라고 할까요?",
      choices: [],
    });
    await phone.answer("보증금은 안 낼래");
    expect(phone.end).toEqual({ kind: "not", why: "failed" });
  });

  it("asks whether they hear her, then hangs up without a word to nobody", async () => {
    const phone = new Phone();
    await phone.clock.pass(2600 + SILENT_MS);
    expect(phone.hers.at(-1)).toBe("여보세요, 들리세요?");
    await phone.clock.pass(SILENT_MS + 100);
    expect(phone.end).toEqual({ kind: "not", why: "silent" });
    expect(phone.hers).toHaveLength(3);
  });

  it("ends at once when they hang up, wherever she is", async () => {
    for (const step of ["first", "speaking", "thinking", "asking"] as const) {
      const phone = new Phone();
      if (step === "speaking") phone.saying = 5000;
      if (step !== "first") await phone.they("네, 소담입니다");
      if (step === "thinking") phone.moves.push(() => new Promise(() => {}));
      if (step === "asking") phone.moves.push(OFFER);
      if (step === "thinking" || step === "asking") await phone.they("7시 반은 돼요.");
      const said = phone.hers.length;
      phone.talk.over("cut");
      await phone.clock.pass(0);
      expect(phone.end, step).toEqual({ kind: "not", why: "cut" });
      expect(phone.hers, step).toHaveLength(said);
      expect(phone.dropped, step).toBe(step === "asking" ? 1 : 0);
    }
  });

  it("the person's stop is told as theirs, and a machine gets no goodbye", async () => {
    const stopped = await begun();
    stopped.talk.over("stopped");
    stopped.talk.over("cut");
    await stopped.clock.pass(0);
    expect(stopped.end).toEqual({ kind: "not", why: "stopped" });
    const machine = await begun();
    machine.moves.push({ next: "machine" });
    await machine.they("예약은 1번, 상담은 2번을 눌러 주세요.");
    expect(machine.end).toEqual({ kind: "not", why: "machine" });
    expect(machine.hers).toHaveLength(2);
  });

  it("her voice that fails ends it", async () => {
    const phone = await begun();
    phone.mute = true;
    phone.moves.push({ next: "say", say: "네 명이에요." });
    await phone.they("몇 분이세요?");
    expect(phone.end).toEqual({ kind: "not", why: "failed" });
  });

  it("finds something out without a booking", async () => {
    const { booking: _, ...errand } = SODAM;
    const phone = new Phone({
      ...errand,
      want: "토요일에 몇 시까지 여는지",
      first: "토요일에 몇 시까지 여세요?",
      tell: [],
    });
    await phone.they("네, 소담입니다");
    phone.moves.push({ next: "answered", summary: "토요일은 밤 10시까지 연대요." });
    await phone.they("10시까지 해요.");
    expect(phone.end).toEqual({ kind: "answered", summary: "토요일은 밤 10시까지 연대요." });
  });
});
