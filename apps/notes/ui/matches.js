// Where a query matches in a note, a few thousandths of a second at a time: finding in a long note
// never holds up the next key. A match is whole characters: "하" is not found in "한", however the file
// writes its letters (one code for a syllable, or a Mac file name's one for each letter of it).

/**
 * @typedef {import("./vendor/editor/editor-component.mjs").EditorState} State
 * @typedef {import("./vendor/editor/editor-component.mjs").SearchQuery} SearchQuery
 * @typedef {(match: string, state: State, from: number, to: number) => boolean} Test
 * @typedef {{ from: number, to: number }} Match
 * @typedef {{ matches: Match[], more: boolean }} Found
 */

/** Matches counted, at most: past it there are "more". */
export const MOST = 10_000;
/** Characters looked through before the clock is read, and how long one go may take, in ms. */
const STRETCH = 20_000;
const SLICE = 8;

/** What belongs to the character before it: accents, a syllable's later letters, skin tones, joiners. */
const BELONGS = /^[\p{M}\p{EMod}\u1160-\u11ff\ud7b0-\ud7ff\u200d]/u;
const WORD_FIRST = /^[\p{L}\p{N}_]/u;
const WORD_LAST = /[\p{L}\p{N}\p{M}_]$/u;

const plain = (/** @type {string} */ text) => text.normalize("NFKD").toLowerCase();

/** @type {(search: string, wholeWord: boolean) => Test} */
const makeTest = (search, wholeWord) => {
  const wanted = plain(search);
  return (match, state, from, to) => {
    const after = state.sliceDoc(to, to + 2);
    if (plain(match) !== wanted || BELONGS.test(after)) return false;
    // The component looks no further than the text it is reading, which may begin inside a word.
    return !(
      wholeWord &&
      ((WORD_LAST.test(match) && WORD_FIRST.test(after)) ||
        (WORD_FIRST.test(match) && WORD_LAST.test(state.sliceDoc(from - 2, from))))
    );
  };
};

/** The last test made: the component takes two queries for one when they share theirs. */
let made = { search: "", wholeWord: false, test: makeTest("", false) };

/** @type {(search: string, wholeWord: boolean) => Test} */
export const wholeCharacters = (search, wholeWord) => {
  if (search !== made.search || wholeWord !== made.wholeWord)
    made = { search, wholeWord, test: makeTest(search, wholeWord) };
  return made.test;
};

/**
 * Look for `query` in all of `state`, and answer `done` once, now or later.
 * @param {State} state
 * @param {SearchQuery} query
 * @param {(found: Found) => void} done
 * @returns {() => void} stop looking
 */
export function findMatches(state, query, done) {
  const { length } = state.doc;
  // The text may write a letter with more codes than the query does, or with wider ones.
  const reach = query.search.normalize("NFKD").length * 2;
  /** @type {Match[]} */
  const matches = [];
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let later;
  let at = 0;
  const look = () => {
    const until = performance.now() + SLICE;
    while (at < length) {
      const end = Math.min(at + STRETCH, length);
      const cursor = query.getCursor(state, at, Math.min(end + reach, length));
      at = end;
      for (let next = cursor.next(); !next.done; next = cursor.next()) {
        const { from, to } = next.value;
        // The next stretch begins with it.
        if (from >= end) break;
        if (matches.length === MOST) return done({ matches, more: true });
        matches.push({ from, to });
        at = Math.max(end, to);
      }
      if (at < length && performance.now() > until) {
        later = setTimeout(look, 0);
        return;
      }
    }
    done({ matches, more: false });
  };
  look();
  return () => clearTimeout(later);
}

/** The place in the list of the first of `matches` that begins at `at` or after it, or -1. */
export function firstFrom(/** @type {Match[]} */ matches, /** @type {number} */ at) {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (/** @type {Match} */ (matches[middle]).from < at) low = middle + 1;
    else high = middle;
  }
  return low < matches.length ? low : -1;
}
