// Every desk language is asked of endue AI, and one it answers it does not have rests (ADR 0874):
// her voice, her acks and her ear share the rest, and Korean and English are as they were.
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ACK_COUNT, ackVoice } from "./ack";
import { cloudWords, TurnAudio } from "./cloud-ear";
import { CLOUD_LANGS, type CloudLangs, cloudLangs, LANG_REST_MS } from "./cloud-langs";
import { type CloudHeard, type CloudSpoken, type CloudVoiceHost, cloudVoices } from "./cloud-voice";
import { type ErisVoiceHost, erisVoices } from "./local-voice";
import type { Speech } from "./talk-types";

const UNSUPPORTED = { ok: false, reason: "unsupported" } as const;
const INVALID = { ok: false, reason: "invalid" } as const;
const CLIP = { ok: true, format: "mp3", data: "clip" } as const;
const played = (): Speech => ({ done: Promise.resolve(), stop: () => {} });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** endue AI answering each sentence with `spoken` and each turn with `heard`. */
function cloud(
  spoken: (text: string, lang: string, seq: number) => CloudSpoken | Promise<CloudSpoken>,
  heard: CloudHeard = { ok: true, text: "" },
) {
  return {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async (_wav: string, _ms: number, _lang: string) => heard),
    speech: vi.fn(async (text: string, lang: string, seq: number) => spoken(text, lang, seq)),
  } satisfies CloudVoiceHost;
}

/** Her voices on `host` at the time `clock` tells, with a play that ends at once. */
function voices(host: CloudVoiceHost, clock = { at: 0 }, langs?: CloudLangs) {
  return cloudVoices({
    host,
    on: () => true,
    play: played,
    now: () => clock.at,
    wait: async () => {},
    ...(langs ? { langs } : {}),
  });
}

/** Which sentences of `speech` began, and whether a voice said each. */
function begins(speech: Speech | null) {
  const seen: [number, boolean][] = [];
  speech?.onBegin?.((i, _text, exact) => seen.push([i, exact]));
  return seen;
}

/** One second of a spoken turn. */
function turn() {
  const audio = new TurnAudio();
  audio.add(new Int16Array(16_000).fill(900), 16_000);
  return audio;
}

describe("the languages endue AI is asked for", () => {
  it("are the desk's six, and no other", () => {
    const langs = cloudLangs();
    expect(CLOUD_LANGS).toEqual(LANGUAGES);
    for (const lang of LANGUAGES) expect(langs.open(lang)).toBe(true);
    for (const lang of ["es", "xx", "", "JA", "zh-CN"]) expect(langs.open(lang)).toBe(false);
  });

  it("one it does not have rests for ten minutes, to the millisecond, and no other with it", () => {
    let at = 5;
    const langs = cloudLangs(() => at);
    langs.missed("ja", "unsupported");
    expect(LANGUAGES.filter(langs.open)).toEqual(LANGUAGES.filter((lang) => lang !== "ja"));
    at = 5 + LANG_REST_MS - 1;
    expect(langs.open("ja")).toBe(false);
    at = 5 + LANG_REST_MS;
    expect(langs.open("ja")).toBe(true);
    // Asked again and refused again, it rests again from then.
    langs.missed("ja", "unsupported");
    at += LANG_REST_MS - 1;
    expect(langs.open("ja")).toBe(false);
    expect(LANG_REST_MS).toBe(600_000);
  });

  it("only `unsupported` rests a language, and only one endue AI is not known to have", () => {
    const langs = cloudLangs(() => 0);
    for (const reason of ["failed", "timeout", "closed", "signed_out"] as const) {
      langs.missed("ja", reason);
    }
    expect(langs.open("ja")).toBe(true);
    expect(langs.has("ja")).toBe(false);
    for (const lang of ["ko", "en"]) {
      expect(langs.has(lang)).toBe(true);
      langs.missed(lang, "unsupported");
      expect(langs.open(lang)).toBe(true);
    }
    // Once it spoke a language, a refusal is about that sentence; one it spoke while resting wakes.
    langs.spoke("ja");
    langs.missed("ja", "unsupported");
    expect(langs.open("ja")).toBe(true);
    langs.missed("fr", "unsupported");
    langs.spoke("fr");
    expect(langs.open("fr")).toBe(true);
  });
});

