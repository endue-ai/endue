/**
 * Whether a line of hers sounds through the desk now, whoever said it (ADR 0853): her answer to a
 * spoken turn and her ack, and every line she says first (what she tells, briefs, reminds, what she
 * can do here). Her ears hear her voice in the microphone, so what an ear without her voice taken
 * out hears while one sounds, and for `VOICE_TAIL_MS` after it, is hers and not the person's: the
 * speaker and the room still play the end of it, and the recogniser's words for it come late. A
 * line sounds from its first piece until the core says how it ended (`audio.played`), or, if that
 * never comes, until `STUCK_MS` past its length. Her ear for a spoken turn hears past her (`pastHer`).
 * An ear with her voice taken out (ADR 0877) needs only `ECHO_TAIL_MS` after a line, and leaves out
 * the end of her line where the recogniser heard what the canceller left of it.
 */
import type { Bands } from "../bridge/types";
import { after } from "./barge";
import type { Ear, HerVoice } from "./talk-types";
import type { VoiceOutHost } from "./voice-out";

/** Words recognised this long after her line ended may still be hers. */
export const VOICE_TAIL_MS = 500;
/** The same for an ear with her voice taken out: the room's last echo the canceller may miss. */
export const ECHO_TAIL_MS = 150;
/** A line the core never says ended stops counting this long past the end of its pieces. */
export const STUCK_MS = 3000;
/** The lines that ended, kept so that a late piece of one does not count it again. */
const ENDED = 16;
const SILENT: Bands = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0]);

/** The desk's output that counts her lines as they sound, and whether one does now. */
export interface Sounding extends HerVoice {
  out: VoiceOutHost;
  /** A line of hers sounds now, or ended less than `VOICE_TAIL_MS` ago. */
  sounding(): boolean;
  /** A line of hers sounds now, or ended less than `ECHO_TAIL_MS` ago. */
  playing(): boolean;
}

/** `out`, keeping count of her lines; `clock` in ms. */
export function soundingOut(out: VoiceOutHost, clock: () => number = Date.now): Sounding {
  /** Each line that sounds, and when its pieces run out. */
  const lines = new Map<string, number>();
  const ended: string[] = [];
  let quiet = Number.NEGATIVE_INFINITY;
  let watching = false;
  let said = "";
  /** Whether a line sounds now; one past `STUCK_MS` ends there. */
  const any = (now: number) => {
    for (const [line, until] of lines) {
      if (now < until + STUCK_MS) return true;
      end(line, until + STUCK_MS);
    }
    return false;
  };
  const end = (line: string, at: number) => {
    if (!lines.delete(line)) return;
    quiet = Math.max(quiet, at);
    ended.push(line);
    if (ended.length > ENDED) ended.shift();
  };
  return {
    out: {
      play(line, samples, sampleRate, last, text) {
        if (!watching) {
          watching = true;
          out.onPlayed((played) => end(played.line, clock()));
        }
        if (!ended.includes(line) && sampleRate > 0) {
          if (text?.trim() && !lines.has(line)) said = text.trim();
          const now = clock();
          const from = Math.max(now, lines.get(line) ?? now);
          lines.set(line, from + (samples.length / sampleRate) * 1000);
        }
        return out.play(line, samples, sampleRate, last, text);
      },
      hush: () => out.hush(),
      onPlayed: (listener) => out.onPlayed(listener),
    },
    sounding() {
      const now = clock();
      return any(now) || now - quiet < VOICE_TAIL_MS;
    },
    playing() {
      const now = clock();
      return any(now) || now - quiet < ECHO_TAIL_MS;
    },
    said: () => said,
  };
}

/** The letters and digits of a word, as two hearings of it share them. */
const bare = (word: string) =>
  word
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/**
 * `text` without the end of her line it begins with (`said`): what the canceller left of her last
 * words, heard late (ADR 0877). Two words or more count, or one of three letters or more; in a line
 * without spaces (Japanese, Chinese), three characters or more.
 */
export function pastHerEnd(text: string, said: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const hers = said.trim().split(/\s+/).map(bare).filter(Boolean);
  if (!words.length || !hers.length) return text.trim();
  const [whole] = hers;
  if (whole !== undefined && hers.length === 1 && words.length === 1 && !/\s/.test(said.trim())) {
    // No spaces: by characters, from the end of her line.
    const line = bare(text);
    for (let k = Math.min(line.length, whole.length); k >= 3; k--) {
      if (whole.endsWith(line.slice(0, k))) return cutChars(text, k);
    }
    return text.trim();
  }
  for (let k = Math.min(words.length, hers.length); k >= 1; k--) {
    const head = words.slice(0, k).map(bare);
    const end = hers.slice(-k);
    if (head.every((w, i) => w === end[i]) && (k >= 2 || (head[0]?.length ?? 0) >= 3)) {
      return words.slice(k).join(" ");
    }
  }
  return text.trim();
}

/** `text` past its first `k` letters and digits. */
function cutChars(text: string, k: number): string {
  let seen = 0;
  for (const [at, ch] of [...text].entries()) {
    if (bare(ch)) seen++;
    if (seen === k)
      return [...text]
        .slice(at + 1)
        .join("")
        .trim();
  }
  return "";
}

/**
 * `ear` past her voice: while a line of hers sounds (`sounding`) it hears nothing, no sound and no
 * words, and its words after are those past what it had heard by the time her line was over. An ear
 * with her voice taken out (`echoed`, ADR 0877) goes by `her` instead: it hears again `ECHO_TAIL_MS`
 * after her line, and leaves out the end of her line it begins with.
 */
export function pastHer(ear: Ear, sounding: () => boolean, her?: HerVoice): Ear {
  const echoed = ear.echoed === true && her !== undefined;
  let hers = "";
  const over = () => {
    if (!(echoed ? her.playing() : sounding())) return false;
    hers = ear.interim();
    return true;
  };
  const past = (text: string) => {
    const left = after(hers, text);
    return echoed ? pastHerEnd(left, her.said()) : left;
  };
  return {
    live: ear.live,
    words: ear.words,
    bands: (now) => (over() ? SILENT : ear.bands(now)),
    interim: () => (over() ? "" : past(ear.interim())),
    async close(voiced) {
      over();
      return past(await ear.close(voiced));
    },
    ...(ear.voice ? { voice: () => ear.voice?.() } : {}),
    ...(ear.tail ? { tail: () => ear.tail?.() } : {}),
    ...(ear.final ? { final: () => ear.final?.() } : {}),
    ...(ear.echoed ? { echoed: true } : {}),
  };
}
