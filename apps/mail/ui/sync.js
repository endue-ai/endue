// Keeping the screen and the index in step: a change the connector reports (data.changed) joins,
// updates or leaves the list and the reader, and a change the person makes (read, flagged, moved)
// shows at once, goes to the connector's command, and is undone when the connector refuses.
import { subjectOf } from "./format.js";
import { inMailbox, keyOf, MAILBOXES, mailboxOf, merged, messageOf, threadsOf } from "./model.js";
import { failure } from "./words.js";

/**
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {import("@endue-ai/bridge").MessageItem} MessageItem
 * @typedef {import("./state.js").State} State
 * @typedef {import("./model.js").Message} Message
 * @typedef {{
 *   state: State,
 *   actions: ReturnType<typeof import("./actions.js").createActions>,
 *   bridge: { onEvent(listener: (event: BridgeEvent) => void): unknown },
 *   say(what: import("./words.js").Told): void,
 *   t: import("./words.js").Say,
 *   changed(list: boolean, reader: boolean): void,
 *   counted(changes: Changes): void,
 *   batchMs: number,
 * }} Deps
 * `changed` redraws the list, the reader or both; `counted` hears every change, for the counts.
 * @typedef {Map<string, MessageItem | null>} Changes
 * Items by their key as they are now; null for one that left the index.
 */

const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) =>
  JSON.stringify(a) === JSON.stringify(b);

/** @param {Deps} deps */
export function createSync({ state, actions, bridge, say, t, changed, counted, batchMs }) {
  const mailbox = () => mailboxOf(state.mailboxId) ?? MAILBOXES[0];

  /**
   * Items changed: they join, leave or update the list and the reader, with one redraw of each. One
   * older than the pages loaded waits for its page.
   * @param {Changes} changes
   */
  const take = (changes) => {
    const filter = { text: state.search, account: state.account ?? undefined };
    const shown = new Set(state.messages.map((m) => m.key));
    const oldest = state.oldest === undefined ? -Infinity : Date.parse(state.oldest);
    /** @type {MessageItem[]} */
    const joined = [];
    const gone = new Set();
    for (const [key, item] of changes) {
      if (item && inMailbox(item, mailbox(), filter)) {
        if (shown.has(key) || Date.parse(item.receivedAt) >= oldest) joined.push(item);
      } else if (shown.has(key)) gone.add(key);
    }
    const list = joined.length > 0 || gone.size > 0;
    if (list) {
      const kept = state.messages.filter((m) => !gone.has(m.key));
      state.messages = merged(kept, joined);
      state.threads = threadsOf(state.messages);
    }
    let reader = false;
    const now = (/** @type {Message} */ m) => {
      const item = changes.get(m.key);
      if (item === undefined || same(item, m.item)) return m;
      reader = true;
      return item && messageOf(item);
    };
    if (state.open) state.open = now(state.open);
    state.earlier = state.earlier.flatMap((m) => now(m) ?? []);
    if (list || reader) changed(list, reader);
    counted(changes);
  };

  /** What the index reported and the screen does not show yet. @type {Changes} */
  let reported = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const changes = reported;
    reported = new Map();
    if (changes.size > 0) take(changes);
  };
  const report = (/** @type {string} */ key, /** @type {MessageItem | null} */ item) => {
    reported.set(key, item);
    timer ??= setTimeout(flush, batchMs);
  };

  /** A change the person makes: after what the index said before it, and at once. */
  const apply = (/** @type {Message} */ message, /** @type {MessageItem} */ item) => {
    flush();
    take(new Map([[message.key, item]]));
  };

  /**
   * Run a connector action on a message with the change already on screen; undo it when refused.
   * @param {Message} message
   * @param {MessageItem} after
   * @param {"flag" | "move"} action
   * @param {Record<string, unknown>} args
   * @param {() => string} done the sentence for the status line when it went
   * @param {boolean} [quiet] the page's own change (read on open): a refusal is not said
   */
  const change = async (message, after, action, args, done, quiet = false) => {
    const before = message.item;
    apply(message, after);
    try {
      const target = { instance: message.source.instance, id: message.id, ...args };
      await actions.run(message.source.connector, action, target, quiet);
      say(done);
    } catch (error) {
      apply(message, before);
      if (!quiet) say(() => failure(t, error));
      throw error;
    }
  };

  return {
    /** Mark a message read or unread, flagged or not. */
    setFlags: (
      /** @type {Message} */ message,
      /** @type {{ unread?: boolean, flagged?: boolean }} */ flags,
      quiet = false,
    ) => {
      const { item } = message;
      const raw = {
        ...(item.raw ?? {}),
        ...(flags.flagged === undefined ? {} : { flagged: flags.flagged }),
      };
      const after = {
        ...item,
        ...(flags.unread === undefined ? {} : { unread: flags.unread }),
        raw,
      };
      return change(message, after, "flag", flags, () => "", quiet);
    },

    /** Move a message to a mailbox role: archive, trash, inbox, junk. */
    moveTo: (/** @type {Message} */ message, /** @type {string} */ role) => {
      const { item } = message;
      const after = { ...item, raw: { ...(item.raw ?? {}), mailbox: role } };
      return change(message, after, "move", { mailbox: role }, () => t(`status.moved.${role}`));
    },

    /** Follow the index: new mail arrives, read and moved mail changes, deleted mail leaves. */
    follow: async () => {
      const known = new Set(state.messages.map((m) => m.key));
      bridge.onEvent((event) => {
        if (event.event !== "data.changed") return;
        for (const c of event.data.changes) {
          if (c.change === "removed") {
            const key = keyOf(c.source, c.id);
            known.delete(key);
            report(key, null);
            continue;
          }
          if (c.item.kind !== "message") continue;
          const message = messageOf(c.item);
          const fresh = !known.has(message.key);
          known.add(message.key);
          report(message.key, c.item);
          const recent = Date.parse(message.receivedAt) >= state.startedAt - 60_000;
          if (fresh && recent && message.unread && message.mailbox === "inbox" && state.conf.notify)
            void actions.notify(
              message.from.name ?? message.from.email ?? t("notify.newMail"),
              subjectOf(message, t),
            );
        }
      });
      await actions.subscribe({ kinds: ["message"] }).catch(() => undefined);
    },
  };
}
