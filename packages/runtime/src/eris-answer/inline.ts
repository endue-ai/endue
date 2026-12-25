/**
 * A part written inside her words (ADR 0891): a fence named `part` that holds a part as it stands
 * in a card's blocks, one object or a list of them. Her words are split into the runs she says and
 * the parts she shows. A fence still open, her answer still coming, is read as far as it has come:
 * `repairs` gives what the text holds so far, the most of it first, so a chart grows as she writes
 * its entries. Pure.
 */
const OPEN = /^\s*(```|~~~)\s*part\s*$/i;
const CLOSE = /^\s*(```|~~~)\s*$/;
/** A last line that may yet become a part's fence: it is held back, not shown as her words. */
const MAYBE = /^\s*(`{1,3}|~{1,3})\s*(p|pa|par|part)?\s*$/i;
/** How many ways of closing a text cut anywhere are tried, from the most of it down. */
const TRIES = 48;

/** A run of her words, or a part fence: its text, and whether it is still open. */
export type Run = { words: string } | { part: string; open: boolean };

/** Her words in order: what she says, and the fences of parts among it. */
export function splitSaid(said: string): Run[] {
  const lines = said.replace(/\r\n?/g, "\n").split("\n");
  const runs: Run[] = [];
  let words: string[] = [];
  const flush = () => {
    if (words.some((line) => line.trim())) runs.push({ words: words.join("\n") });
    words = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (!OPEN.test(line)) {
      // Another fence (code she shows) is her words, to its end: a part's name inside is not one.
      if (CLOSE.test(line) || /^\s*(```|~~~)/.test(line)) {
        words.push(line);
        for (i += 1; i < lines.length; i += 1) {
          words.push(lines[i] ?? "");
          if (CLOSE.test(lines[i] ?? "")) break;
        }
        continue;
      }
      words.push(line);
      continue;
    }
    flush();
    const body: string[] = [];
    let open = true;
    for (i += 1; i < lines.length; i += 1) {
      if (CLOSE.test(lines[i] ?? "")) {
        open = false;
        break;
      }
      body.push(lines[i] ?? "");
    }
    runs.push({ part: body.join("\n"), open });
  }
  // The start of a fence, not yet named, is not her words yet.
  if (words.length > 0 && MAYBE.test(words.at(-1) ?? "") && (words.at(-1) ?? "").trim())
    words.pop();
  flush();
  return runs;
}

/** Her words without the parts' fences, for a place that only reads them as text. */
export function withoutParts(said: string): string {
  return splitSaid(said)
    .flatMap((run) => ("words" in run ? [run.words] : []))
    .join("\n\n");
}

/**
 * What a JSON text cut anywhere holds so far, the most of it first: the text closed where it
 * stands (a word half said is kept, a number half written or a name with no value is not), then
 * closed after each earlier value in turn. Each is a value that parses; there may be none.
 */
export function* repairs(text: string): Generator<unknown> {
  const whole = text.trim();
  if (!whole) return;
  try {
    yield JSON.parse(whole);
    return;
  } catch {
    // Cut somewhere: close it below.
  }
  /** Places the text can be closed at, each with what closes it there. */
  const cuts: Array<{ at: number; close: string }> = [];
  const stack: string[] = [];
  const closers = () => [...stack].reverse().join("");
  let inString = false;
  let escaped = false;
  for (let i = 0; i < whole.length; i += 1) {
    const c = whole[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') {
        inString = false;
        cuts.push({ at: i + 1, close: closers() });
      }
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{" || c === "[") {
      stack.push(c === "{" ? "}" : "]");
      cuts.push({ at: i + 1, close: closers() });
    } else if (c === "}" || c === "]") {
      stack.pop();
      cuts.push({ at: i + 1, close: closers() });
    } else if (c === ",") cuts.push({ at: i, close: closers() });
  }
  const tried = new Set<string>();
  const attempt = function* (candidate: string): Generator<unknown> {
    if (tried.has(candidate)) return;
    tried.add(candidate);
    try {
      yield JSON.parse(candidate);
    } catch {
      // Not a value there: the next place.
    }
  };
  // A word half said closes as it stands (without a lone backslash at its end).
  if (inString) {
    const sound = escaped ? whole.slice(0, -1) : whole;
    yield* attempt(`${sound}"${closers()}`);
  }
  for (const cut of cuts.reverse().slice(0, TRIES))
    yield* attempt(whole.slice(0, cut.at) + cut.close);
}
