/**
 * How the talk line's list rates what the person typed against a name (ADR 0732): the palette's
 * own rule (`apps/palette/ui/match.js`), kept the same here so a word finds the same things in the
 * line as in the palette's window. The characters in order, each one starting a word or continuing
 * a run, with runs and word starts counting more and the whole query found in one piece counting
 * most. Where two match as well, the one that does by its own name comes first (`better`): `sett`
 * finds Settings before a command that only lists "settings" among its keywords.
 */

/** Where a word starts in a label: after a space or punctuation. */
const BOUNDARY = /[\s.\-_'’/:()[\]]/;
/** What a query found whole in the text adds: such matches rank above fragmented ones. */
export const CONTIGUOUS = 100;

/** Whether `q` stands in `t` in one piece, at the start of a word. */
function startsWord(t: string, q: string): boolean {
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1))
    if (i === 0 || BOUNDARY.test(t[i - 1] ?? "")) return true;
  return false;
}

/** How well `query` matches `text`; 0 is no match. */
export function score(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (q === "") return 1;
  const t = text.toLowerCase();
  let total = 0;
  let at = -1;
  let run = 0;
  for (const char of q) {
    if (char === " ") {
      run = 0;
      continue;
    }
    let next = -1;
    if (at >= 0 && t[at + 1] === char) next = at + 1;
    else {
      for (let i = at + 1; i < t.length; i++) {
        if (t[i] === char && (i === 0 || BOUNDARY.test(t[i - 1] ?? ""))) {
          next = i;
          break;
        }
      }
    }
    // The words in one piece at the start of a word are a match wherever that word stands:
    // `tips` in "Terminal tips", whose first letter the walk above spent on "Terminal".
    if (next === -1) return startsWord(t, q) ? CONTIGUOUS + 1 / (1 + t.length) : 0;
    run = next === at + 1 ? run + 1 : 0;
    const wordStart = next === 0 || BOUNDARY.test(t[next - 1] ?? "");
    total += 1 + run * 2 + (wordStart ? 3 : 0);
    at = next;
  }
  const first = t.indexOf(q[0] ?? "");
  const whole = t.includes(q) ? CONTIGUOUS : 0;
  return total + whole + (first === 0 ? 5 : 0) + 1 / (1 + t.length);
}

export interface Rating {
  score: number;
  /** The label's own score: between two that match as well, the one whose name does comes first. */
  label: number;
  /** The query stands whole in the label or in one of the other words. */
  whole: boolean;
  /** Orders first: whole beats a fragment, then a match in the label beats one in the rest. */
  tier: number;
}

/** How a thing matches: by its label (the words its row shows) or by its id and keywords alone. */
export function rate(query: string, label: string, others: readonly string[] = []): Rating {
  const shown = score(query, label);
  const best = Math.max(shown, ...others.map((text) => score(query, text)));
  const whole = best >= CONTIGUOUS;
  return { score: best, label: shown, whole, tier: (whole ? 2 : 0) + (shown > 0 ? 1 : 0) };
}

/** Rated rows, best first: by tier, by score, by the label's own score, then in their given order. */
export const better = (a: Rating & { index: number }, b: Rating & { index: number }): number =>
  b.tier - a.tier || b.score - a.score || b.label - a.label || a.index - b.index;
