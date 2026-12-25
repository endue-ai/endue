/**
 * Eris spoken through endue AI while signed in (ADR 0515, amending ADR 0406): the shell asks endue
 * AI with the token only the core holds. Her reply is said sentence by sentence in her own voice
 * there, the next sentence fetched while one plays, so the first sound comes after one sentence's
 * synthesis rather than the whole reply's. endue AI is her only voice (ADR 0827): a sentence it
 * fails is asked for once more, and one it still does not say (slow, failed again, a clip that will
 * not play) stays as soul text for as long as it takes to read before the next sentence plays.
 * Signed out, or closed for a sentence asked twice before any of the reply spoke (ADR 0919), endue AI
 * rests and the rest of her lines are soul text only, as they are in a language it answers it does
 * not have (ADR 0874); no voice of the desk's ever says part of a line.
 * Where the desk has its own output, the clips play there (ADR 0610), so the person can cut in over
 * her: a cut ends the reply, and whoever listens for it hears the words that cut her. A reply that
 * streams in is said the same way, each sentence asked for as it comes (ADR 0611). A sentence longer
 * than endue AI speaks at once is cut into pieces it does (`speech-pieces.ts`), so it is never
 * refused for its length, and a long first sentence is asked for as two pieces at once, so her
 * first sound waits for the shorter clip (`firstParts`). A sentence whose audio has not come `SOUL_FIRST_MS` after its turn shows
 * as soul text first, and her voice still says it when the audio comes. The soul text is the
 * sentence as written; her voice reads it as it is said aloud (`speech-text.ts`), and a sentence with
 * nothing to read (code, marks) is soul text only.
 */
import { type CloudLangs, cloudLangs } from "./cloud-langs";
import { msPerChar } from "./mouth";
import { pieces } from "./speech-pieces";
import { firstParts, readParts } from "./speech-text";
import type { Speech, TalkLang } from "./talk";
import type { SpeechQueue } from "./talk-types";
import { endingCounter, type Unsaid, type VoiceEnding } from "./voice-endings";
import type { SpokenVoice } from "./voice-id";
import { type Decode, deskVoice, type VoiceOutHost } from "./voice-out";

/**
 * Why endue AI did not hear or speak: signed out, closed for the person, a language it does not
 * have, a turn or sentence outside its limits that the desk did not send (`invalid`), or offline,
 * failed and slow.
 */
export type CloudMissReason =
  | "signed_out"
  | "closed"
  | "unsupported"
  | "invalid"
  | "failed"
  | "timeout";
export type CloudMiss = { ok: false; reason: CloudMissReason };
export type CloudHeard = { ok: true; text: string } | CloudMiss;
/** One sentence's audio; `voice` is the voice endue AI read it in, where it named one (ADR 0883). */
export type CloudSpoken = { ok: true; format: string; data: string; voice?: string } | CloudMiss;

/** endue AI's ear and voice, as the shell reaches them; every call answers, a miss included. */
export interface CloudVoiceHost {
  /** Whether an endue account is signed in, so the page asks at all. */
  ready(): Promise<boolean>;
  /** The words of one spoken turn: a 16 kHz mono WAV in base64, `durationMs` long. */
  dictate(wav: string, durationMs: number, lang: string): Promise<CloudHeard>;
  /** One sentence in her voice; `seq` numbers the sentences of one reply. */
  speech(text: string, lang: string, seq: number): Promise<CloudSpoken>;
  /** Find her agent on endue AI now, so her first sentence does not wait for it; nothing back. */
  warm?(): void;
}

/** One sentence's audio comes within this, or the sentence is soul text only (ADR 0827). */
export const SPEECH_DEADLINE_MS = 7000;
/**
 * A sentence's soul text shows once the person has waited this long for its audio; the audio still
 * plays when it comes, the soul text then set to her voice.
 */
export const SOUL_FIRST_MS = 1200;
/** The soul-first timer's answer: the sentence's audio has not come yet. */
const LATE = Symbol("late");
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
  return found.flatMap((s) => pieces(s, lang));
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
  play?: (format: string, data: string) => Speech | null;
  /** The desk's own output, where her clips play when it has one (ADR 0610). */
  out?: VoiceOutHost;
  /** How clips are decoded for `out`: the page's own decoder unless a test gives one. */
  decode?: Decode;
  now?: () => number;
  /** The languages endue AI is asked for, shared with her acks and her ear: its own unless given. */
  langs?: CloudLangs;
  /** Waits `ms`, for a sentence that stays as soul text: a timer unless a test gives one. */
  wait?: (ms: number) => Promise<void>;
  /** Told the voice each sentence was read in, which her acks are kept in (ADR 0883). */
  voice?: SpokenVoice;
  /** Told how each answer's voice ended: what it said, what it did not and why (ADR 0906). */
  ended?: (ending: VoiceEnding) => void;
  /** How loud her clips play through `out`, in dBFS (`voice-level.ts`, ADR 0919). */
  level?: () => number;
}