describe("her voice in a language endue AI may not have", () => {
  it("is asked for once, then her lines are soul text only until ten minutes have passed", async () => {
    const clock = { at: 0 };
    const host = cloud(() => UNSUPPORTED);
    const her = voices(host, clock);
    const reply = her.reply("はい。見てみます。終わりました。", "ja");
    const seen = begins(reply);
    await reply?.done;
    expect(seen).toEqual([
      [0, false],
      [1, false],
      [2, false],
    ]);
    // Neither asked for again nor with the next sentence.
    expect(host.speech.mock.calls).toEqual([["はい。", "ja", 0]]);
    expect(her.reply("次です。", "ja")).toBeNull();
    expect(her.queue("ja")).toBeNull();
    // endue AI itself does not rest: her acks and the other languages go on.
    expect(her.resting()).toBe(false);
    expect(her.queue("fr")).not.toBeNull();
    clock.at = LANG_REST_MS;
    await her.reply("また聞きます。", "ja")?.done;
    expect(host.speech).toHaveBeenCalledTimes(2);
  });

  it("is hers once endue AI speaks it: a refusal after that is about one sentence", async () => {
    const host = cloud((_text, _lang, seq) => (seq === 1 ? UNSUPPORTED : CLIP));
    const her = voices(host);
    const reply = her.reply("Bonjour. Encore. Voilà. Merci.", "fr");
    const seen = begins(reply);
    await reply?.done;
    expect(seen.map(([, exact]) => exact)).toEqual([true, false, true, true]);
    expect(host.speech.mock.calls.map((call) => call[2])).toEqual([0, 1, 2, 3]);
    expect(her.queue("fr")).not.toBeNull();
  });

  it("asks the first sentence alone until endue AI speaks the language, then one ahead", async () => {
    const answers: ((spoken: CloudSpoken) => void)[] = [];
    const host = cloud(() => new Promise<CloudSpoken>((resolve) => answers.push(resolve)));
    const her = voices(host);
    const reply = her.reply("Eins. Zwei. Drei.", "de");
    expect(host.speech).toHaveBeenCalledTimes(1);
    answers[0]?.(CLIP);
    await flush();
    expect(host.speech).toHaveBeenCalledTimes(2);
    reply?.stop();
    // The next reply in it, and any in Korean or English, asks for two at once.
    for (const [text, lang] of [
      ["Vier. Fünf. Sechs.", "de"],
      ["하나. 둘. 셋.", "ko"],
      ["One. Two. Three.", "en"],
    ] as const) {
      host.speech.mockClear();
      her.reply(text, lang)?.stop();
      expect(host.speech).toHaveBeenCalledTimes(2);
    }
  });

  it("asks nothing of a reply whose language began to rest before its first sentence came", async () => {
    const langs = cloudLangs(() => 0);
    const host = cloud(() => CLIP);
    const queue = voices(host, undefined, langs).queue("zh");
    const seen = begins(queue);
    langs.missed("zh", "unsupported");
    queue?.push("好的。");
    await flush();
    queue?.push("完成了。");
    queue?.end();
    await queue?.done;
    expect(seen).toEqual([
      [0, false],
      [1, false],
    ]);
    expect(host.speech).not.toHaveBeenCalled();
  });

  it("in Korean and English, a refused sentence is missing and the next one is said", async () => {
    for (const [text, lang] of [
      ["하나. 둘. 셋.", "ko"],
      ["One. Two. Three.", "en"],
    ] as const) {
      const host = cloud((_text, _lang, seq) => (seq === 0 ? UNSUPPORTED : CLIP));
      const her = voices(host);
      const reply = her.reply(text, lang);
      const seen = begins(reply);
      await reply?.done;
      expect(seen.map(([, exact]) => exact)).toEqual([false, true, true]);
      expect(host.speech).toHaveBeenCalledTimes(3);
      expect(her.queue(lang)).not.toBeNull();
    }
  });
});

describe("her acks in a language endue AI may not have", () => {
  const acksOn = (host: CloudVoiceHost, langs: CloudLangs) =>
    ackVoice({ host, on: () => true, play: played, langs, random: () => 0 });

  it("are asked for one first, and no more once it is refused", async () => {
    const clock = { at: 0 };
    const host = cloud(() => UNSUPPORTED);
    const acks = acksOn(
      host,
      cloudLangs(() => clock.at),
    );
    await acks.warm("ja");
    await acks.warm("ja");
    expect(acks.say("ja")).toBeNull();
    await flush();
    expect(host.speech).toHaveBeenCalledTimes(1);
    clock.at = LANG_REST_MS;
    await acks.warm("ja");
    expect(host.speech).toHaveBeenCalledTimes(2);
  });

  it("are all kept once endue AI speaks the first, a failed one asked past", async () => {
    let calls = 0;
    const host = cloud(() => (++calls === 1 ? { ok: false, reason: "failed" } : CLIP));
    const acks = acksOn(
      host,
      cloudLangs(() => 0),
    );
    await acks.warm("ja");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    await acks.warm("ja");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT + 1);
    expect(acks.say("ja")).not.toBeNull();
  });

  it("are asked for all at once in Korean and English, once the first has named her voice", async () => {
    for (const lang of ["ko", "en"] satisfies Language[]) {
      let calls = 0;
      // The first answers, naming her voice (ADR 0883); the rest never answer.
      const host = cloud(() =>
        ++calls === 1 ? { ...CLIP, voice: "v1" } : new Promise<CloudSpoken>(() => {}),
      );
      void acksOn(
        host,
        cloudLangs(() => 0),
      ).warm(lang);
      await flush();
      expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    }
  });
});

