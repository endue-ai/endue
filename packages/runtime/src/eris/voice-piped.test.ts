// Her local and system voices through the desk's own output (#1484, ADR 0759): the shell's pieces
// play as one line there, so the person can cut in on these voices too. Since ADR 0827 none of her
// lines is made that way: endue AI is her only voice.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CloudVoiceHost } from "./cloud-voice";
import { type ErisVoiceHost, erisVoices } from "./local-voice";
import type { Speech } from "./talk-types";
import type { VoiceOutHost, VoicePlayed } from "./voice-out";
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

describe("her lines never become a line of her local voice (ADR 0827)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a reply endue AI fails, or one with endue AI off, makes no line of the shell's", async () => {
    vi.useFakeTimers();
    const { out } = output();
    const speak = vi.fn(() => ({ done: Promise.resolve(), stop: vi.fn() }));
    const failing: CloudVoiceHost = {
      ready: async () => true,
      dictate: async () => ({ ok: false, reason: "failed" }),
      speech: async () => ({ ok: false, reason: "failed" }),
    };
    // A host whose lines play through the desk and can be cut in on: the shell's piped voice.
    const host = { status: vi.fn(), choose: vi.fn(), later: vi.fn(), retry: vi.fn(), speak };
    const piped = { ...host, cuts: true, cloud: failing } as unknown as ErisVoiceHost;
    const reply = erisVoices(piped, () => undefined, undefined, out).aloud("하나. 둘.", "ko");
    expect(reply?.onCut).toBeTypeOf("function");
    await vi.advanceTimersByTimeAsync(2_000);
    await reply?.done;
    const off = { ...host, cuts: true } as unknown as ErisVoiceHost;
    expect(erisVoices(off, () => undefined, undefined, out).aloud("하나.", "ko")).toBeNull();
    expect(speak).not.toHaveBeenCalled();
    expect(out.play).not.toHaveBeenCalled();
  });
});
