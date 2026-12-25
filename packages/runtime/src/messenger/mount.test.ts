// @vitest-environment jsdom
/**
 * Doing what the person writes in their messenger (ADR 0960), from the line to her answer: she says
 * at once that she starts, then what she does, in one message; her island at home says where the
 * request came from, what she does, that she asked in the chat and what came of it; what is sent
 * goes out only on the word for it; a line that came while the computer slept is asked about; what
 * someone else wrote is never taken as theirs.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLines } from "../eris/lines";
import { mountPhoneTell, phoneOf } from "../phone/tell";
import { type ChatDesk, chatDesk } from "./chat-desk-test";
import { EXPLAIN_MS, WARM_MS } from "./mount";
import { ACK_LATE_MS, ACK_MS, STEP_MS, TYPING_MS } from "./work";

const ASK = "어제 받은 견적서 PDF 김민수 팀장님께 메일로 보내줘. 검토 부탁드린다고.";
const MAIL = JSON.stringify({
  to: ["김민수 팀장 <minsu@example.com>"],
  subject: "견적서 전달드립니다",
  body: "팀장님, 어제 받은 ㈜한빛산업 견적서 보내드립니다.\n검토 부탁드립니다.",
  attachments: ["/tmp/견적서_1223.pdf"],
});

let desk: ChatDesk;
const start = (options?: Parameters<typeof chatDesk>[0]) => {
  desk = chatDesk(options);
  return desk;
};
afterEach(() => desk.dispose());
const last = <T>(list: readonly T[]) => list.at(-1) as T;

describe("a request from the chat", () => {
  it("goes from the line to the sent mail as the person sees it, there and at home", async () => {
    const d = start();
    d.replay = { seconds: 12.3, frames: 6 };
    await d.write(ASK);
    expect(d.typing()).toBe(1);
    expect(last(d.island)).toMatchObject({
      ring: "working",
      state: "메신저에서 온 부탁",
      line: ASK,
    });
    const turn = last(d.turns);
    expect(turn.text).toBe(ASK);
    expect(turn.desk.afar).toEqual({ via: "messenger" });

    await d.advance(ACK_MS);
    expect(d.words()).toEqual(["네, Mac에서 할게요."]);
    expect(last(d.chat).params.quiet).toBe(true);

    turn.step({ command: "desk.apple-mail.find", title: "Mail: Find messages" });
    await d.advance(1500);
    // The island is back to what she does, in the strip.
    expect(last(d.island)).toMatchObject({ rest: true, ring: "working" });
    expect(last(d.island)?.work?.[0]?.now).toBe("메일에서 찾는 중");
    await d.advance(STEP_MS);
    expect(last(d.chat)).toMatchObject({
      method: "messenger.edit",
      params: { text: "네, Mac에서 할게요. 메일에서 찾는 중이에요." },
    });

    turn.step({ command: "desk.apple-mail.send", title: "Mail: Send a message", callId: "s" });
    await d.hold("a1", { preview: { kind: "args", text: MAIL } });
    expect(last(d.island)).toMatchObject({
      ring: "asking",
      state: "메신저로 물어봤어요",
      line: "보내기 전에 답을 기다려요.",
    });
    const asked = last(d.chat);
    expect(asked.params.text).toContain("받는 사람: **김민수 팀장 <minsu@example.com>**");
    expect(asked.params.text).toContain("첨부: 견적서_1223.pdf");
    expect(asked.params.text).toContain("이렇게 보낼까요? **보내**라고 답해 주세요.");
    expect(asked.params.choices).toEqual([
      { id: "yes", label: "보내기" },
      { id: "no", label: "보내지 않기" },
    ]);
    // Nothing is asked of the empty chair at home, and nothing goes by itself.
    expect(d.ctx.eris.say).not.toHaveBeenCalled();
    await d.advance(60_000);
    expect(d.answers).toEqual([]);

    await d.write("보내");
    expect(d.answers).toEqual([{ approvalId: "a1", answer: "once" }]);
    turn.hooks.needs?.("a1", false);
    await d.tell({ event: "perm.settled", data: { kind: "approval", id: "a1" } } as never);
    expect(last(d.island)?.work?.[0]?.now).toBe("보내는 중");

    await turn.end({ text: "김민수 팀장에게 보냈어요." });
    expect(last(d.island)).toMatchObject({ ring: "done", line: "김민수 팀장에게 보냈어요." });
    const done = last(d.chat.filter((c) => c.method === "messenger.send"));
    expect(done.params).toEqual({
      text: "김민수 팀장에게 보냈어요.",
      choices: [{ id: "replay", label: "▶ 한 일 다시보기 · 12초" }],
    });
    await d.advance(5000);
    expect(last(d.island)).toMatchObject({ rest: true });
  });

  it("answers a quick line with no word that she starts, and never writes on after it", async () => {
    const d = start();
    await d.write("볼륨 줄여줘");
    await last(d.turns).end({ text: "볼륨을 줄였어요." });
    const typed = d.typing();
    await d.advance(TYPING_MS * 3);
    expect(d.words()).toEqual(["볼륨을 줄였어요."]);
    expect(d.typing()).toBe(typed);
  });

  it("lets a question and a greeting wait for the answer, until she looks into it", async () => {
    const d = start();
    await d.write("내일 회의 몇 시야?");
    await d.advance(ACK_LATE_MS - 1);
    expect(d.words()).toEqual([]);
    last(d.turns).step({ command: "endue.calendar.events", provider: "endue.calendar" });
    await d.advance(1);
    expect(d.words()).toEqual(["네, Mac에서 할게요. 일정 보는 중이에요."]);
    await last(d.turns).end({ text: "오후 3시예요." });
    expect(d.words().at(-1)).toBe("오후 3시예요.");
    // What she was doing is over in her first message.
    expect(last(d.chat.filter((c) => c.method === "messenger.edit")).params.text).toBe(
      "네, Mac에서 할게요.",
    );
  });

  it("tells a locked screen to her, and an answer that did not come to the person", async () => {
    const d = start({ listen: false });
    await d.write("사진 앱 열어줘");
    expect(last(d.turns).desk.afar).toEqual({ via: "messenger", locked: true });
    await last(d.turns).fail();
    expect(d.words()).toEqual(["지금은 답할 수 없어요. 잠시 뒤에 다시 보내 주세요."]);
    expect(last(d.island)).toMatchObject({ ring: "problem" });
    // Nothing of it is put into the talk line at home.
    expect((document.querySelector("#composer-input") as HTMLInputElement).value).toBe("");
  });

  it("says a turn that could not finish as she does, with no replay to watch", async () => {
    const d = start();
    d.replay = { seconds: 3, frames: 2 };
    await d.write("정리해줘");
    await last(d.turns).end({ text: "끝내지 못했어요.", reason: "too_many_steps" });
    expect(last(d.chat).params).toEqual({ text: "끝내지 못했어요." });
    expect(last(d.island)).toMatchObject({ ring: "problem", line: "끝내지 못했어요." });
  });

  it("two requests run side by side, each with its own answer", async () => {
    const d = start();
    await d.write("견적서 찾아줘");
    await d.write("내일 일정 정리해줘");
    expect(d.turns.map((t) => t.text)).toEqual(["견적서 찾아줘", "내일 일정 정리해줘"]);
    await d.turns[1]?.end({ text: "일정이에요." });
    await d.turns[0]?.end({ text: "견적서예요." });
    expect(d.words()).toEqual(["일정이에요.", "견적서예요."]);
  });
});

describe("what else comes from the chat", () => {
  it("a replay's button sends the video, and says so when it cannot be made", async () => {
    const d = start();
    d.replay = { seconds: 0.4, frames: 1 };
    await d.write("보고서 정리해줘");
    await last(d.turns).end({ text: "했어요." });
    expect(last(d.chat).params.choices).toEqual([
      { id: "replay", label: "▶ 한 일 다시보기 · 1초" },
    ]);
    const message = 102;
    await d.press(message, "replay");
    expect(last(d.chat).params).toMatchObject({ film: { turnId: "t1" } });
    d.fails.add("film");
    await d.press(message, "replay");
    expect(d.words().at(-1)).toBe("다시보기 영상을 만들지 못했어요. 데스크에서는 볼 수 있어요.");
    // A button of before the desk started again.
    await d.press(7, "replay");
    expect(d.chat.at(-2)).toEqual({ method: "messenger.edit", params: { messageId: 7 } });
  });

  it("asks before it does what was asked while the computer slept", async () => {
    const d = start();
    await d.write("불 꺼줘", { late: true });
    expect(d.turns).toEqual([]);
    expect(d.words()).toEqual(["컴퓨터가 자는 동안 온 부탁이에요: “불 꺼줘” 지금 할까요?"]);
    await d.write("문 잠가줘", { late: true });
    await d.press(102, "drop");
    expect(d.words().at(-1)).toBe("네, 하지 않을게요.");
    await d.press(104, "now");
    expect(d.turns.map((t) => t.text)).toEqual(["문 잠가줘"]);
    // Pressed twice, it is done once.
    await d.press(104, "now");
    expect(d.turns).toHaveLength(1);
  });

  it("never takes what they passed on as their words, and says so once in a while", async () => {
    const d = start();
    await d.write("", { kind: "forwarded", text: undefined });
    await d.write("", { kind: "other", text: undefined });
    expect(d.turns).toEqual([]);
    expect(d.words()).toHaveLength(1);
    expect(d.words()[0]).toContain("다른 사람의 말");
    await d.advance(EXPLAIN_MS);
    await d.write("", { kind: "other", text: undefined });
    expect(d.words()[1]).toContain("글만 읽을 수 있어요");
    await d.write("   ");
    expect(d.turns).toEqual([]);
  });

  it("says hello when the chat is paired, and to no other change", async () => {
    const d = start({ lang: "en" });
    await d.tell({ event: "messenger.changed", data: {} });
    expect(d.words()).toEqual([]);
    await d.tell({ event: "messenger.changed", data: { paired: true } });
    expect(d.words()[0]).toContain("it's Eris");
  });

  it("brings what she would say first to the chat while they write there, and not days later", async () => {
    const d = start();
    const key = d.ctx.attention as object;
    const off = mountPhoneTell({ call: async () => ({ delivered: 0 }) as never }, key);
    expect(await phoneOf(key)?.tell("타이머가 끝났어요.", "other")).toBe(false);
    await d.write("고마워");
    await last(d.turns).end({ text: "네!" });
    expect(await phoneOf(key)?.tell("타이머가 끝났어요.", "other")).toBe(true);
    expect(d.words().at(-1)).toBe("타이머가 끝났어요.");
    await d.advance(WARM_MS + 1);
    expect(await phoneOf(key)?.tell("타이머가 끝났어요.", "other")).toBe(false);
    off();
  });

  it("a desk whose talk line is not there says that it cannot answer", async () => {
    const d = start();
    useLines(d.store, vi.fn())();
    await d.write("안녕");
    expect(d.words()).toEqual(["지금은 답할 수 없어요. 잠시 뒤에 다시 보내 주세요."]);
  });
});

describe("work she handed on", () => {
  it("is told twice: that it goes on, and what came of it", async () => {
    const d = start();
    await d.write("Codex한테 보고서 만들라고 해줘");
    const { key } = last(d.store.get().erisTasks);
    const row = { id: "h1", agent: "codex", name: "Codex", batch: "b1", task: "보고서", text: "" };
    const helpers = (more: object) => d.store.set({ helpers: [{ ...row, ...more }] as never });
    helpers({ state: "running" });
    d.store.set((s) => ({
      erisTasks: s.erisTasks.map((t) => (t.key === key ? { ...t, batches: ["b1"] } : t)),
    }));
    await last(d.turns).end({ text: "Codex에게 맡겼어요." });
    expect(d.words()).toEqual(["Codex에게 맡겼어요."]);
    expect(last(d.chat).params.quiet).toBe(true);
    // The agent's own question, in the chat like hers.
    await d.hold("a9", { caller: "agent:codex", action: "fs.write", target: "~/r.md", turn: "x" });
    expect(d.words()).toHaveLength(2);
    await d.write("응");
    expect(d.answers).toEqual([{ approvalId: "a9", answer: "once" }]);
    helpers({ state: "done", text: "보고서를 만들었어요." });
    await d.advance(1);
    expect(d.words().at(-1)).toBe("Codex · 보고서를 만들었어요.");
    expect(last(d.island)).toMatchObject({ ring: "done" });
  });
});
