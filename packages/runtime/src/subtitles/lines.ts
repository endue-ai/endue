/**
 * The line assembly of live subtitles (ADR 0850): the core hears another app line by line
 * (`audio.heard` with `line`), and this turns those words into what shows and what is kept for her
 * summary. The words so far replace the line they belong to; a line's final words end it, and then
 * it is translated (`translated`), or shown as it is where the others speak the desk's language. A
 * final line of one or two words ("Okay.", "So,") waits to join the next, so no line is too short to
 * read or to translate; the person's own line never waits or joins, since a short yes is an answer to
 * someone (ADR 0951). At most `SHOWN` lines show, the newest last, each its last `MAX_CHARS`
 * characters cut at a word. A question is marked, and one that names the person is marked as theirs.
 * The transcript lives in memory only; what keeps it is the person's choice (`desk.eris.subtitles.keep`).
 */

/** How many lines show at once. */
export const SHOWN = 2;
/** The most characters a line shows: its newest words. */
export const MAX_CHARS = 90;
/** A final line of at most this many words joins the next. */
export const JOIN_WORDS = 2;
/** The most lines a session keeps in memory for its summary. */
export const MAX_KEPT = 2000;

/** One line as it shows. */
export interface SubtitleLine {
  /** The core's number for it. */
  n: number;
  /** The words as heard. */
  heard: string;
  /** The words in the desk's language, once they came; the heard ones where nothing is translated. */
  text?: string;
  /** Its final words came. */
  done: boolean;
  /** It asks something. */
  question: boolean;
  /** It asks something and names the person. */
  toYou: boolean;
  /** The person's own words, from the microphone. */
  mine?: true;
}

/** A line of the transcript: as heard, and as translated when it was. */
export interface Said {
  heard: string;
  text?: string;
  mine?: true;
}

export interface LinesOptions {
  /** Whether lines are translated: false where the others speak the desk's language. */
  translated: boolean;
  /** The person's names, to tell a question asked to them. */
  names?: readonly string[];
}

const QUESTION = /[?？؟]["'”’»」)\s]*$/u;
const SPACES = /\s+/u;

/** Whether `text` ends as a question does. */
export const isQuestion = (text: string): boolean => QUESTION.test(text.trim());

/** How many words `text` has: spaced words, or for text without spaces one per four characters. */
export function wordCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const spaced = trimmed.split(SPACES).length;
  return spaced > 1 ? spaced : Math.ceil([...trimmed].length / 4);
}

