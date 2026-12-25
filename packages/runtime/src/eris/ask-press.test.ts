// Her question answered by a press on her island (ADR 0920): the buttons it shows, and the words a
// press types for the person, which her queue reads as a typed answer.
import { describe, expect, it, vi } from "vitest";
import { answerLine, askButtons, choiceLine, pressAnswers, pressedLine } from "./ask-press";
import { type Ask, Asks } from "./asks";

const ask = (over: Partial<Ask> = {}): Ask => ({
  id: "approval:c1",
  kind: "approval",
  line: "컴퓨터 조작: 브라우저 앞으로 가져오기. 진행할까요?",
  tier: 2,
  yes: () => {},
  no: () => {},
  ...over,
});

const front = (one: Ask, random = () => 0.5) => {
  const asks = new Asks();
  asks.add(one);
  asks.put(one, random);
  return asks;
};

describe("her question's buttons on the island", () => {
  it("shows Allow and Don't allow for the question in front, in the desk's language", () => {
    const asks = front(ask());
    expect(askButtons(asks, "ko")).toEqual({
      answers: { id: "approval:c1", yes: "허용", no: "허용 안 함" },
      line: "컴퓨터 조작: 브라우저 앞으로 가져오기. 진행할까요?",
    });
    expect(askButtons(asks, "en")?.answers).toEqual({
      id: "approval:c1",
      yes: "Allow",
      no: "Don't allow",
    });
    for (const lang of ["ja", "zh", "fr", "de"] as const) {
      const shown = askButtons(asks, lang)?.answers;
      expect(shown?.yes, lang).toBeTruthy();
      expect(shown?.no, lang).not.toBe(shown?.yes);
    }
  });

  it("shows none while nothing is in front, or for a task's input that takes words", () => {
    const asks = new Asks();
    asks.add(ask());
    expect(askButtons(asks, "ko")).toBeUndefined();
    const input = front(ask({ id: "input:t1", kind: "input", reply: () => {} }));
    expect(askButtons(input, "ko")).toBeUndefined();
  });

  it("says a tier 3 question's number with it, and a long command's short line", () => {
    const asks = front(ask({ tier: 3 }), () => 0.3);
    expect(asks.asked()?.code).toBe(37);
    expect(askButtons(asks, "ko")?.line).toBe(
      "컴퓨터 조작: 브라우저 앞으로 가져오기. 진행할까요? 확인 숫자: 37",
    );
    // The island sets that number apart and no other one; a question a yes answers has none.
    expect(askButtons(asks, "ko")?.answers?.code).toBe(37);
    expect(askButtons(front(ask()), "ko")?.answers).not.toHaveProperty("code");
    const long = front(ask({ whole: { line: "rm -rf build…", text: "rm -rf build dist" } }));
    expect(askButtons(long, "ko")?.line).toBe("rm -rf build…");
  });
});

describe("what a press types for the person", () => {
  it("types her yes word, a tier 3 question's number, or her no word", () => {
    const asks = front(ask());
    expect(pressedLine(asks, "approval:c1", true, "ko")).toBe("응");
    expect(pressedLine(asks, "approval:c1", false, "ko")).toBe("아니");
    expect(pressedLine(asks, "approval:c1", true, "en")).toBe("Yes");
    const tier3 = front(ask({ tier: 3 }), () => 0.3);
    expect(pressedLine(tier3, "approval:c1", true, "ko")).toBe("37");
    expect(pressedLine(tier3, "approval:c1", false, "ko")).toBe("아니");
  });

  it("types nothing for a question that left the front, or one never asked", () => {
    const asks = front(ask());
    expect(pressedLine(asks, "approval:other", true, "ko")).toBeUndefined();
    asks.clear();
    expect(pressedLine(asks, "approval:c1", true, "ko")).toBeUndefined();
    expect(pressedLine(new Asks(), "approval:c1", false, "ko")).toBeUndefined();
  });

  it("what it types is read by her queue as that answer, in every language", () => {
    for (const lang of ["ko", "en", "ja", "zh", "fr", "de"] as const) {
      for (const yes of [true, false]) {
        const asks = front(ask());
        const line = pressedLine(asks, "approval:c1", yes, lang) ?? "";
        expect(asks.take(line, lang, 0)?.kind, `${lang} ${yes}`).toBe(yes ? "yes" : "no");
      }
    }
    const tier3 = front(ask({ tier: 3 }), () => 0.3);
    expect(tier3.take(pressedLine(tier3, "approval:c1", true, "ko") ?? "", "ko", 0)?.kind).toBe(
      "yes",
    );
  });
});

describe("the talk line's buttons (ADR 0921)", () => {
  it("offer Allow, Don't allow and later; a yes covers the conversation, so no button says it (ADR 0941)", () => {
    expect(pressAnswers(front(ask()), "en")?.answers.map((a) => a.answer)).toEqual([
      "yes",
      "no",
      "later",
    ]);
    const offered = front(ask({ conversation: () => {} }));
    expect(pressAnswers(offered, "ko")?.answers).toEqual([
      { answer: "yes", label: "허용" },
      { answer: "no", label: "허용 안 함" },
      { answer: "later", label: "나중에" },
    ]);
    expect(pressAnswers(front(ask({ reply: () => {} })), "en")).toBeUndefined();
    expect(pressAnswers(new Asks(), "en")).toBeUndefined();
  });

  it("type what her queue reads as that answer, in every language", () => {
    for (const lang of ["ko", "en", "ja", "zh", "fr", "de"] as const) {
      for (const answer of ["yes", "no", "later"] as const) {
        const asks = front(ask({ conversation: () => {} }));
        const line = answerLine(asks, "approval:c1", answer, lang) ?? "";
        expect(asks.take(line, lang, 0)?.kind, `${lang} ${answer} “${line}”`).toBe(answer);
      }
    }
  });
});

