/**
 * Eris spoken through endue AI while signed in (ADR 0515, amending ADR 0406): the shell asks endue
 * AI with the token only the core holds. Her reply is said sentence by sentence in her own voice
 * there, the next sentence fetched while one plays, so the first sound comes after one sentence's
 * synthesis rather than the whole reply's. Any miss (signed out, closed, slow, failed, a clip that
 * will not play) hands the rest of the reply to the desk's own voice: she never goes quiet waiting.
 * Where the desk has its own output, the clips play there (ADR 0610), so the person can cut in over
 * her: a cut ends the reply, and whoever listens for it hears the words that cut her.
 */
import type { Speech, TalkLang } from "./talk";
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
  play?: (format: string, data: string) => Speech | null;
  /** The desk's own output, where her clips play when it has one (ADR 0610). */
  out?: VoiceOutHost;
  /** How clips are decoded for `out`: the page's own decoder unless a test gives one. */
  decode?: Decode;
  now?: () => number;
}

/** How a clip plays: through the desk's output where it has one, else in the page. */
function player(
  deps: CloudReplyDeps,
): (format: string, data: string, text: string) => Speech | null {
  if (deps.play) return deps.play;
  if (!deps.out) return playClip;
  const desk = deskVoice(deps.out, deps.decode);
  return (format, data, text) => (AUDIO_TYPES[format] ? desk(data, text) : null);
}

/** Her replies through endue AI where it can, else the desk's own voice. */
export function cloudReply(deps: CloudReplyDeps): (text: string, lang: TalkLang) => Speech | null {
  const now = deps.now ?? Date.now;
  const play = player(deps);
  let restingUntil = 0;
  return (text, lang) => {
    const host = deps.host;
    const parts = sentences(text, lang);
    if (!host || !deps.on() || !CLOUD_LANGS.includes(lang) || now() < restingUntil || !parts.length)
      return deps.local(text, lang);
    let stopped = false;
    let current: Speech | null = null;
    const cuts: ((heard: string) => void)[] = [];
    let halt: () => void = () => {};
    const halted = new Promise<null>((resolve) => {
      halt = () => resolve(null);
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
    /** The rest of the reply, from sentence `i`, in the desk's own voice. */
    const rest = async (i: number) => {
      current = deps.local(parts.slice(i).join(" "), lang);
      await Promise.race([current?.done.catch(() => {}), halted]);
    };
    const done = (async () => {
      ask(0);
      ask(1);
      for (let i = 0; i < parts.length; i++) {
        const spoken = await Promise.race([ask(i), halted]);
        if (stopped || !spoken) return;
        ask(i + 1);
        if (!spoken.ok) {
          if (spoken.reason === "closed" || spoken.reason === "signed_out")
            restingUntil = now() + RESTING_MS;
          return rest(i);
        }
        const clip = play(spoken.format, spoken.data, parts[i] ?? "");
        if (!clip) return rest(i);
        current = clip;
        // The person cut in: the reply ends here, and they are heard before it does.
        clip.onCut?.((heard) => {
          for (const cut of cuts) cut(heard);
          stopped = true;
          current = null;
          halt();
        });
        const ended = await Promise.race([
          clip.done.then(
            () => true,
            () => false,
          ),
          halted,
        ]);
        if (stopped) return;
        if (!ended) return rest(i);
      }
    })();
    return {
      done,
      waitForEnd: true,
      stop() {
        stopped = true;
        current?.stop();
        current = null;
        halt();
      },
      ...(deps.out && !deps.play
        ? { onCut: (cut: (heard: string) => void) => cuts.push(cut) }
        : {}),
    };
  };
}
