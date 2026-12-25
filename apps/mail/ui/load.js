// Filling the list from the desk's index: the first page of the mailbox on screen, or the next one. A
// page that could not be read is said where the person looks: in the list while it holds nothing, on
// the status line over the rows that stay.
import { MAILBOXES, mailboxOf, merged, queryFor, threadsOf } from "./model.js";
import { failure } from "./words.js";

/**
 * @typedef {import("@endue-ai/bridge").MessageItem} MessageItem
 * @typedef {{
 *   state: import("./state.js").State,
 *   query: ReturnType<typeof import("./actions.js").createActions>["query"],
 *   render(): void,
 *   say(what: import("./words.js").Told): void,
 *   t: import("./words.js").Say,
 * }} Deps
 */

/** @param {Deps} deps */
export function createLoad({ state: s, query, render, say, t }) {
  /** What the rows are of: the mailbox, the account and the words searched for. */
  let listed = "";

  const clear = () => {
    s.messages = [];
    s.cursor = undefined;
    s.oldest = undefined;
    s.threads = [];
  };

  /** The first page, or the next one with `more`; resolves whether it was read. */
  const load = async (more = false) => {
    const mailbox = mailboxOf(s.mailboxId) ?? MAILBOXES[0];
    if (!mailbox?.live) {
      clear();
      s.failed = null;
      render();
      return true;
    }
    const asked = JSON.stringify([s.mailboxId, s.account, s.search]);
    s.loading = true;
    render();
    try {
      const result = await query(
        queryFor(mailbox, {
          text: s.search,
          account: s.account ?? undefined,
          page: s.page,
          ...(more && s.cursor ? { cursor: s.cursor } : {}),
        }),
      );
      const items = /** @type {MessageItem[]} */ (result.items.filter((i) => i.kind === "message"));
      s.messages = merged(more ? s.messages : [], items);
      s.cursor = result.cursor;
      s.oldest = result.cursor ? items.at(-1)?.receivedAt : undefined;
      s.threads = threadsOf(s.messages);
      s.failed = null;
      listed = asked;
      say("");
      return true;
    } catch (error) {
      s.failed = error;
      // The rows of another mailbox, account or search are no answer to this one.
      if (listed !== asked) clear();
      const again = () => void load(more);
      say(s.threads.length === 0 ? "" : () => ({ ...failure(t, error), retry: again }));
      return false;
    } finally {
      s.loading = false;
      render();
    }
  };
  return load;
}
