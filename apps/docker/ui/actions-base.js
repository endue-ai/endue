// What every group of actions shares: the objects they act on (Item), confirming what cannot be
// undone with a preview of what goes, finishing with a refresh and a sentence, finding the target
// (named, under the cursor or marked), and one docker call per marked object (DOCK-19).

import { bulkSaid, bulkSentence, runEach } from "./bulk.js";
import { faulty } from "./errors.js";
import { objectRef } from "./refs.js";
import { language, t } from "./words.js";

/**
 * @typedef {import("./settings.js").Settings} Settings
 * @typedef {import("./run.js").RunOptions} RunOptions
 * @typedef {import("./run.js").Outcome} Outcome
 * @typedef {{ kind: "container", id: string, name: string, state: string, project: string }
 *   | { kind: "image", id: string, ref: string, dangling: boolean, containers: number | null }
 *   | { kind: "volume", name: string }
 *   | { kind: "network", id: string, name: string, builtin: boolean }
 *   | { kind: "project", name: string, files: string[] }
 *   | { kind: "section", section: string }
 *   | { kind: "field", section: string, label: string }
 *   | { kind: "goto", list: string, query: string }
 *   | { kind: "entry", path: string, dir: boolean }} Item
 * @typedef {{ id: string, label: string, detail?: string }} PickItem
 * @typedef {{ line(stream: string, line: string): void,
 *   end(state: "done" | "failed", error?: string): void }} Job
 * @typedef {{
 *   docker(args: string[], options?: RunOptions): Promise<Outcome>,
 *   cancel(): void,
 *   settings(): Settings,
 *   selection(): Item | undefined,
 *   marked(): Item[],
 *   setMarks(items: Item[]): void,
 *   track(title: string, tracker: import("./pane.js").Tracker): Job,
 *   refresh(): Promise<void>,
 *   say(said: import("@endue-ai/ui").Status): void,
 *   pick(title: string, items: PickItem[], free?: boolean, placeholder?: string): Promise<string | undefined>,
 *   expect(id: string): void,
 *   cancelled(message: string): Error,
 * }} Deps
 * @typedef {Record<string, unknown>} Args
 * @typedef {{ ref: string, name: string, state: string, item?: Item }} Target
 */

/** "a, b and c", the first five and how many more, in the desk's language. */
export function names(/** @type {string[]} */ list) {
  const shown = list.slice(0, 5);
  const more = list.length - shown.length;
  if (more > 0) return t("act.names.more", { list: shown.join(t("act.names.sep")), count: more });
  const lang = language() === "en" ? "en-GB" : language();
  return new Intl.ListFormat(lang, { type: "conjunction" }).format(shown);
}

/** The parts every group of actions shares: confirming, finishing, and finding what to act on. */
export function basics(/** @type {Deps} */ deps) {
  /**
   * Ask before something that cannot be undone; `confirm: false` in the settings skips the ask.
   * `detail` says under the yes what it takes away. Keeping things as they are is the first row,
   * the one the palette selects, so Enter alone never takes anything away.
   */
  const confirm = async (
    /** @type {string} */ question,
    /** @type {string} */ yes,
    /** @type {string | undefined} */ detail = undefined,
  ) => {
    if (!deps.settings().confirm) return true;
    const answer = await deps.pick(question, [
      { id: "no", label: t("act.keep") },
      { id: "yes", label: yes, ...(detail ? { detail } : {}) },
    ]);
    return answer === "yes";
  };

  /** Ask, and end the command as cancelled on anything but yes. */
  const ensure = async (
    /** @type {string} */ question,
    /** @type {string} */ yes,
    /** @type {string | undefined} */ detail = undefined,
  ) => {
    if (!(await confirm(question, yes, detail))) throw deps.cancelled("Nothing was changed.");
  };

  /**
   * Finish: refresh, say `said` (the person's sentence) and answer with `words`, the English an
   * agent reads. Without `said` the one sentence serves both.
   */
  const done = async (/** @type {string} */ words, /** @type {string} */ said = words) => {
    // The change happened: a screen that fails to read again does not make it a failure.
    await deps.refresh().catch(() => {});
    deps.say(said);
    return words;
  };

  /**
   * The object a command is about: the one its args name, else the selection when it is of `kind`.
   * @template {Item["kind"]} K
   * @param {Args} args
   * @param {K} kind
   * @param {string} key The args key that names one.
   * @returns {Extract<Item, { kind: K }> | { kind: K, named: string }}
   */
  const target = (args, kind, key) => {
    const named = args[key];
    if (named !== undefined) return { kind, named: String(named) };
    const item = deps.selection();
    if (item?.kind === kind) return /** @type {Extract<Item, { kind: K }>} */ (item);
    throw faulty(`Select a ${kind}, or name one with ${key}.`, "selectKind", { kind, key });
  };

  /**
   * Many objects at once: the list `plural` names in the args, else what is marked (two or more).
   * @param {Args} args
   * @param {Item["kind"]} kind
   * @param {string} plural
   * @param {(item: any) => Target} of How a marked item reads.
   * @returns {Target[] | undefined}
   */
  const many = (args, kind, plural, of) => {
    const listed = args[plural];
    if (listed !== undefined) {
      if (!Array.isArray(listed) || listed.length === 0)
        throw faulty(`${plural} is a list of names.`, "listOfNames", { name: plural });
      return listed.map((named) => {
        const ref = objectRef(named, `The ${kind}`);
        return { ref, name: ref, state: "" };
      });
    }
    if (args[kind] !== undefined) return undefined;
    const marked = deps.marked().filter((item) => item.kind === kind);
    return marked.length > 1 ? marked.map(of) : undefined;
  };

  /**
   * Run one docker call per target, refresh once, say one sentence. The marks keep what failed.
   * An agent's list gets what was done and what failed; nothing done at all is a failure.
   * @param {Target[]} targets
   * @param {{ past: string, verb: string }} words
   * @param {string} noun
   * @param {(t: Target) => Promise<unknown>} fn
   * @param {boolean} answer Whether the command was given a list (and answers with data).
   */
  const bulk = async (targets, words, noun, fn, answer) => {
    const outcome = await runEach(targets, fn);
    const failures = outcome.failed.map((f) => ({
      name: f.item.name,
      message: f.message,
      ...(f.text ? { text: f.text } : {}),
    }));
    const sentence = bulkSentence(words, noun, outcome.done.length, failures);
    const said = bulkSaid(words, noun, outcome.done.length, failures);
    deps.setMarks(outcome.failed.flatMap((f) => (f.item.item ? [f.item.item] : [])));
    await deps.refresh().catch(() => {});
    deps.say(said);
    if (outcome.done.length === 0) throw Object.assign(new Error(sentence), { said });
    if (!answer) return sentence;
    return {
      done: outcome.done.map((t) => t.name),
      failed: outcome.failed.map((f) => ({ [noun]: f.item.ref, error: f.message })),
    };
  };

  return { confirm, ensure, done, target, many, bulk };
}
