// The Conversations tab (#1156, ADR 0575): every conversation with Eris the core keeps (ADR 0506),
// newest first and titled from its first line, a search over them, and one opened with its lines:
// Continue makes it the one her next line goes on in, wherever it is said (by voice, the hold
// shortcut, the talk line), Export writes it where the person picks, Delete asks first. There is no
// field here to talk to her in. It reads the store again when it shows and after each act.
import { caught, failureKind, showStatus } from "@endue-ai/ui";
import { lineArticle } from "./lines.js";
import { mountRetention } from "./retention.js";
import { language, t } from "./say.js";
import { conversationsOf } from "./store.js";

/** How long the search waits for the typing to pause, in ms. */
const SEARCH_WAIT = 150;

/** @typedef {import("@endue-ai/bridge").BrainConversation} Conversation */

/**
 * @param {{
 *   doc: Document,
 *   bridge: { call: (method: string, params: any) => Promise<any> },
 *   commands: { run(id: string, args?: unknown): Promise<unknown> },
 *   settings: import("./retention.js").Settings,
 *   now?: () => number,
 * }} deps
 */
export function mountConversations({ doc, bridge, commands, settings, now = () => Date.now() }) {
  const store = conversationsOf(bridge);
  const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const button = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (el(id));
  const panel = el("conversations");
  const browse = el("browse");
  const list = el("list");
  const found = el("found");
  const find = /** @type {HTMLInputElement} */ (el("find"));
  const more = button("more");
  const opened = el("opened");
  const lines = el("lines");
  const status = el("opened-status");
  const confirm = el("confirm");
  const menu = el("export-menu");
  const exporter = button("export");
  const retention = mountRetention({ doc, settings, commands, store, now });
  let query = "";
  /** @type {number | undefined} */
  let next;
  /** The conversation open, and what the core said of it. */
  /** @type {Conversation | undefined} */
  let shown;
  // Each read counts, so an answer to an older one never replaces a newer one's.
  let listing = 0;
  let opening = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let typing;

  const when = (/** @type {string} */ at) => {
    const date = new Date(at);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(language(), { dateStyle: "medium", timeStyle: "short" }).format(
      date,
    );
  };
  const titleOf = (/** @type {Conversation} */ c) => c.title || t("conversations.untitled");

  const row = (/** @type {Conversation} */ c) => {
    const item = doc.createElement("li");
    item.className = "desk-list-row";
    item.dataset.conversation = c.conversationId;
    if (c.current) item.setAttribute("aria-current", "true");
    const open = doc.createElement("button");
    open.type = "button";
    open.className = "desk-row conversation-open";
    const text = doc.createElement("span");
    text.className = "desk-list-text";
    const title = doc.createElement("span");
    title.className = "desk-list-title";
    title.textContent = titleOf(c);
    const desc = doc.createElement("span");
    desc.className = "desk-list-desc";
    desc.textContent = c.match ?? when(c.updatedAt);
    text.append(title, desc);
    open.append(text);
    if (c.current) {
      const mark = doc.createElement("span");
      mark.className = "desk-list-meta";
      mark.textContent = t("conversations.currentMark");
      open.append(mark);
    }
    open.addEventListener("click", () => void openOne(c.conversationId));
    item.append(open);
    return item;
  };

  /** Read the list again (prune first), or its next page with `older`. */
  async function load(older = false) {
    const mine = ++listing;
    if (!older) await retention.prune();
    try {
      const page = await store.list({ query, offset: older ? next : 0 });
      if (mine !== listing) return;
      if (!older) list.replaceChildren();
      list.append(...page.conversations.map(row));
      next = page.next;
      more.hidden = next === undefined;
      const none = query ? t("conversations.noMatch", { query }) : t("conversations.none");
      showStatus(found, list.childElementCount ? "" : none);
    } catch (error) {
      if (mine !== listing) return;
      const failed = caught(error, t("conversations.failed"));
      showStatus(found, { ...failed, retry: () => void load(older) });
    }
  }

  const browsing = () => {
    opened.hidden = true;
    browse.hidden = false;
    confirm.hidden = true;
    shut();
  };

  /** Open conversation `id` with its lines; false when the core has no such conversation. */
  async function openOne(/** @type {string} */ id) {
    const mine = ++opening;
    let got;
    try {
      got = await store.get(id);
    } catch (error) {
      if (mine !== opening) return false;
      const gone = failureKind(error) === "notFound";
      showStatus(
        found,
        gone ? t("conversations.gone") : caught(error, t("conversations.failedAction")),
      );
      return false;
    }
    if (mine !== opening) return false;
    shown = got.conversation;
    el("opened-title").textContent = titleOf(got.conversation);
    lines.replaceChildren(...(got.lines ?? []).map((line) => lineArticle(doc, line)));
    showStatus(status, got.conversation.current ? t("conversations.isCurrent") : "");
    button("resume").disabled = got.conversation.current === true;
    confirm.hidden = true;
    shut();
    browse.hidden = true;
    opened.hidden = false;
    button("back").focus();
    return true;
  }

  /** Run `act` on the open conversation; a failure is said in its words. */
  const acting = async (/** @type {(c: Conversation) => Promise<void>} */ act) => {
    if (!shown) return;
    try {
      await act(shown);
    } catch (error) {
      showStatus(status, caught(error, t("conversations.failedAction")));
    }
  };

  const shut = () => {
    menu.hidden = true;
    exporter.setAttribute("aria-expanded", "false");
  };

  find.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      query = find.value.trim();
      void load();
    }, SEARCH_WAIT);
  });
  more.addEventListener("click", () => void load(true));
  button("new").addEventListener("click", async () => {
    try {
      await store.fresh();
      await load();
      showStatus(found, t("conversations.started"));
    } catch (error) {
      showStatus(found, caught(error, t("conversations.failedAction")));
    }
  });
  button("back").addEventListener("click", () => {
    browsing();
    void load();
  });
  button("resume").addEventListener("click", () =>
    acting(async (c) => {
      await store.resume(c.conversationId);
      shown = { ...c, current: true };
      button("resume").disabled = true;
      showStatus(status, t("conversations.resumed"));
    }),
  );
  exporter.addEventListener("click", () => {
    const open = menu.hidden;
    menu.hidden = !open;
    exporter.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("button")?.focus();
  });
  for (const pick of menu.querySelectorAll("button[data-format]"))
    pick.addEventListener("click", () =>
      acting(async (c) => {
        shut();
        const format =
          /** @type {HTMLElement} */ (pick).dataset.format === "json" ? "json" : "markdown";
        showStatus(status, "");
        let path;
        try {
          path = await store.exportTo(c.conversationId, format, t("conversations.exportTitle"));
        } catch (error) {
          showStatus(status, caught(error, t("conversations.exportFailed")));
          return;
        }
        if (path) showStatus(status, t("conversations.exported", { path }));
      }),
    );
  button("delete").addEventListener("click", () => {
    if (!shown) return;
    el("confirm-text").textContent = t("conversations.deleteAsk", { title: titleOf(shown) });
    confirm.hidden = false;
    button("confirm-keep").focus();
  });
  button("confirm-keep").addEventListener("click", () => {
    confirm.hidden = true;
    button("delete").focus();
  });
  button("confirm-delete").addEventListener("click", () =>
    acting(async (c) => {
      await store.remove(c.conversationId);
      shown = undefined;
      browsing();
      await load();
      found.textContent = t("conversations.deleted");
      find.focus();
    }),
  );
  opened.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (!menu.hidden) {
      shut();
      exporter.focus();
    } else if (!confirm.hidden) confirm.hidden = true;
    else button("back").click();
  });
  // Back in sight, the window reads the store again: Eris may have talked meanwhile.
  doc.addEventListener("visibilitychange", () => {
    if (!doc.hidden && !panel.hidden) void refresh();
  });

  async function refresh() {
    if (shown && !opened.hidden) await openOne(shown.conversationId);
    await load();
  }

  return {
    /**
     * The tab shows: the list, read again, or the conversation named (an id, or `current`: the one
     * brain.say goes on in).
     * @param {{ conversation?: unknown }} [args]
     */
    async show(args) {
      const wanted = typeof args?.conversation === "string" ? args.conversation : undefined;
      if (!wanted) return refresh();
      const id =
        wanted === "current"
          ? (await store.current().catch(() => null))?.conversation.conversationId
          : wanted;
      await load();
      if (!id || !(await openOne(id))) browsing();
    },
    /** The desk's language changed: words and dates again. */
    words() {
      retention.words();
      void refresh();
    },
  };
}
