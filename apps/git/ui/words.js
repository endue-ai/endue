// What the person reads when something fails: a code and its values, worded where it is shown
// (`error.<id>` in the catalogs). The message stays English, for what an agent is answered.
import { caught, reported, worded } from "@endue-ai/ui";

/** @typedef {(id: string, params?: Record<string, string | number>) => string} Say */

export class Said extends Error {
  /**
   * @param {string | undefined} id The catalog id after `error.`; none for what git itself said.
   * @param {string} message
   * @param {Record<string, string | number>} [params]
   * @param {unknown} [cause] The error it was made of, which says why.
   */
  constructor(id, message, params = {}, cause = undefined) {
    super(worded(message, cause, "en").message, { cause });
    this.name = "Said";
    this.id = id;
    this.params = params;
  }
}

/** What did not work, where every other sentence is what git needs first or does not do. */
const FAILED = new Set(["tooMuchOutput", "tookLong", "noFolder", "savedGone"]);

/**
 * What the status line shows of an error: Git's own sentence, over why; or that a git command did not
 * finish, over what git said.
 * @param {unknown} error @param {Say} t @returns {import("@endue-ai/ui").Status}
 */
export function statusOf(error, t) {
  if (!(error instanceof Said)) return caught(error);
  const { id, params, cause, message } = error;
  if (id === undefined) return reported(message, t("error.command", params));
  const text = t(`error.${id}`, params);
  if (id === "cancelled") return text;
  if (cause !== undefined) return caught(cause, text);
  return FAILED.has(id) ? { text } : { text, tone: "warning" };
}
