// @vitest-environment jsdom
/**
 * Her questions in the chat (ADR 0960): a message goes out only on the word that sends it or its
 * button; a bare yes is asked again, a no and a change take it back, a question about it does not; a
 * line written before she asked answers nothing; what cannot be taken back otherwise takes the
 * chat's own number; back at the desk the question is asked there too.
 */
import type { PermApprovalData } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { asksFor } from "../eris/asks";
import { type ChatDesk, chatDesk } from "./chat-desk-test";
import { onlyTalk, sendWord } from "./send-words";

const preview = {
  kind: "args",
  text: JSON.stringify({ to: ["min@example.com"], subject: "견적서", body: "보내드려요" }),
} as PermApprovalData["preview"];

let desk: ChatDesk;
afterEach(() => desk.dispose());
const asked = async (data: Partial<PermApprovalData> = { preview }) => {
  desk = chatDesk();
  await desk.write("견적서 메일로 보내줘");
  await desk.hold("a1", data);
  return { d: desk, question: 100 + desk.chat.length + 1 };
};
const last = <T>(list: readonly T[]) => list.at(-1) as T;
const denied = [{ approvalId: "a1", answer: "deny" }];

describe("a message that waits for its word", () => {
  it("a bare yes is asked again; the word sends it", async () => {
    const { d } = await asked();
    await d.write("응");
    expect(d.answers).toEqual([]);
    expect(last(d.words())).toBe("이렇게 보낼까요? **보내**라고 답해 주세요.");
    await d.write("그래 보내줘");
    expect(d.answers).toEqual([{ approvalId: "a1", answer: "once" }]);
    expect(d.turns).toHaveLength(1);
  });

  it("the buttons answer it, once, and go", async () => {
    const { d, question } = await asked();
    await d.press(question, "yes");
    expect(d.answers).toEqual([{ approvalId: "a1", answer: "once" }]);
    expect(last(d.chat)).toEqual({ method: "messenger.edit", params: { messageId: question } });
    await d.press(question, "yes");
    expect(d.answers).toHaveLength(1);
    expect(last(d.words())).toBe("이 질문은 이미 끝났어요. 필요하면 다시 시켜 주세요.");
  });

  it("more of it is shown in words, and it waits on", async () => {
    const { d, question } = await asked();
    await d.press(question, "whole");
    expect(last(d.words())).toBe("받는 사람: **min@example.com**\n제목: **견적서**\n\n보내드려요");
    const { params } = last(d.chat);
    expect(params).toMatchObject({ messageId: question, choices: [{ id: "yes" }, { id: "no" }] });
    expect(d.answers).toEqual([]);
  });

  it.each(["아니", "보내지 마", "하지마"])("%s takes it back", async (line) => {
    const { d } = await asked();
    await d.write(line);
    expect(d.answers).toEqual(denied);
    expect(d.turns).toHaveLength(1);
  });

  it("a change takes it back and goes on to her as the next request", async () => {
    const { d } = await asked();
    await d.write("제목을 ‘견적 검토 요청’으로 바꿔서");
    expect(d.answers).toEqual(denied);
    expect(d.turns.map((t) => t.text).at(-1)).toBe("제목을 ‘견적 검토 요청’으로 바꿔서");
  });

  it("a question is answered beside it, and it waits on", async () => {
    const { d } = await asked();
    await d.write("첨부는 몇 쪽이야?");
    expect(d.answers).toEqual([]);
    expect(d.turns).toHaveLength(2);
    await d.write("보내");
    expect(d.answers).toEqual([{ approvalId: "a1", answer: "once" }]);
  });

  it("a line written before she asked is no answer to it", async () => {
    const { d, question } = await asked();
    await d.tell({
      event: "messenger.line",
      data: { kind: "text", messageId: question - 1, text: "보내" },
    });
    expect(d.answers).toEqual([]);
    expect(d.turns).toHaveLength(2);
  });

  it("two that wait are answered by their buttons, never by a word that fits both", async () => {
    const { d } = await asked();
    await d.hold("a2", { preview });
    await d.write("보내");
    expect(d.answers).toEqual([]);
    expect(last(d.words())).toContain("질문 아래 버튼");
  });

  it("an answer that did not get through is said", async () => {
    const { d } = await asked();
    d.fails.add("perm.approve");
    await d.write("보내");
    expect(last(d.words())).toBe("하지 못했어요. 다시 시켜 주세요.");
  });

  it("back at the desk it is asked there too, and the answer there takes the buttons away", async () => {
    const { d, question } = await asked();
    expect(asksFor(d.store).asked()).toBeUndefined();
    document.dispatchEvent(new Event("pointerdown"));
    expect(asksFor(d.store).asked()?.ask.id).toBe("approval:a1");
    // Still theirs to answer from the chat.
    await d.tell({ event: "perm.settled", data: { kind: "approval", id: "a1" } } as never);
    expect(last(d.chat)).toEqual({ method: "messenger.edit", params: { messageId: question } });
  });

  it("settled at the desk while it was on its way, it keeps no buttons", async () => {
    desk = chatDesk();
    await desk.write("견적서 메일로 보내줘");
    const held = desk.hold("a1", { preview });
    await desk.tell({ event: "perm.settled", data: { kind: "approval", id: "a1" } } as never);
    await held;
    const sent = desk.chat.filter((c) => c.method === "messenger.send" && c.params.choices);
    const cleared = desk.chat.filter((c) => c.method === "messenger.edit" && !c.params.choices);
    expect(cleared).toHaveLength(sent.length);
  });
});

