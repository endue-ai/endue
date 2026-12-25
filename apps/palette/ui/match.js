// The palette's matching, without a DOM so vitest can test it: what the person typed against the
// commands (or the items a command asked to pick from), and the history that ranks them.

/** Where a word starts in a label: after a space or punctuation. */
const BOUNDARY = /[\s.\-_'’/:()[\]]/;
/** What a query found whole in the text adds: such matches rank above fragmented ones. */
export const CONTIGUOUS = 100;

/** Whether `q` stands in `t` in one piece, at the start of a word. */
function startsWord(t, q) {
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1))
    if (i === 0 || BOUNDARY.test(t[i - 1] ?? "")) return true;
  return false;
}

/**
 * How well `query` matches `text`: its characters in order, each one starting a word or continuing
 * a run (so "opf" finds "Open a file" and "theme" does not find "the open message"), with runs and
 * word starts counting more and the whole query found in one piece counting most. 0 is no match;
 * an empty query matches everything with 1.
 */
export function score(query, text) {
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

/**
 * How an entry matches: by its label (the words its row shows) or by its id and keywords alone, and
 * how well. `tier` orders first: holding the query whole beats a fragment, then the label beats the
 * rest, so `sett` finds Settings before the commands that only list "settings" among their keywords
 * and "New terminal" comes before a command whose keywords start with "terminal".
 * @param {string} query
 * @param {string} label
 * @param {string[]} others
 */
function rate(query, label, others) {
  const shown = score(query, label);
  const best = Math.max(shown, ...others.map((text) => score(query, text)));
  const whole = best >= CONTIGUOUS;
  return { score: best, whole, tier: (whole ? 2 : 0) + (shown > 0 ? 1 : 0) };
}

/** Rated rows, best first: by tier, then by score, then in their given order. */
const better = (a, b) => b.tier - a.tier || b.score - a.score || a.index - b.index;

/** The entries that match, rated; once something holds the query whole, fragments are left out. */
function matches(query, entries) {
  const all = entries
    .map((entry, index) => ({
      entry,
      index,
      ...rate(query, entry.label ?? entry.title ?? "", [entry.id ?? "", ...(entry.keywords ?? [])]),
    }))
    .filter((row) => row.score > 0);
  return all.some((row) => row.whole) ? all.filter((row) => row.whole) : all;
}

/**
 * Entries that match `query`, best first. With an empty query, recently used entries (in `history`
 * order) come first, then the rest in their given order. Once something holds the query whole,
 * fragmented matches are left out.
 */
export function filter(query, entries, history = []) {
  const recent = new Map(history.map((id, index) => [id, index]));
  const scored = matches(query, entries);
  const empty = query.trim() === "";
  scored.sort((a, b) => {
    if (empty) {
      const ra = recent.get(a.entry.id) ?? Number.POSITIVE_INFINITY;
      const rb = recent.get(b.entry.id) ?? Number.POSITIVE_INFINITY;
      if (ra !== rb) return ra - rb;
      return a.index - b.index;
    }
    return better(a, b);
  });
  return scored.map((row) => row.entry);
}

/** The sections of the first list, in order, as the ids of their words. */
export const SECTIONS = {
  recent: "section.recent",
  apps: "section.apps",
  commands: "section.commands",
};

/**
 * The palette's own list: the commands and the apps' hits (an app, or data an app published,
 * as searchEntry makes them) in one order. Nothing typed: what the person ran or opened last
 * (`history`), then the apps, then the commands, each entry marked with its section; published
 * data waits for a query. Typed: as `filter` rates them, a hit by its title (its label) or an app
 * by its id too, and a hit ahead of a command that matches as well; a hit the index found in its
 * description or text alone follows the matches, in the index's order.
 */
export function rank(query, commands, hits, history = []) {
  if (query.trim() === "") {
    const recent = new Map(history.map((id, index) => [id, index]));
    const apps = hits.filter((entry) => entry.hit?.kind === "app");
    const used = [...apps, ...commands]
      .filter((entry) => recent.has(entry.id))
      .sort((a, b) => (recent.get(a.id) ?? 0) - (recent.get(b.id) ?? 0));
    const rest = (entries, section) =>
      entries.filter((entry) => !recent.has(entry.id)).map((entry) => ({ ...entry, section }));
    return [
      ...used.map((entry) => ({ ...entry, section: SECTIONS.recent })),
      ...rest(apps, SECTIONS.apps),
      ...rest(commands, SECTIONS.commands),
    ];
  }
  const found = hits.map((entry, index) => ({
    entry,
    index,
    ...rate(query, entry.label ?? "", entry.hit?.kind === "app" ? [entry.hit.app ?? ""] : []),
  }));
  const listed = matches(query, commands).map((row) => ({
    ...row,
    index: hits.length + row.index,
  }));
  return [...found, ...listed].sort(better).map((row) => row.entry);
}

/** Whether the palette can run a command as it is, asking nothing: its argsSchema requires none. */
export function runnable(command) {
  const required = command.argsSchema?.required;
  return !Array.isArray(required) || required.length === 0;
}

/** Types a person cannot type in the palette's input: a list or a structure of args. */
const UNASKABLE = new Set(["array", "object"]);

/**
 * Whether the palette can ask for every arg a command requires: none of them is a list or an
 * object, which only an agent or a key with its args can give.
 */
export function askable(command) {
  const required = command.argsSchema?.required;
  if (!Array.isArray(required)) return true;
  const props = command.argsSchema?.properties ?? {};
  return required.every((name) => {
    const type = props?.[name]?.type;
    const types = Array.isArray(type) ? type : [type];
    return !types.some((t) => UNASKABLE.has(t));
  });
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * The registry's commands (cmd.list) as the palette lists them: A to Z by title, numbers by value,
 * whatever order the apps registered them in; with their keys (desk.keys.list); without `hidden`.
 * One that needs args keeps its argsSchema: choosing it asks for them (args.js); one whose args
 * cannot be typed (a list, an object) is left out.
 */
export function commandEntries(commands, bindings, hidden) {
  return commands
    .filter((command) => !hidden.has(command.id) && askable(command))
    .map((command) => ({
      id: command.id,
      provider: command.provider,
      label: command.title,
      keywords: command.keywords ?? [],
      keys: bindings.filter((b) => b.command === command.id).map((b) => b.key),
      ...(command.argsSchema ? { argsSchema: command.argsSchema } : {}),
    }))
    .sort((a, b) => collator.compare(a.label, b.label) || (a.id < b.id ? -1 : 1));
}

/** The history with `id` moved to the front, at most `max` long. */
export function remember(history, id, max) {
  return [id, ...history.filter((other) => other !== id)].slice(0, Math.max(0, max));
}

/** The palette's own commands, and the talk line's that stand for them: never offered. */
export const OWN = new Set([
  "desk.palette.open",
  "desk.palette.pick",
  "desk.palette.cancel",
  "desk.palette.items",
  "desk.palette.providers",
  "desk.shell.find",
  "desk.shell.pick",
]);