/** How a clip plays: through the desk's output where it has one, else in the page. */
export function player(
  deps: Pick<CloudReplyDeps, "play" | "out" | "decode" | "level">,
): (format: string, data: string, text: string) => Speech | null {
  if (deps.play) return deps.play;
  if (!deps.out) return playClip;
  const desk = deskVoice(deps.out, deps.decode, deps.level);
  return (format, data, text) => (AUDIO_TYPES[format] ? desk(data, text) : null);
}

type Begin = (index: number, text: string, exact: boolean) => void;

/** Why endue AI does not speak for her for a while: it said so, rather than missed one line. */
const resting = (reason: CloudMissReason) => reason === "closed" || reason === "signed_out";

/** Her voice through endue AI, a whole reply or a stream; null while endue AI does not speak. */
export function cloudVoices(deps: CloudReplyDeps): {
  reply(text: string, lang: TalkLang): Speech | null;
  queue(lang: TalkLang): SpeechQueue | null;
  /** endue AI said it does not speak for her now (closed, signed out): it rests a while. */
  resting(): boolean;
} {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const play = player(deps);
  const langs = deps.langs ?? cloudLangs(now);
  let restingUntil = 0;
  /** endue AI, when it is on and can speak `lang` now. */
  const open = (lang: TalkLang) =>
    deps.host && deps.on() && langs.open(lang) && now() >= restingUntil ? deps.host : undefined;
  const cloud = (host: CloudVoiceHost, lang: TalkLang): SpeechQueue => {
    const parts: string[] = [];
    /** What her voice reads of each part (`""`: nothing), and whether a code block is still open. */
    const said: string[] = [];
    let fenced = false;
    const cuts: ((heard: string) => void)[] = [];
    const begins: Begin[] = [];
    const shows: ((index: number, text: string) => void)[] = [];
    let ended = false;
    let stopped = false;
    let quiet = false;
    /** endue AI rests, or `lang` does: nothing more is asked, and the rest is soul text only. */
    const hushed = () => (quiet ||= !langs.open(lang));
    let playing = -1;
    let current: Speech | null = null;
    let halt: () => void = () => {};
    const halted = new Promise<null>((resolve) => {
      halt = () => resolve(null);
    });
    const count = endingCounter(lang, now, deps.ended);
    /** endue AI voiced a sentence of this reply: a "closed" after it is that sentence failing. */
    let spokeOnce = false;
    let wake: () => void = () => {};
    const more = () =>
      new Promise<void>((resolve) => {
        wake = resolve;
      });
    const asked: Promise<CloudSpoken>[] = [];
    const request = (i: number) =>
      inTime(
        host.speech(said[i] ?? "", lang, i).catch(() => miss("failed")),
        SPEECH_DEADLINE_MS,
        miss("timeout"),
      );
    const ask = (i: number) => {
      if (!said[i] || stopped || hushed()) return;
      asked[i] ??= request(i);
      return asked[i];
    };
    /** Sentence `i` shows from `since` for as long as it takes to read, then the next one goes on. */
    const shown = async (i: number, since: number) => {
      const text = parts[i] ?? "";
      const left = text.length * msPerChar(lang) - (now() - since);
      if (left > 0) await Promise.race([wait(left), halted]);
    };
    /**
     * What an answer tells of endue AI: it speaks `lang`, has no `lang`, or rests for her now. It
     * answers "closed" for a sentence its voice failed as for voice that is off (ADR 0919): so a
     * closed sentence rests only once asked again (`settled`) and before any of this reply spoke.
     */
    const rest = (spoken: CloudSpoken, settled = true) => {
      if (spoken.ok) {
        spokeOnce = true;
        deps.voice?.heard(spoken.voice);
        return langs.spoke(lang);
      }
      langs.missed(lang, spoken.reason);
      if (!resting(spoken.reason)) return;
      if (spoken.reason === "closed" && (!settled || spokeOnce)) return;
      restingUntil = now() + RESTING_MS;
      quiet = true;
    };
    /** Sentence `i`, which no voice says: its soul text alone. */
    const unsaid = async (i: number, why: Unsaid) => {
      count.unsaid(why);
      for (const begin of begins) begin(i, parts[i] ?? "", false);
      await shown(i, now());
    };
    const done = (async () => {
      for (let i = 0; ; i++) {
        while (i >= parts.length && !ended && !stopped) await Promise.race([more(), halted]);
        if (stopped || i >= parts.length) return;
        playing = i;
        if (hushed() || !said[i]) {
          await unsaid(i, !said[i] ? "nothing" : langs.open(lang) ? "resting" : "unsupported");
          continue;
        }
        // Waited `SOUL_FIRST_MS`, the person reads her sentence while its audio is on the way.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<typeof LATE>((resolve) => {
          timer = setTimeout(() => resolve(LATE), SOUL_FIRST_MS);
        });
        let early: number | undefined;
        const awaited = async (asking: Promise<CloudSpoken> | undefined) => {
          if (early === undefined) {
            const first = await Promise.race([asking, late, halted]);
            if (first !== LATE) return first;
            early = now();
            for (const show of shows) show(i, parts[i] ?? "");
          }
          return Promise.race([asking, halted]);
        };
        let spoken = await awaited(ask(i));
        if (stopped || !spoken) return clearTimeout(timer);
        // A failed sentence is asked for once more, and so is a closed one (`rest`); a slow one
        // has kept the person waiting enough.
        const again = !spoken.ok && (spoken.reason === "failed" || spoken.reason === "closed");
        rest(spoken, !again);
        ask(i + 1);
        if (again) {
          asked[i] = request(i);
          spoken = await awaited(asked[i]);
          if (stopped || !spoken) return clearTimeout(timer);
          rest(spoken);
        }
        clearTimeout(timer);
        const clip = spoken.ok ? play(spoken.format, spoken.data, parts[i] ?? "") : null;
        if (!clip) {
          // No voice says it: its soul text, which may already show, is read to its end.
          count.unsaid(spoken.ok ? "clip" : spoken.reason);
          for (const begin of begins) begin(i, parts[i] ?? "", false);
          await shown(i, early ?? now());
          continue;
        }
        current = clip;
        // The person cut in: the reply ends here, and they are heard before it does.
        clip.onCut?.((heard) => {
          count.end(parts.length, "cut", i);
          for (const cut of cuts) cut(heard);
          stopped = true;
          current = null;
          halt();
        });
        const began = now();
        for (const begin of begins) begin(i, parts[i] ?? "", true);
        const played = await Promise.race([
          clip.done.then(
            () => true,
            () => false,
          ),
          halted,
        ]);
        current = null;
        if (stopped) return;
        // A clip that would not play leaves its sentence as soul text, read before the next.
        if (played) count.voiced();
        else {
          count.unsaid("clip");
          await shown(i, began);
        }
      }
    })().then(() => {
      if (!stopped) count.end(parts.length, "done");
    });
    return {
      done,
      waitForEnd: true,
      push(sentence) {
        if (ended || stopped) return;
        // The reply's first sentence goes in shorter pieces when it is long; the rest as they are.
        const written = sentences(sentence, lang).flatMap((whole, i) =>
          i === 0 && !parts.length ? firstParts(whole, lang, fenced) : [whole],
        );
        for (const piece of written) {
          const read = readParts(piece, lang, fenced);
          fenced = read.fenced;
          for (const [shown, spoken] of read.parts) {
            parts.push(shown);
            said.push(spoken);
            // The first two are asked at once, then one sentence ahead of the one playing; in a
            // language endue AI has not spoken yet, the first alone until it answers.
            const ahead = langs.has(lang) ? Math.max(playing, 0) + 1 : 0;
            if (parts.length - 1 <= ahead) ask(parts.length - 1);
          }
        }
        wake();
      },
      end() {
        ended = true;
        wake();
      },
      stop(why?: string) {
        count.end(parts.length, "stopped", playing, why);
        stopped = true;
        current?.stop();
        current = null;
        halt();
      },
      onBegin(listener) {
        begins.push(listener);
      },
      onShow(listener) {
        shows.push(listener);
      },
      ...(deps.out && !deps.play
        ? { onCut: (cut: (heard: string) => void) => cuts.push(cut) }
        : {}),
    };
  };
  return {
    reply(text, lang) {
      const parts = sentences(text, lang);
      const host = parts.length ? open(lang) : undefined;
      if (!host) return null;
      const queue = cloud(host, lang);
      for (const part of parts) queue.push(part);
      queue.end();
      return queue;
    },
    queue(lang) {
      const host = open(lang);
      return host ? cloud(host, lang) : null;
    },
    resting: () => now() < restingUntil,
  };
}

/** Her replies through endue AI; null while it does not speak, so they are soul text only. */
export function cloudReply(deps: CloudReplyDeps): (text: string, lang: TalkLang) => Speech | null {
  return cloudVoices(deps).reply;
}
