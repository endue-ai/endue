/**
 * Her sentences in pieces endue AI speaks at once. endue AI's `/speech` takes at most
 * `MAX_SPEECH_CHARS` and answers 400 to a longer sentence, the code it also answers for a language
 * it does not have (ADR 0874), so a longer one is cut before it is asked for, and the pieces play
 * in order. A cut goes where a clause ends (a comma, a semicolon, a colon or a dash; `、`, `，`,
 * `；`, `：`; a Korean or Japanese clause ending), else between words, else between characters,
 * never inside one. Her reply's first sentence, when it is long, is cut once more where a clause
 * ends (`firstPieces`), so her first sound waits for a shorter clip (ADR 0515).
 */

/**
 * The longest sentence endue AI speaks at once, counted as JavaScript counts a string's length.
 * It mirrors endue AI's own limit on `/speech`; the core refuses a longer one with the same number
 * (`MAX_SPEECH_CHARS` in `crates/desk-platform/src/voice.rs`).
 */
export const MAX_SPEECH_CHARS = 240;

/** Where a clause ends: the cut goes right after the match. Longer endings come first. */
const CLAUSE =
  /[,;:，、；：]|\s[-–—](?=\s)|(?:면서|는데|은데|지만|니까|으니|어서|아서|해서|므로|도록|거나|고|며)(?=\s)|けれど|ながら|ので|のに|けど|ても|でも|たら|れば|から/gu;

/** The last cut in `head` after `from`, of the places `found` gives; 0 when there is none. */
function last(found: Iterable<number>, from: number): number {
  let cut = 0;
  for (const at of found) if (at > from) cut = at;
  return cut;
}

/** Where each clause of `head` ends. */
function* clauses(head: string): Iterable<number> {
  for (const m of head.matchAll(CLAUSE)) yield m.index + m[0].length;
}

/** Where each word of `head` begins, as `lang` splits words; spaces where it cannot. */
function* words(head: string, lang: string): Iterable<number> {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    for (const s of new Intl.Segmenter(lang, { granularity: "word" }).segment(head)) yield s.index;
    return;
  }
  for (const m of head.matchAll(/\s/gu)) yield m.index;
}

/** Where to cut `text`, longer than `max`, so its first piece is at most `max` long. */
function cutAt(text: string, max: number, lang: string): number {
  const head = text.slice(0, max);
  const spaced = text.slice(0, max + 1);
  // A clause or word that ends in the last two thirds; failing that, any.
  const short = Math.floor(max / 3);
  const cut =
    last(clauses(head), short) ||
    last(words(spaced, lang), short) ||
    last(clauses(head), 0) ||
    last(words(spaced, lang), 0);
  if (cut > 0 && cut <= max) return cut;
  // Between characters: never between the two halves of one.
  const code = text.charCodeAt(max - 1);
  return code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
}

/**
 * The rest of a cut first sentence is at most this many times its first piece. Both are asked at
 * once, so the rest is ready before the first piece has played wherever endue AI makes speech at
 * least three times faster than it plays: no pause comes inside her first sentence.
 */
export const FIRST_REST_TIMES = 4;

/**
 * `text`, her reply's first sentence, cut once where a clause ends when it is longer than `max`
 * characters: at the last clause end within `max` that leaves `least` characters or more on each
 * side and a rest of at most `FIRST_REST_TIMES` the first piece. Whole where no clause ends there:
 * a cut between two words would break the sentence's tune.
 */
export function firstPieces(text: string, max: number, least: number): string[] {
  const all = text.trim();
  if (all.length <= max) return [all];
  let cut = 0;
  for (const at of clauses(all.slice(0, max))) {
    const rest = all.length - at;
    if (at >= least && rest >= least && rest <= FIRST_REST_TIMES * at) cut = at;
  }
  if (!cut) return [all];
  return [all.slice(0, cut).trim(), all.slice(cut).trim()];
}

/** `text` in pieces of at most `max` characters, cut where a clause or a word ends if it can. */
export function pieces(text: string, lang: string, max = MAX_SPEECH_CHARS): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const cut = cutAt(rest, max, lang);
    const piece = rest.slice(0, cut).trim();
    if (piece) out.push(piece);
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
