// The window's words: the desk's `ctx.messages` held where the views draw (`t("graph.title")`), so no
// view has to be handed it. studio.js puts it here before anything is drawn. `lang` is for Intl.

/** @typedef {import("@endue-ai/app-sdk").AppContext["messages"]} Messages */
/** @typedef {Record<string, string | number>} Params */

/** @type {Pick<Messages, "t" | "language"> | null} */
let current = null;

/** @param {Pick<Messages, "t" | "language">} messages */
export function useMessages(messages) {
  current = messages;
}

/** The text of a catalog id in the person's language; the id itself while there is no catalog. */
export const t = (/** @type {string} */ id, /** @type {Params} */ params) =>
  current ? current.t(id, params) : id;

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
   */
  constructor(id, message, params = {}) {
    super(message);
    this.name = "Said";
    this.id = id;
    this.params = params;
  }
}

/** An error in the person's language: its words when it has them, else what it said. */
export function describe(/** @type {unknown} */ error) {
  const { id, params } = /** @type {Partial<Said>} */ (error ?? {});
  if (typeof id === "string") return t(`error.${id}`, params);
  return error instanceof Error ? error.message : String(error);
}

/**
 * One message whose values are drawn as `<code>`: `marked("branch.from", { start })` says
 * "From <code>a1b2c3d</code>." The sentence stays whole, so a language may put the values anywhere.
 * `plain` holds the values that are no code (`count`).
 * @param {string} id @param {Params} code @param {Params} [plain]
 */
export function marked(id, code, plain = {}) {
  const wrapped = Object.fromEntries(
    Object.entries(code).map(([name, value]) => [name, `\uE000${value}\uE001`]),
  );
  const span = document.createElement("span");
  t(id, { ...plain, ...wrapped })
    .split(/\uE000(.*?)\uE001/s)
    .forEach((part, i) => {
      if (i % 2 === 0) {
        if (part) span.append(document.createTextNode(part));
      } else {
        const el = document.createElement("code");
        el.textContent = part;
        span.append(el);
      }
    });
  return span;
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
