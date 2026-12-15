// Her local and system voices through the desk's own output (#1484, ADR 0759): the shell's pieces
// play as one line there, so the person can cut in on these voices too, and the cut reaches whoever
// said the line through the reply voice, the line queue and endue AI's fallback.
import { describe, expect, it, vi } from "vitest";
import { cloudVoices } from "./cloud-voice";
import { type ErisVoiceHost, replyVoice } from "./local-voice";
import { queueOf } from "./speech-queue";
import type { Speech } from "./talk-types";
import type { CutSpeech, VoiceOutHost, VoicePlayed } from "./voice-out";
import { type Piece, pipedLine } from "./voice-piped";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const pcm = (...samples: number[]) =>
  btoa(String.fromCharCode(...new Uint8Array(Int16Array.from(samples).buffer)));

/** The desk's output, as the core answers it: pieces kept, ends played by the test. */
function output() {
  const pieces: { line: string; samples: number[]; rate: number; last: boolean; text?: string }[] =
    [];
  const listeners = new Set<(played: VoicePlayed) => void>();
  const out: VoiceOutHost = {
    play: vi.fn(async (line, samples, rate, last, text) => {
      pieces.push({ line, samples: [...samples], rate, last, ...(text ? { text } : {}) });
    }),
    hush: vi.fn(async () => {}),
    onPlayed(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const played = (played: VoicePlayed) => {
    for (const listener of [...listeners]) listener(played);
  };
  return { out, pieces, played, listening: () => listeners.size };
}

/** The shell's voice making one line: the test sends its pieces and ends it. */
function shell() {
  let piece: Piece = () => {};
  let end: () => void = () => {};
  let fail: (error: Error) => void = () => {};
  const stop = vi.fn();
  const make = (to: Piece): Speech => {
    piece = to;
    const done = new Promise<void>((resolve, reject) => {
      end = resolve;
      fail = reject;
    });
    return { done, stop };
  };
  return {
    make,
    stop,
    piece: (data: string, rate = 24_000) => piece(data, rate),
    end: () => end(),
    fail: () => fail(Error("no voice")),
  };
}

describe("a line of her local voice through the desk", () => {
  it("plays the shell's pieces as one line, in order, and ends it once they are all sent", async () => {
    const desk = output();
    const voice = shell();
    const line = pipedLine(desk.out, "네, 지금 열게요.", voice.make);
    voice.piece(pcm(1, 2));
    voice.piece(pcm(3));
    await flush();
    expect(desk.pieces.map((p) => [p.samples, p.last, p.text])).toEqual([
      [[1, 2], false, "네, 지금 열게요."],
      [[3], false, undefined],
    ]);
    voice.end();
    await flush();
    // The shell has said all of it: an empty last piece ends the line once it has played.
    expect(desk.pieces[2]).toMatchObject({ samples: [], last: true, rate: 24_000 });
    expect(new Set(desk.pieces.map((p) => p.line)).size).toBe(1);
    let over = false;
    void line.done.then(() => {
      over = true;
    });
    await flush();
    expect(over).toBe(false);
    desk.played({ line: desk.pieces[0]?.line ?? "", reason: "done" });
    await line.done;
    expect(desk.listening()).toBe(0);
    expect(voice.stop).not.toHaveBeenCalled();
  });

  it("a cut ends the line, stops the shell, and passes the words on before it is over", async () => {
    const desk = output();
    const voice = shell();
    const line = pipedLine(desk.out, "오늘 날씨는 맑고", voice.make);
    const order: string[] = [];
    line.onCut((heard) => order.push(`cut: ${heard}`));
    void line.done.then(() => order.push("done"));
    voice.piece(pcm(1));
    await flush();
    desk.played({ line: desk.pieces[0]?.line ?? "", reason: "cut", heard: "내일 일정" });
    await line.done;
    expect(order).toEqual(["cut: 내일 일정", "done"]);
    expect(voice.stop).toHaveBeenCalledOnce();
    // What the shell still sends is let go.
    voice.piece(pcm(2));
    voice.end();
    await flush();
    expect(desk.pieces).toHaveLength(1);
  });

  it("a stop hushes what was sent; a line the shell sent nothing of fails, so another voice can say it", async () => {
    const desk = output();
    const voice = shell();
    const line = pipedLine(desk.out, "하나", voice.make);
    line.stop();
    await line.done;
    expect(voice.stop).toHaveBeenCalledOnce();
    expect(desk.out.hush).not.toHaveBeenCalled();

    const playing = shell();
    const second = pipedLine(desk.out, "둘", playing.make);
    playing.piece(pcm(1));
    second.stop();
    await second.done;
    expect(desk.out.hush).toHaveBeenCalledOnce();

    const missing = shell();
    const third = pipedLine(desk.out, "셋", missing.make);
    missing.fail();
    await expect(third.done).rejects.toThrow("no voice");

    // Pieces came before the failure: what was sent is said to its end.
    const broken = shell();
    const fourth = pipedLine(desk.out, "넷", broken.make);
    broken.piece(pcm(4));
    broken.fail();
    await flush();
    expect(desk.pieces.at(-1)).toMatchObject({ samples: [], last: true });
    desk.played({ line: desk.pieces.at(-1)?.line ?? "", reason: "done" });
    await fourth.done;
  });

  it("a desk that cannot play her first piece has the shell say the line itself", async () => {
    const desk = output();
    vi.mocked(desk.out.play).mockRejectedValueOnce(Error("no output"));
    const voice = shell();
    const plain = { done: Promise.resolve(), stop: vi.fn() };
    const instead = vi.fn(() => plain);
    const line = pipedLine(desk.out, "안녕", voice.make, instead);
    voice.piece(pcm(1));
    await line.done;
    expect(voice.stop).toHaveBeenCalledOnce();
    expect(instead).toHaveBeenCalledOnce();

    // Without another way, a failed play fails the line.
    vi.mocked(desk.out.play).mockRejectedValueOnce(Error("no output"));
    const lone = shell();
    const failed = pipedLine(desk.out, "안녕", lone.make);
    lone.piece(pcm(1));
    await expect(failed.done).rejects.toThrow("no output");
    expect(lone.stop).toHaveBeenCalledOnce();
  });
});

/** A host whose lines the test cuts: each `speak` is a cut-able line, or fails. */
function cutHost(cuts: boolean) {
  const lines: { text: string; cut(heard: string): void }[] = [];
  const speak = vi.fn((text: string): CutSpeech => {
    let end: () => void = () => {};
    const listeners: ((heard: string) => void)[] = [];
    const done = new Promise<void>((resolve) => {
      end = resolve;
    });
    lines.push({
      text,
      cut: (heard) => {
        for (const listener of listeners) listener(heard);
        end();
      },
    });
    return { done, stop: () => end(), onCut: (listener) => listeners.push(listener) };
  });
  const host = {
    status: vi.fn(),
    choose: vi.fn(),
    later: vi.fn(),
    retry: vi.fn(),
    speak,
    ...(cuts ? { cuts: true } : {}),
  } as unknown as ErisVoiceHost;
  return { host, speak, lines };
}

describe("a cut on her local voice reaches whoever said the line", () => {
  it("the reply voice can be cut in on only where the host's lines can", async () => {
    const plain = replyVoice(cutHost(false).host)("안녕", "ko");
    expect(plain?.onCut).toBeUndefined();

    const { host, lines, speak } = cutHost(true);
    const line = replyVoice(host)("오늘 일정을 알려 드릴게요.", "ko");
    const heard: string[] = [];
    line?.onCut?.((words) => heard.push(words));
    lines[0]?.cut("잠깐 그거 말고");
    await line?.done;
    expect(heard).toEqual(["잠깐 그거 말고"]);
    expect(speak).toHaveBeenCalledOnce();
  });

  it("a cut ends a streamed reply on her local voice, and nothing after it is said", async () => {
    expect(queueOf(() => null).onCut).toBeUndefined();
    const { host, lines } = cutHost(true);
    const say = replyVoice(host);
    const queue = queueOf((text) => say(text, "ko"), true);
    const heard: string[] = [];
    queue.onCut?.((words) => heard.push(words));
    queue.push("첫 문장.");
    await flush();
    queue.push("둘째 문장.");
    lines[0]?.cut("내일 일정");
    await queue.done;
    await flush();
    expect(heard).toEqual(["내일 일정"]);
    expect(lines.map((l) => l.text)).toEqual(["첫 문장."]);
  });

  it("with endue AI off, her local voice's reply passes the cut on as endue AI's would", async () => {
    const { host, lines } = cutHost(true);
    const voices = cloudVoices({
      on: () => false,
      local: replyVoice(host),
      localCuts: true,
    });
    const reply = voices.reply("오늘은 맑아요.", "ko");
    // A whole reply goes straight to the desk's voice, which can be cut in on.
    const heard: string[] = [];
    reply?.onCut?.((words) => heard.push(words));
    lines[0]?.cut("고마워 그만");
    expect(heard).toEqual(["고마워 그만"]);
    const queue = voices.queue("ko");
    const cut: string[] = [];
    queue.onCut?.((words) => cut.push(words));
    queue.push("하나.");
    await flush();
    lines[1]?.cut("멈춰");
    await queue.done;
    expect(cut).toEqual(["멈춰"]);
  });

  it("endue AI's reply handed to her local voice after a miss can be cut in on there", async () => {
    const { host, lines } = cutHost(true);
    const voices = cloudVoices({
      host: {
        ready: async () => true,
        dictate: async () => ({ ok: false, reason: "failed" }),
        speech: async () => ({ ok: false, reason: "failed" }),
      },
      on: () => true,
      local: replyVoice(host),
      localCuts: true,
    });
    const reply = voices.reply("첫 문장입니다. 둘째 문장입니다.", "ko");
    const heard: string[] = [];
    reply?.onCut?.((words) => heard.push(words));
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    lines[0]?.cut("잠깐만");
    await reply?.done;
    expect(heard).toEqual(["잠깐만"]);
  });
});
