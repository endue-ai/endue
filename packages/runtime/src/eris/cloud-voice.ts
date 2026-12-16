/**
 * Eris spoken through endue AI while signed in (ADR 0515, amending ADR 0406): the shell asks endue
 * AI with the token only the core holds. Her reply is said sentence by sentence in her own voice
 * there, the next sentence fetched while one plays, so the first sound comes after one sentence's
 * synthesis rather than the whole reply's. Any miss (signed out, closed, slow, failed, a clip that
 * will not play) hands the rest of the reply to the desk's own voice: she never goes quiet waiting.
 * Where the desk has its own output, the clips play there (ADR 0610), so the person can cut in over
 * her: a cut ends the reply, and whoever listens for it hears the words that cut her. A reply that
 * streams in is said the same way, each sentence asked for as it comes (ADR 0611). The desk's own
 * voice, where it plays through the desk too (ADR 0759), can be cut in on the same way. A line endue
 * AI was saying, or only missed in passing, goes on in the voice that stands in for hers there
 * (ADR 0773); signed out or closed, the desk's own voice says it.
 */
import { queueOf } from "./speech-queue";
import type { Speech, TalkLang } from "./talk";
import type { SpeechQueue } from "./talk-types";
import { type Decode, deskVoice, type VoiceOutHost } from "./voice-out";

export type CloudMissReason = "signed_out" | "closed" | "unsupported" | "failed" | "timeout";
export type CloudMiss = { ok: false; reason: CloudMissReason };
export type CloudHeard = { ok: true; text: string } | CloudMiss;
export type CloudSpoken = { ok: true; format: string; data: string } | CloudMiss;

/** endue AI's ear and voice, as the shell reaches them; every call answers, a miss included. */
export interface CloudVoiceHost {
  /** Whether an endue account is signed in, so the page asks at all. */
  ready(): Promise<boolean>;
  /** The words of one spoken turn: a 16 kHz mono WAV in base64, `durationMs` long. */
  dictate(wav: string, durationMs: number, lang: string): Promise<CloudHeard>;
  /** One sentence in her voice; `seq` numbers the sentences of one reply. */
  speech(text: string, lang: string, seq: number): Promise<CloudSpoken>;
}

/** The languages endue AI hears and speaks. */
export const CLOUD_LANGS: readonly string[] = ["ko", "en"];
/** The longest sentence endue AI speaks at once. */
export const MAX_SENTENCE = 1000;
/** One sentence's audio comes within this, or the desk's own voice says the rest. */
export const SPEECH_DEADLINE_MS = 7000;
/** After endue AI said voice is closed, or the person is signed out, it rests this long. */
export const RESTING_MS = 60_000;

const AUDIO_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/ogg",
};

export const miss = (reason: CloudMissReason): CloudMiss => ({ ok: false, reason });

/** `answer`, or a `timeout` miss once `ms` have passed. */
export function inTime<T>(answer: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), ms);
  });
  return Promise.race([answer, timeout]).finally(() => clearTimeout(timer));
}

/** `text` in pieces of at most `MAX_SENTENCE` characters, cut between words where it can. */
function pieces(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > MAX_SENTENCE) {
    const space = rest.lastIndexOf(" ", MAX_SENTENCE);
    const cut = space > 0 ? space : MAX_SENTENCE;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** The sentences she says of `text`, in order. */
export function sentences(text: string, lang: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const found =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? [...new Intl.Segmenter(lang, { granularity: "sentence" }).segment(clean)].map(
          (s) => s.segment,
        )
      : clean.split(/(?<=[.!?。！？])\s+/);
  return found.flatMap((s) => pieces(s.trim())).filter(Boolean);
}

/** A clip of `format` played in the page; null for a format the page cannot play. */
export function playClip(format: string, data: string): Speech | null {
  const type = AUDIO_TYPES[format];
  if (!type || typeof Audio === "undefined") return null;
  const audio = new Audio(`data:${type};base64,${data}`);
  let end: () => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    end = resolve;
    audio.onended = () => resolve();
    audio.onerror = () => reject(Error("the clip did not play"));
    audio.play().catch(reject);
  });
  return {
    done,
    stop() {
      audio.pause();
      audio.removeAttribute("src");
      end();
    },
  };
}

export interface CloudReplyDeps {
  host?: CloudVoiceHost;
  /** The profile's `eris.manner.cloudVoice`, read at each reply. */
  on: () => boolean;
  /** The desk's own voice. */
  local: (text: string, lang: TalkLang) => Speech | null;
  /**
   * The desk's voice nearest endue AI's, for a line endue AI was to say and missed in passing
   * (ADR 0773); the desk's own voice where there is none.
   */
  standIn?: (text: string, lang: TalkLang) => Speech | null;
  /** Whether the desk's own voice can be cut in on too (ADR 0759). */
  localCuts?: boolean;
  play?: (format: string, data: string) => Speech | null;
  /** The desk's own output, where her clips play when it has one (ADR 0610). */
  out?: VoiceOutHost;
  /** How clips are decoded for `out`: the page's own decoder unless a test gives one. */
  decode?: Decode;
  now?: () => number;
}

/** How a clip plays: through the desk's output where it has one, else in the page. */
export function player(
  deps: Pick<CloudReplyDeps, "play" | "out" | "decode">,
): (format: string, data: string, text: string) => Speech | null {
  if (deps.play) return deps.play;
  if (!deps.out) return playClip;
  const desk = deskVoice(deps.out, deps.decode);
  return (format, data, text) => (AUDIO_TYPES[format] ? desk(data, text) : null);
}