describe("a question with an island of its own (ADR 0951)", () => {
  const island = {
    state: "회의가 끝났어요",
    line: "**약속 2개를 미리 해 뒀어요.** 보낼까요?",
    facts: [{ label: "견적서", value: "15,120,000원" }],
    yes: "둘 다 보내기",
    no: "먼저 볼게요",
    counting: { state: "보내는 중", stop: "멈추기" },
  };

  it("shows its own words, the things it is about and its own buttons", () => {
    expect(askButtons(front(ask({ island })), "ko")).toEqual({
      answers: { id: "approval:c1", yes: "둘 다 보내기", no: "먼저 볼게요" },
      line: "**약속 2개를 미리 해 뒀어요.** 보낼까요?",
      state: "회의가 끝났어요",
      facts: [{ label: "견적서", value: "15,120,000원" }],
    });
    // Without facts or a line of its own it shows none, and the question as she says it.
    const { facts: _, line: __, ...bare } = island;
    const shown = askButtons(front(ask({ island: bare })), "ko");
    expect(shown?.line).toBe("컴퓨터 조작: 브라우저 앞으로 가져오기. 진행할까요?");
    expect(shown).not.toHaveProperty("facts");
  });

  it("while it counts down shows only what stops it, and when it goes", () => {
    const one = ask({ island, pause: { seconds: 3, line: "보내요" } });
    const asks = new Asks();
    asks.add(one);
    asks.put(one, undefined, true);
    expect(askButtons(asks, "ko")).toEqual({
      answers: { id: "approval:c1", no: "멈추기" },
      line: "",
      state: "보내는 중",
    });
    asks.counts("other", { at: 1, length: 1 });
    expect(asks.asked()?.countdown).toBeUndefined();
    asks.counts(one.id, { at: 4000, length: 3000 });
    expect(askButtons(asks, "ko")?.countdown).toEqual({ at: 4000, length: 3000 });
    // Held, it is a question again, with both its buttons and no countdown.
    asks.put(one);
    expect(askButtons(asks, "ko")).toMatchObject({ answers: { yes: "둘 다 보내기" } });
    expect(askButtons(asks, "ko")?.countdown).toBeUndefined();
  });

  it("is answered in its own words first, and as any question is", () => {
    const reads = (line: string) => (line === "둘 다 보내" ? "yes" : undefined);
    const asks = front(ask({ island, reads }));
    expect(asks.take("내일 날씨 어때", "ko", 0)).toBeUndefined();
    expect(asks.take("둘 다 보내", "ko", 0)?.kind).toBe("yes");
    expect(front(ask({ island, reads })).take("응", "ko", 0)?.kind).toBe("yes");
  });
});

describe("a question that offers answers to choose from", () => {
  const choices = ["7시 반으로 해줘", "다른 곳 찾아줘"];
  const asks = (reply = vi.fn()) => ({
    reply,
    asks: front(
      ask({
        id: "held:call",
        reply,
        replies: { yes: "" },
        island: { state: () => "통화 중 · 0:42", choices },
      }),
    ),
  });

  it("shows them in place of allow or not, with what goes on meanwhile", () => {
    const d = asks();
    expect(askButtons(d.asks, "ko")).toMatchObject({ choices, state: "통화 중 · 0:42" });
    expect(askButtons(d.asks, "ko")).not.toHaveProperty("answers");
    expect(pressAnswers(d.asks, "ko")?.answers).toEqual([
      { answer: 1, label: choices[0] },
      { answer: 2, label: choices[1] },
    ]);
  });

  it.each([
    ["a press on the second", "", choices[1]],
    ["its number", "2번", choices[1]],
    ["a number there is none of", "3", "3"],
    ["words of their own", "그럼 내일로 물어봐", "그럼 내일로 물어봐"],
    ["a word that puts other questions off", "나중에", "나중에"],
  ])("takes %s", (_, line, given) => {
    const d = asks();
    const said = line || answerLine(d.asks, "held:call", 2, "ko");
    expect(d.asks.take(said ?? "", "ko", 0)).toMatchObject({ kind: "reply", line: given });
  });

  it("gives nothing for a choice that is not there, or once another question is in front", () => {
    const d = asks();
    expect(answerLine(d.asks, "held:call", 3, "ko")).toBeUndefined();
    expect(answerLine(d.asks, "held:other", 1, "ko")).toBeUndefined();
    expect(answerLine(d.asks, "held:call", "yes", "ko")).toBeUndefined();
    expect(choiceLine(new Asks(), 1)).toBeUndefined();
    expect(choiceLine(front(ask({})), 1)).toBeUndefined();
  });
});