/** Whether `text` names one of `names`, as a word of its own where words are spaced. */
export function names(text: string, who: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return who.some((name) => {
    const n = name.trim().toLowerCase();
    if (n.length < 2) return false;
    if (!/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(n))
      return lower.includes(n);
    const at = new RegExp(`(^|[^\\p{L}])${literal(n)}($|[^\\p{L}])`, "u");
    return at.test(lower);
  });
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The names a person goes by, for `names`: each full name given (their endue ID's, one an older
 * first run kept, how Eris addresses them), then the first word of each, without repeats. A name of
 * one character names nobody: it would be found in every other word.
 */
export function personNames(given: readonly unknown[]): string[] {
  const full = given.map((name) => (typeof name === "string" ? name.trim() : ""));
  const first = full.map((name) => name.split(SPACES)[0] ?? "");
  return [...new Set([...full, ...first].filter((name) => [...name].length > 1))];
}

/** The newest `max` characters of `text`, cut at a word where it has words, after an ellipsis. */
export function tail(text: string, max = MAX_CHARS): string {
  const chars = [...text.trim()];
  if (chars.length <= max) return chars.join("");
  const rest = chars.slice(chars.length - (max - 1)).join("");
  const space = rest.search(SPACES);
  const cut = space >= 0 && space < rest.length / 2 ? rest.slice(space).trimStart() : rest;
  return `…${cut}`;
}

export class Lines {
  readonly #options: LinesOptions;
  readonly #lines = new Map<number, SubtitleLine>();
  /** A short final line waiting to join the next one. */
  #carry: SubtitleLine | undefined;
  #kept: Said[] = [];

  constructor(options: LinesOptions) {
    this.#options = options;
  }

  /**
   * Line `n`'s words so far, or with `final` its last words. Answers the line to translate once it
   * ended and holds enough words; nothing while it goes on or waits to join the next. `mine` is the
   * person's own.
   */
  heard(n: number, text: string, final: boolean, mine = false): SubtitleLine | undefined {
    const words = text.trim();
    const was = this.#lines.get(n);
    if (was?.done) return undefined;
    if (!words) {
      if (final) this.#lines.delete(n);
      return undefined;
    }
    const carry = mine ? undefined : this.#carry;
    const carried = final && carry && carry.n < n ? carry : undefined;
    const heard = carried ? `${carried.heard} ${words}` : words;
    const line = this.#line(n, heard, final, undefined, mine);
    this.#lines.set(n, line);
    if (!final) return undefined;
    if (carried) {
      this.#lines.delete(carried.n);
      this.#carry = undefined;
    }
    if (!mine && wordCount(heard) <= JOIN_WORDS && !line.question) {
      this.#carry = line;
      return undefined;
    }
    if (!this.#options.translated) this.#keep(line);
    this.#trim();
    return this.#options.translated ? line : undefined;
  }

  /** Line `n` in the desk's language. */
  translated(n: number, text: string): void {
    const line = this.#lines.get(n);
    const words = text.trim();
    if (!line || !words) return;
    const done = this.#line(n, line.heard, line.done, words, line.mine);
    this.#lines.set(n, done);
    this.#keep(done);
  }

  /** The lines that show now, oldest first, at most `SHOWN`, each cut to its newest words. */
  shown(after = -1): SubtitleLine[] {
    return [...this.#lines.values()]
      .filter((line) => line.n > after)
      .sort((a, b) => a.n - b.n)
      .slice(-SHOWN)
      .map((line) => ({
        ...line,
        heard: tail(line.heard),
        ...(line.text !== undefined ? { text: tail(line.text) } : {}),
      }));
  }

  /** Line `n`'s words as heard; empty once it is gone. */
  heardOf(n: number): string {
    return this.#lines.get(n)?.heard ?? "";
  }

  /** The newest line's number, or -1 before any. */
  newest(): number {
    return Math.max(-1, ...this.#lines.keys());
  }

  /** The session ended: a line still waiting to join is kept as it is. Answers it to translate. */
  end(): SubtitleLine | undefined {
    const carry = this.#carry;
    this.#carry = undefined;
    if (!carry) return undefined;
    if (!this.#options.translated) this.#keep(carry);
    return this.#options.translated ? carry : undefined;
  }

  /** Every line heard and ended, in order: for her summary, in memory. */
  transcript(): readonly Said[] {
    return this.#kept;
  }

  /** Forget everything heard. */
  forget(): void {
    this.#lines.clear();
    this.#carry = undefined;
    this.#kept = [];
  }

  #line(n: number, heard: string, done: boolean, translation?: string, mine = false): SubtitleLine {
    const text = translation ?? (this.#options.translated ? undefined : heard);
    const question = isQuestion(heard) || (text !== undefined && isQuestion(text));
    const who = this.#options.names ?? [];
    const named = names(heard, who) || (text !== undefined && names(text, who));
    return {
      n,
      heard,
      ...(text !== undefined ? { text } : {}),
      done,
      question,
      toYou: question && !mine && named,
      ...(mine ? { mine } : {}),
    };
  }

  #keep(line: SubtitleLine): void {
    const said: Said = {
      heard: line.heard,
      ...(line.text !== undefined ? { text: line.text } : {}),
      ...(line.mine ? { mine: true } : {}),
    };
    this.#kept.push(said);
    if (this.#kept.length > MAX_KEPT) this.#kept.splice(0, this.#kept.length - MAX_KEPT);
  }

  /** Only the lines that may still show or be translated stay in the map. */
  #trim(): void {
    const keys = [...this.#lines.keys()].sort((a, b) => a - b);
    for (const n of keys.slice(0, Math.max(0, keys.length - SHOWN * 4))) this.#lines.delete(n);
  }
}
