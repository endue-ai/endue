// Her reply's first sentence, when it is long, is asked for as two pieces cut where a clause ends,
// both at once, so her first sound waits for the shorter clip and the rest is ready as it ends
// (ADR 0515). Only the first sentence of a reply is cut; the soul text shows each piece as it plays.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloudLangs } from "./cloud-langs";
import { type CloudSpoken, type CloudVoiceHost, cloudVoices } from "./cloud-voice";
import { msPerChar } from "./mouth";
import type { TalkLang } from "./talk";
import type { Speech } from "./talk-types";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());

const LONG_FIRST =
  "The build finished, but two tests failed, so I opened the log and marked the failing lines for you.";
const HEAD = "The build finished, but two tests failed,";
const REST = "so I opened the log and marked the failing lines for you.";
const LONG_SECOND =
  "The first one is in the settings screen, and the second one is in the voice check, both since this morning.";

/** endue AI taking 200 ms and 10 ms a character for a clip; what it was asked, and when. */
function host() {
  const asked: { text: string; at: number }[] = [];
  const cloud: CloudVoiceHost = {
    ready: async () => true,
    dictate: async () => ({ ok: true, text: "" }),
    speech: (text) => {
      asked.push({ text, at: Date.now() });
      return new Promise<CloudSpoken>((r) =>
        setTimeout(() => r({ ok: true, format: "mp3", data: text }), 200 + 10 * text.length),
      );
    },
  };
  return { cloud, asked };
}

/** Her voice on `cloud`, each clip as long as its words take to say. */
function voices(cloud: CloudVoiceHost, lang: TalkLang = "en") {
  const played: { at: number; text: string; end: number }[] = [];
  const voice = cloudVoices({
    host: cloud,
    on: () => true,
    langs: cloudLangs(),
    play: (_format: string, said: string): Speech => {
      const ms = said.length * msPerChar(lang);
      played.push({ at: Date.now(), text: said, end: Date.now() + ms });
      return { done: new Promise((r) => setTimeout(r, ms)), stop: () => {} };
    },
  });
  return { voice, played };
}

describe("her reply's long first sentence", () => {
  it("is asked for as two pieces at once, and she says the shorter first", async () => {
    const { cloud, asked } = host();
    const { voice, played } = voices(cloud);
    const reply = voice.reply(`${LONG_FIRST} ${LONG_SECOND}`, "en");
    const begins: [number, string][] = [];
    reply?.onBegin?.((i, text) => begins.push([i, text]));
    await vi.advanceTimersByTimeAsync(30_000);
    await reply?.done;
    // Both pieces are asked at once; only the first sentence is cut.
    expect(asked.slice(0, 2)).toEqual([
      { text: HEAD, at: 0 },
      { text: REST, at: 0 },
    ]);
    expect(asked.map((a) => a.text)).toEqual([HEAD, REST, LONG_SECOND]);
    // Her first sound waits for the first piece's clip, not the whole sentence's.
    expect(played[0]).toMatchObject({ text: HEAD, at: 200 + 10 * HEAD.length });
    expect(played[0]?.at).toBeLessThan(200 + 10 * LONG_FIRST.length);
    // The rest was ready as the first piece ended: no pause inside the sentence.
    expect(played[1]).toMatchObject({ text: REST, at: played[0]?.end });
    expect(begins).toEqual([
      [0, HEAD],
      [1, REST],
      [2, LONG_SECOND],
    ]);
  });

  it("is cut in a reply that streams in, and only the first sentence pushed", async () => {
    const { cloud, asked } = host();
    const { voice } = voices(cloud);
    const queue = voice.queue("en");
    queue?.push(LONG_FIRST);
    queue?.push(LONG_SECOND);
    queue?.push(LONG_FIRST);
    queue?.end();
    await vi.advanceTimersByTimeAsync(60_000);
    await queue?.done;
    expect(asked.map((a) => a.text)).toEqual([HEAD, REST, LONG_SECOND, LONG_FIRST]);
  });

  it("is cut in Korean by the time it takes to say, not by its letters", async () => {
    const { cloud, asked } = host();
    const { voice } = voices(cloud, "ko");
    const ko = "빌드는 끝났지만 테스트 두 개가 실패해서, 로그를 열어 표시해 두었어요.";
    const reply = voice.reply(ko, "ko");
    await vi.advanceTimersByTimeAsync(30_000);
    await reply?.done;
    expect(asked.map((a) => a.text)).toEqual([
      "빌드는 끝났지만 테스트 두 개가 실패해서,",
      "로그를 열어 표시해 두었어요.",
    ]);
  });

  it("goes whole when it is short, as before", async () => {
    const { cloud, asked } = host();
    const { voice } = voices(cloud);
    const reply = voice.reply("You have a meeting at nine tomorrow. Want a reminder?", "en");
    await vi.advanceTimersByTimeAsync(30_000);
    await reply?.done;
    expect(asked.map((a) => a.text)).toEqual([
      "You have a meeting at nine tomorrow.",
      "Want a reminder?",
    ]);
  });
});