describe("one gate on the desk", () => {
  const desk = (host: CloudVoiceHost) => {
    const voice = {
      status: vi.fn(),
      choose: vi.fn(),
      later: vi.fn(),
      retry: vi.fn(),
      speak: vi.fn(played),
      cloud: host,
    } satisfies ErisVoiceHost;
    return erisVoices(voice, () => undefined);
  };

  it("what her ear is refused, her voice and her acks do not ask for", async () => {
    const host = cloud(() => CLIP, UNSUPPORTED);
    const her = desk(host);
    if (!her.ear) throw Error("endue AI lends an ear");
    expect(await cloudWords(her.ear, turn(), "de")).toBeNull();
    expect(host.dictate).toHaveBeenCalledTimes(1);
    expect(her.aloud("Fertig.", "de")).toBeNull();
    expect(her.queue("de")).toBeNull();
    expect(her.acks.say("de")).toBeNull();
    await her.acks.warm("de");
    expect(host.speech).not.toHaveBeenCalled();
    // A refused turn in Korean is that turn alone.
    expect(await cloudWords(her.ear, turn(), "ko")).toBeNull();
    expect(her.ear.langs.open("ko")).toBe(true);
  });

  it("what her voice is refused, her ear does not send", async () => {
    const host = cloud(() => UNSUPPORTED);
    const her = desk(host);
    await her.acks.warm("zh");
    expect(host.speech).toHaveBeenCalledTimes(1);
    expect(her.ear?.langs.open("zh")).toBe(false);
    expect(her.ear?.langs.open("ja")).toBe(true);
  });
});

describe("a sentence longer than endue AI speaks at once", () => {
  /** endue AI as it answers: 400 to a sentence over 240 characters, the code of a language it lacks. */
  const limited = () => cloud((text) => (text.length > 240 ? UNSUPPORTED : CLIP));
  const long = (unit: string) => `${unit.repeat(Math.ceil(600 / unit.length)).slice(0, 600)}.`;

  it.each([
    ["ja", "今日は資料を読み、"],
    ["fr", "Nous avons lu les notes, "],
    ["ko", "자료를 읽었고 "],
    ["en", "We read the notes, "],
  ] as const)(
    "is said whole in %s, in pieces that fit, and rests no language",
    async (lang, unit) => {
      const langs = cloudLangs(() => 0);
      const host = limited();
      const reply = voices(host, { at: 0 }, langs).reply(long(unit), lang);
      const seen = begins(reply);
      await reply?.done;
      const asked = host.speech.mock.calls.map(([text]) => text);
      expect(asked.length).toBeGreaterThanOrEqual(3);
      expect(asked.every((text) => text.length <= 240)).toBe(true);
      expect(seen.length).toBe(asked.length);
      expect(seen.every(([, exact]) => exact)).toBe(true);
      expect(langs.open(lang)).toBe(true);
    },
  );

  it("one the desk did not send rests nothing, and is not asked for again", async () => {
    const langs = cloudLangs(() => 0);
    langs.missed("ja", "invalid");
    expect(langs.open("ja")).toBe(true);
    const host = cloud(() => INVALID, INVALID);
    await voices(host, { at: 0 }, langs).reply("はい。", "ja")?.done;
    expect(host.speech).toHaveBeenCalledTimes(1);
    expect(langs.open("ja")).toBe(true);
    // Her ear: a turn the core did not send.
    expect(await cloudWords({ host, on: () => true, langs }, turn(), "de")).toBeNull();
    expect(langs.open("de")).toBe(true);
  });

  it("her ear sends no turn endue AI would refuse for its length", async () => {
    const langs = cloudLangs(() => 0);
    const host = cloud(() => CLIP, UNSUPPORTED);
    const ear = { host, on: () => true, langs };
    for (const ms of [200, 18_200]) {
      const audio = new TurnAudio();
      audio.add(new Int16Array(16 * ms).fill(900), 16_000);
      expect(await cloudWords(ear, audio, "ja")).toBeNull();
    }
    expect(host.dictate).not.toHaveBeenCalled();
    expect(langs.open("ja")).toBe(true);
  });
});