describe("any other question", () => {
  it("takes yes and no, and says so to a line it cannot read", async () => {
    const { d } = await asked({ action: "fs.write", target: "~/a.txt", risk: undefined });
    expect(last(d.chat).params.choices).toEqual([
      { id: "yes", label: "네" },
      { id: "no", label: "아니요" },
    ]);
    await d.write("음…");
    expect(last(d.words())).toBe("예나 아니요로 답해 주세요.");
    await d.write("응");
    expect(d.answers).toEqual([{ approvalId: "a1", answer: "once" }]);
  });

  it("what cannot be taken back takes the chat's own number, or its button", async () => {
    const { d } = await asked({ target: "endue.files.delete", risk: "delete" });
    const code = Number(/이 숫자를 적어 주세요: (\d\d)$/u.exec(last(d.words()))?.[1]);
    expect(code).toBeGreaterThanOrEqual(10);
    await d.write("응");
    expect(d.answers).toEqual([]);
    await d.write(String(code === 99 ? 10 : code + 1));
    expect(d.answers).toEqual([]);
    await d.write(String(code));
    expect(d.answers).toEqual([{ approvalId: "a1", answer: "once" }]);
  });
});

describe("the words that send", () => {
  it.each([
    "보내",
    "보내줘",
    "응, 보내 주세요!",
    "그대로 보내",
    "send it",
    "Yes, send it now",
    "送って",
    "送信してください",
    "发送",
    "envoie",
    "Ja, senden",
    "schick es ab",
  ])("%s", (line) => expect(sendWord(line)).toBe("yes"));

  it.each([
    "응",
    "보내기 전에 제목 바꿔",
    "내일 보내",
    "김 대리한테도 보내줘",
    "send me the file",
    "ok",
    "",
  ])("%s does not", (line) => expect(sendWord(line)).toBeUndefined());

  it.each(["보내지 마", "보내지 마세요", "don't send it", "送らないで", "别发", "nicht senden"])(
    "%s is a no",
    (line) => expect(sendWord(line)).toBe("no"),
  );

  it("knows talk and questions from requests", () => {
    for (const line of ["안녕하세요!", "고마워 ", "Thanks!", "몇 시야?", "いつ？", "ㅋㅋㅋ"])
      expect(onlyTalk(line), line).toBe(true);
    for (const line of ["견적서 보내줘", "불 꺼", "open Notes", "메모 써 줘"])
      expect(onlyTalk(line), line).toBe(false);
  });
});