type Begin = (index: number, text: string, exact: boolean) => void;

/** Why endue AI does not speak for her for a while: it said so, rather than missed one line. */
const resting = (reason: CloudMissReason) => reason === "closed" || reason === "signed_out";

/** Her voices through endue AI where it can, else the desk's own: a whole reply, or a stream. */
export function cloudVoices(deps: CloudReplyDeps): {
  reply(text: string, lang: TalkLang): Speech | null;
  queue(lang: TalkLang): SpeechQueue;
  /** endue AI said it does not speak for her now (closed, signed out): it rests a while. */
  resting(): boolean;
} {
  const now = deps.now ?? Date.now;
  const play = player(deps);
  let restingUntil = 0;
  const standIn = deps.standIn ?? deps.local;
  const local = (lang: TalkLang, near = false) =>
    queueOf((text) => (near ? standIn : deps.local)(text, lang), deps.localCuts);
  /** endue AI, when it is on and can speak `lang` now. */
  const open = (lang: TalkLang) =>
    deps.host && deps.on() && CLOUD_LANGS.includes(lang) && now() >= restingUntil
      ? deps.host
      : undefined;
  const cloud = (host: CloudVoiceHost, lang: TalkLang): SpeechQueue => {
    const parts: string[] = [];
    const cuts: ((heard: string) => void)[] = [];
    const begins: Begin[] = [];
    let ended = false;
    let stopped = false;
    let playing = -1;
    let current: Speech | null = null;
    let rest: SpeechQueue | null = null;
    let halt: () => void = () => {};
    const halted = new Promise<null>((resolve) => {
      halt = () => resolve(null);
    });
    let wake: () => void = () => {};
    const more = () =>
      new Promise<void>((resolve) => {
        wake = resolve;
      });
    const asked: Promise<CloudSpoken>[] = [];
    const ask = (i: number) => {
      const part = parts[i];
      if (part === undefined || stopped) return;
      asked[i] ??= inTime(
        host.speech(part, lang, i).catch(() => miss("failed")),
        SPEECH_DEADLINE_MS,
        miss("timeout"),
      );
      return asked[i];
    };
    /**
     * The rest of the reply, from sentence `i`, said by the desk: in the voice standing in for
     * endue AI's once endue AI spoke in it or only missed in passing, else in the desk's own.
     */
    const toRest = async (i: number, reason?: CloudMissReason) => {
      const desk = local(lang, i > 0 || reason === undefined || !resting(reason));
      desk.onBegin?.((j, text, exact) => {
        for (const begin of begins) begin(i + j, text, exact);
      });
      desk.onCut?.((heard) => {
        for (const cut of cuts) cut(heard);
        stopped = true;
        current = null;
        halt();
      });
      for (const part of parts.slice(i)) desk.push(part);
      if (ended) desk.end();
      rest = desk;
      current = desk;
      await Promise.race([desk.done, halted]);
    };
    const done = (async () => {
      for (let i = 0; ; i++) {
        while (i >= parts.length && !ended && !stopped) await Promise.race([more(), halted]);
        if (stopped || i >= parts.length) return;
        playing = i;
        const spoken = await Promise.race([ask(i), halted]);
        if (stopped || !spoken) return;
        ask(i + 1);
        if (!spoken.ok) {
          if (resting(spoken.reason)) restingUntil = now() + RESTING_MS;
          return toRest(i, spoken.reason);
        }
        const clip = play(spoken.format, spoken.data, parts[i] ?? "");
        if (!clip) return toRest(i);
        current = clip;
        // The person cut in: the reply ends here, and they are heard before it does.
        clip.onCut?.((heard) => {
          for (const cut of cuts) cut(heard);
          stopped = true;
          current = null;
          halt();
        });
        for (const begin of begins) begin(i, parts[i] ?? "", true);
        const played = await Promise.race([
          clip.done.then(
            () => true,
            () => false,
          ),
          halted,
        ]);
        if (stopped) return;
        if (!played) return toRest(i);
      }
    })();
    return {
      done,
      waitForEnd: true,
      push(sentence) {
        if (ended || stopped) return;
        for (const part of sentences(sentence, lang)) {
          parts.push(part);
          rest?.push(part);
          // The first two are asked at once, then one sentence ahead of the one playing.
          if (parts.length - 1 <= Math.max(playing, 0) + 1) ask(parts.length - 1);
        }
        wake();
      },
      end() {
        ended = true;
        rest?.end();
        wake();
      },
      stop() {
        stopped = true;
        current?.stop();
        current = null;
        halt();
      },
      onBegin(listener) {
        begins.push(listener);
      },
      ...((deps.out && !deps.play) || deps.localCuts
        ? { onCut: (cut: (heard: string) => void) => cuts.push(cut) }
        : {}),
    };
  };
  return {
    reply(text, lang) {
      const parts = sentences(text, lang);
      const host = parts.length ? open(lang) : undefined;
      if (!host) return deps.local(text, lang);
      const queue = cloud(host, lang);
      for (const part of parts) queue.push(part);
      queue.end();
      return queue;
    },
    queue(lang) {
      const host = open(lang);
      return host ? cloud(host, lang) : local(lang);
    },
    resting: () => now() < restingUntil,
  };
}

/** Her replies through endue AI where it can, else the desk's own voice. */
export function cloudReply(deps: CloudReplyDeps): (text: string, lang: TalkLang) => Speech | null {
  return cloudVoices(deps).reply;
}
