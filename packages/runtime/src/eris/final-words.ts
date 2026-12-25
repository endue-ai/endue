/**
 * How the recogniser's final words compare with the words that stood when a spoken line closed
 * (ADR 0878). The final words mostly add punctuation and capitals; what counts is whether they
 * changed what was said. Each turn keeps its answer with its times (`latency.ts`), so how often the
 * final words change a line on this computer is known before a line may go on the words that stood.
 */

/** The final words said what stood (`same`), or changed it (`changed`). */
export type FinalWords = "same" | "changed";

/** `a` and `b` say the same words: case, punctuation and spacing aside. */
export function sameWords(a: string, b: string): boolean {
  return words(a) === words(b);
}

function words(text: string): string {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** How `final` compares with `stood`; a final with no words after words that stood changed it. */
export function finalOf(stood: string, final: string): FinalWords {
  return sameWords(stood, final) ? "same" : "changed";
}

/** How many of `runs` had final words come after the line closed, and how many changed it. */
export function finalsOf(runs: readonly { final?: FinalWords }[]): {
  lines: number;
  changed: number;
} {
  const known = runs.filter((run) => run.final !== undefined);
  return { lines: known.length, changed: known.filter((run) => run.final === "changed").length };
}
