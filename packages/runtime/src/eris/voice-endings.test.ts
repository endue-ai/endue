// How each spoken answer of hers ended (ADR 0906): what her voice said, what it did not and why,
// and what stopped it; kept twenty deep and read back by desk.eris.voice.endings.
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import { type CloudSpoken, type CloudVoiceHost, cloudVoices } from "./cloud-voice";
import type { Speech } from "./talk";
import {
  defineVoiceEndings,
  ENDINGS_KEY,
  endingCounter,
  type VoiceEnding,
  voiceEndings,
} from "./voice-endings";

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

/** endue AI answering each sentence as `answer` says, and clips that end at once. */
function desk(answer: (text: string, seq: number) => CloudSpoken) {
  const host: CloudVoiceHost = {
    ready: async () => true,
    dictate: async () => ({ ok: true, text: "" }),
    speech: vi.fn(async (text: string, _lang: string, seq: number) => answer(text, seq)),
  };
  const endings: VoiceEnding[] = [];
  const voices = cloudVoices({
    host,
    on: () => true,
    play: (): Speech => ({ done: Promise.resolve(), stop: () => {} }),
    wait: async () => {},
    now: () => 1_000,
    ended: (e) => endings.push(e),
  });
  return { voices, endings };
}

const ok = (seq: number): CloudSpoken => ({ ok: true, format: "mp3", data: `c${seq}` });

describe("how her answer's voice ended", () => {
  it("counts every sentence said, and an answer run to its end", async () => {
    const { voices, endings } = desk((_, seq) => ok(seq));
    await voices.reply("하나예요. 둘이에요. 셋이에요.", "ko")?.done;
    await flush();
    expect(endings).toEqual([
      { at: 1_000, lang: "ko", sentences: 3, voiced: 3, unsaid: {}, ended: "done" },
    ]);
  });

  it("names why sentences went unsaid: slow, and closed though asked again", async () => {
    // A sentence closed after one of the answer spoke is text, and the rest go on (ADR 0919).
    const { voices, endings } = desk((text, seq) => {
      if (text.startsWith("둘")) return { ok: false, reason: "timeout" };
      if (text.startsWith("셋")) return { ok: false, reason: "closed" };
      return ok(seq);
    });
    await voices.reply("하나예요. 둘이에요. 셋이에요. 넷이에요. 다섯이에요.", "ko")?.done;
    await flush();
    expect(endings[0]).toMatchObject({
      sentences: 5,
      voiced: 3,
      unsaid: { timeout: 1, closed: 1 },
      ended: "done",
    });
  });

  it("names endue AI resting after the answer's first sentence was closed twice", async () => {
    const { voices, endings } = desk((text, seq) =>
      text.startsWith("하나") ? { ok: false, reason: "closed" } : ok(seq),
    );
    await voices.reply("하나예요. 둘이에요. 셋이에요.", "ko")?.done;
    await flush();
    expect(endings[0]).toMatchObject({
      sentences: 3,
      voiced: 0,
      unsaid: { closed: 1, resting: 2 },
      ended: "done",
    });
  });

  it("says what stopped a streamed answer, and on which sentence", async () => {
    const { voices, endings } = desk((_, seq) => ok(seq));
    const queue = voices.queue("ko");
    queue?.push("첫 문장이에요.");
    queue?.push("둘째 문장이에요.");
    await flush();
    queue?.stop("a new turn");
    await flush();
    expect(endings).toHaveLength(1);
    expect(endings[0]).toMatchObject({ ended: "stopped", why: "a new turn", sentences: 2 });
    expect(endings[0]?.stoppedAt).toBeGreaterThanOrEqual(0);
    // A second stop, and the end that follows, say nothing more.
    queue?.stop("cancel");
    await queue?.done;
    expect(endings).toHaveLength(1);
  });

  it("keeps nothing for an answer that handed her voice no sentence", () => {
    const told = vi.fn();
    endingCounter("ko", () => 0, told).end(0, "stopped", 0, "cancel");
    expect(told).not.toHaveBeenCalled();
  });
});

describe("the endings kept", () => {
  function store(initial?: unknown) {
    const data = new Map<string, unknown>(initial === undefined ? [] : [[ENDINGS_KEY, initial]]);
    return {
      data,
      get: async <T>(key: string) => data.get(key) as T | undefined,
      set: async (key: string, value: unknown) => void data.set(key, value),
    };
  }
  const ending = (at: number): VoiceEnding => ({
    at,
    lang: "ko",
    sentences: 2,
    voiced: 2,
    unsaid: {},
    ended: "done",
  });

  it("keeps the last twenty, two quick ones both, and reads junk as none", async () => {
    const kept = store("junk");
    const endings = voiceEndings(kept);
    expect(await endings.list()).toEqual([]);
    await Promise.all(Array.from({ length: 22 }, (_, i) => endings.add(ending(i))));
    const list = await endings.list();
    expect(list).toHaveLength(20);
    expect(list[0]?.at).toBe(2);
    expect(list.at(-1)?.at).toBe(21);
    expect(await voiceEndings(store([null, 3, ending(9)])).list()).toEqual([ending(9)]);
    expect(await voiceEndings().list()).toEqual([]);
  });

  it("are read back latest first, five unless asked for more, at most twenty", async () => {
    let run: CommandSpec["run"] | undefined;
    const commands = {
      define: vi.fn((_id: string, spec: CommandSpec) => {
        run = spec.run;
        return () => {};
      }),
    };
    const all = Array.from({ length: 30 }, (_, i) => ending(i));
    defineVoiceEndings(commands, async () => all);
    const read = async (args: unknown) => {
      const answer = (await run?.(args, {})) as { endings: VoiceEnding[] } | undefined;
      return (answer?.endings ?? []).map((e) => e.at);
    };
    expect(await read(undefined)).toEqual([29, 28, 27, 26, 25]);
    expect(await read({ limit: 2 })).toEqual([29, 28]);
    expect(await read({ limit: 99 })).toHaveLength(20);
    expect(await read({ limit: "x" })).toHaveLength(5);
  });
});
