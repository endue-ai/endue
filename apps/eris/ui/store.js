// The conversations with Eris as the core keeps them (brain.conversations.*, ADR 0506): the one
// history both of her faces read (ADR 0575). The app keeps none of its own.

export const CONVERSE = { permission: "brain:converse" };
/** How many pages are read to find the current conversation, or to prune: 50 a page. */
const PAGES = 40;
const DAY = 86_400_000;

/**
 * @typedef {import("@endue-ai/bridge").BrainConversation} Conversation
 * @typedef {import("@endue-ai/bridge").BrainConversationLine} Line
 * @typedef {{ call: (method: string, params: any) => Promise<any> }} Bridge
 */

/** @param {Bridge} bridge */
export function conversationsOf(bridge) {
  const call = (/** @type {string} */ method, /** @type {Record<string, unknown>} */ params = {}) =>
    bridge.call(method, { ...params, scope: CONVERSE });
  /** @param {{ query?: string, offset?: number }} [page] @returns {Promise<{ conversations: Conversation[], next?: number }>} */
  const list = ({ query, offset } = {}) =>
    call("brain.conversations.list", {
      ...(query ? { query } : {}),
      ...(offset ? { offset } : {}),
    });
  /** Every conversation, page after page, newest first, until `stop` says so. */
  const each = async (/** @type {(c: Conversation) => boolean | void} */ stop) => {
    let offset = 0;
    for (let page = 0; page < PAGES; page++) {
      const found = await list({ offset });
      for (const conversation of found.conversations) if (stop(conversation)) return;
      if (found.next === undefined) return;
      offset = found.next;
    }
  };
  return {
    list,
    /** @param {string} id @returns {Promise<{ conversation: Conversation, lines: Line[] }>} */
    get: (id) => call("brain.conversations.get", { conversationId: id }),
    /** The conversation brain.say goes on in, with its lines; null when there is none. */
    async current() {
      /** @type {Conversation | undefined} */
      let current;
      await each((c) => {
        if (c.current) current = c;
        return c.current === true;
      });
      if (!current) return null;
      return call("brain.conversations.get", { conversationId: current.conversationId });
    },
    /** @param {string} id */
    resume: (id) => call("brain.conversations.resume", { conversationId: id }),
    fresh: () => call("brain.conversations.new"),
    /** @param {string} id */
    remove: (id) => call("brain.conversations.delete", { conversationId: id }),
    /**
     * Write conversation `id` as Markdown or JSON where the person picks: the path, or undefined
     * when they cancelled. dialog.save grants that one file (ADR 0260).
     * @param {string} id @param {"markdown" | "json"} format @param {string} title
     */
    async exportTo(id, format, title) {
      const { text, fileName } = await call("brain.conversations.export", {
        conversationId: id,
        format,
      });
      const json = format === "json";
      const chosen = await bridge.call("dialog.save", {
        title,
        suggestedName: fileName,
        filters: [{ name: json ? "JSON" : "Markdown", extensions: [json ? "json" : "md"] }],
      });
      if (chosen.cancelled || !chosen.path) return undefined;
      const scope = { permission: "fs:write", paths: [chosen.path] };
      await bridge.call("fs.write", { path: chosen.path, content: text, encoding: "utf8", scope });
      return /** @type {string} */ (chosen.path);
    },
    /**
     * Delete what was last changed more than `days` days before `now` (0 keeps everything): the
     * person's choice in Settings › Apps, which stays in the runtime, not the core (ADR 0575).
     * @returns {Promise<string[]>} the ids deleted
     */
    async prune(/** @type {number} */ days, /** @type {number} */ now) {
      if (!(days > 0)) return [];
      const cutoff = now - days * DAY;
      /** @type {string[]} */
      const old = [];
      await each((c) => {
        if (Date.parse(c.updatedAt) < cutoff) old.push(c.conversationId);
      });
      for (const id of old) await call("brain.conversations.delete", { conversationId: id });
      return old;
    },
  };
}

/** The palette documents the app once published of its own exchanges go (ADR 0575). */
export async function clearOwnSearch(/** @type {Bridge} */ bridge) {
  await bridge.call("search.replace", { documents: [] });
}
