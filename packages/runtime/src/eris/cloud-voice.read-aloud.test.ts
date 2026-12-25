// endue AI is given a sentence as it is said aloud, while her soul text keeps it as written: the
// marks go from what she says, a sentence of code is not asked for at all and shows as soul text,
// a code block is skipped across sentences, and a sentence that grows past what endue AI speaks at
// once when read aloud is said in pieces that each fit.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudLangs } from "./cloud-langs";
import { type CloudVoiceHost, cloudVoices } from "./cloud-voice";
import { MAX_SPEECH_CHARS } from "./speech-pieces";
import type { Speech } from "./talk-types";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());

function her(text: string | string[]) {
  const asked: string[] = [];
  const host: CloudVoiceHost = {
    ready: async () => true,
    dictate: async () => ({ ok: true, text: "" }),
    speech: async (said) => {
      asked.push(said);
      return { ok: true, format: "mp3", data: said };
    },
  };
  const begun: [index: number, text: string, exact: boolean][] = [];
  const voices = cloudVoices({
    host,
    on: () => true,
    langs: cloudLangs(),
    play: (): Speech => ({ done: new Promise((r) => setTimeout(r, 300)), stop: () => {} }),
  });
  let reply: Speech | null;
  if (typeof text === "string") reply = voices.reply(text, "ko");
  else {
    const queue = voices.queue("ko");
    for (const sentence of text) queue?.push(sentence);
    queue?.end();
    reply = queue;
  }
  reply?.onBegin?.((i, shown, exact) => begun.push([i, shown, exact]));
  return { reply, asked, begun };
}

describe("her voice reads what her soul text writes", () => {
  it("says a sentence without its marks, and shows it as written", async () => {
    const { reply, asked, begun } = her(
      "**내일** 일정은 [캘린더](https://cal.example.com/x)에 있어요.",
    );
    await vi.advanceTimersByTimeAsync(10_000);
    await reply?.done;
    expect(asked).toEqual(["내일 일정은 캘린더에 있어요."]);
    expect(begun).toEqual([
      [0, "**내일** 일정은 [캘린더](https://cal.example.com/x)에 있어요.", true],
    ]);
  });

  it("does not ask for a sentence of code, which shows as soul text, and goes on after it", async () => {
    // As a reply streams in, a code block may come as a sentence of its own.
    const { reply, asked, begun } = her([
      "이렇게 고쳤어요.",
      "```ts const a = f(1); ```",
      "이제 돼요.",
    ]);
    await vi.advanceTimersByTimeAsync(20_000);
    await reply?.done;
    expect(asked).toEqual(["이렇게 고쳤어요.", "이제 돼요."]);
    expect(begun.map(([i, , exact]) => [i, exact])).toEqual([
      [0, true],
      [1, false],
      [2, true],
    ]);
  });

  it("skips a code block that runs across sentences until it closes", async () => {
    const { reply, asked } = her(["예시예요. ```js let a = 1.", "let b = 2.", "``` 끝났어요."]);
    await vi.advanceTimersByTimeAsync(30_000);
    await reply?.done;
    expect(asked).toEqual(["예시예요.", "끝났어요."]);
  });

  it("skips code within a sentence and says the rest", async () => {
    const { reply, asked } = her("이렇게 고쳤어요. ```ts const a = f(1); ``` 이제 돼요.");
    await vi.advanceTimersByTimeAsync(10_000);
    await reply?.done;
    expect(asked).toEqual(["이렇게 고쳤어요. 이제 돼요."]);
  });

  it("says a sentence that grows past endue AI's limit when read aloud in pieces that fit", async () => {
    // 60 sizes in GB: 240 characters as written, far more said in words.
    const written = `${Array.from({ length: 30 }, (_, n) => `${n + 10}GB`).join(", ")}.`;
    expect(written.length).toBeLessThanOrEqual(MAX_SPEECH_CHARS);
    const { reply, asked, begun } = her(written);
    await vi.advanceTimersByTimeAsync(60_000);
    await reply?.done;
    expect(asked.length).toBeGreaterThan(1);
    for (const said of asked) expect(said.length).toBeLessThanOrEqual(MAX_SPEECH_CHARS);
    expect(asked.join(" ")).toContain("39기가바이트");
    // What shows is the sentence as written, every size in it once.
    expect(
      begun
        .map(([, shown]) => shown)
        .join(" ")
        .match(/GB/g),
    ).toHaveLength(30);
  });
});
