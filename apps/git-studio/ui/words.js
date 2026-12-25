// The window's words: the desk's `ctx.messages` held where the views draw (`t("graph.title")`), so no
// view has to be handed it. studio.js puts it here before anything is drawn. `lang` is for Intl.

import { caught, worded } from "@endue-ai/ui";

/** @typedef {import("@endue-ai/app-sdk").AppContext["messages"]} Messages */
/** @typedef {Record<string, string | number>} Params */

/** @type {Pick<Messages, "t" | "language"> | null} */
let current = null;

/** @param {Pick<Messages, "t" | "language">} messages */
export function useMessages(messages) {
  current = messages;
}

/** The text of a catalog id in the person's language; the id itself while there is no catalog. */
export const t = (
  /** @type {string} */ id,
  /** @type {Params | undefined} */ params = undefined,
) => (current ? current.t(id, params) : id);

/** The desk's language, for Intl. */
export const lang = () => current?.language() ?? "en";

/** `1,234`, in the desk's language. */
export const count = (/** @type {number} */ n) => new Intl.NumberFormat(lang()).format(n);

/**
 * An error the person reads: a code and its values, worded where it is shown (`error.<id>`). Its
 * message stays English, for the agent a command answers.
 */
export class Said extends Error {
  /**
   * @param {string | undefined} id The catalog id after `error.`; none for what git itself said.
   * @param {string} message
   * @param {Params} [params]
   * @param {unknown} [cause] The error it was made of, which says why.
   */
  constructor(id, message, params = {}, cause = undefined) {
    super(worded(message, cause, "en").message, { cause });
    this.name = "Said";
    this.id = id;
    this.params = params;
  }
}

/** An error in the person's language: its words when it has them, with why; else what it said. */
export function describe(/** @type {unknown} */ error) {
  const { id, params, cause } = /** @type {Partial<Said>} */ (error ?? {});
  if (typeof id === "string") return worded(t(`error.${id}`, params), cause, lang()).message;
  return error instanceof Error ? error.message : String(error);
}

/** What git or a provider needs first, or does not do: a warning, since nothing broke. */
const FIRST = new Set([
  "stagedMove",
  "reflogChanged",
  "headMoved",
  "requestChanged",
  "notOpen",
  "originSelected",
  "originChanged",
  "brainNone",
  "unsupported",
]);

/**
 * A failure as the desk's panel shows it, under what did not happen when the page knows it. The app's
 * own words come first, then why; what git or a provider wrote is the reason itself, and all of its
 * lines are in Details when the reason leaves some out.
 * @param {string | undefined} title @param {unknown} error
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function failure(title, error) {
  const said = /** @type {Partial<import("./run-errors.js").GitError>} */ (error ?? {});
  if (typeof said.id !== "string") {
    const log = said.outcome?.stderr?.trim() ?? "";
    const ran = said.params?.command ? t("error.command", said.params) : undefined;
    const panel = caught(error, title ?? ran);
    return log.includes("\n") ? { ...panel, details: log } : panel;
  }
  const tone = FIRST.has(said.id) ? { tone: /** @type {const} */ ("warning") } : {};
  if (title !== undefined) return { title, cause: describe(error), error: said.cause, ...tone };
  const text = t(`error.${said.id}`, said.params);
  return said.cause === undefined ? { text, ...tone } : caught(said.cause, text);
}

/** What the person has to do or choose first, on the status line. */
export const first = (
  /** @type {string} */ id,
  /** @type {Params | undefined} */ params = undefined,
) => /** @type {import("@endue-ai/ui").ErrorPanel} */ ({ text: t(id, params), tone: "warning" });

/**
 * One message as a paragraph whose values are drawn as `<code>`: `marked("branch.from", { start })` says
 * "From <code>a1b2c3d</code>." The sentence stays whole, so a language may put the values anywhere.
 * `plain` holds the values that are no code (`count`).
 * @param {string} id @param {Params} code @param {Params} [plain]
 */
export function marked(id, code, plain = {}) {
  const wrapped = Object.fromEntries(
    Object.entries(code).map(([name, value]) => [name, `\uE000${value}\uE001`]),
  );
  const p = document.createElement("p");
  t(id, { ...plain, ...wrapped })
    .split(/\uE000(.*?)\uE001/s)
    .forEach((part, i) => {
      if (i % 2 === 0) {
        if (part) p.append(document.createTextNode(part));
      } else {
        const el = document.createElement("code");
        el.textContent = part;
        p.append(el);
      }
    });
  return p;
}

const OPERATIONS = /** @type {const} */ ({
  merge: ["op.merge", "op.merging"],
  rebase: ["op.rebase", "op.rebasing"],
  "cherry-pick": ["op.cherryPick", "op.cherryPicking"],
  revert: ["op.revert", "op.reverting"],
});

/** `merge`, `cherry-pick`: the operation stopped half way, as a noun. */
export const operationName = (/** @type {keyof typeof OPERATIONS} */ op) => t(OPERATIONS[op][0]);

/** `Merging`, `Cherry-picking`. */
export const operationDoing = (/** @type {keyof typeof OPERATIONS} */ op) => t(OPERATIONS[op][1]);
