// The mail app without its DOM: the mailboxes, the page of threads on screen, the message that
// is open, and the flow between them. Messages come from the desk's index (actions.js: data.query
// with one ask on a refusal, data.subscribe for changes, sync.js); acting on one runs the
// connector's command; writing is writing.js; the commands are commands.js. It talks only to
// ctx.bridge, ctx.commands, ctx.settings, ctx.surface and a view, so the SDK's test host runs it.

import { createActions } from "./actions.js";
import { answerAgents } from "./agent.js";
import { registerCommands } from "./commands.js";
import { blank, NO_ACCOUNT } from "./compose.js";
import { createLater } from "./later.js";
import { latestOf, latestQuery } from "./latest.js";
import {
  MAILBOXES,
  mailboxOf,
  merged,
  messageOf,
  move,
  queryFor,
  sourceKey,
  threadQuery,
  threadsOf,
} from "./model.js";
import { emptyText, navOf, readerOf, rowsOf } from "./present.js";
import { addressList, asArgs, asString, DEFAULTS, initialState } from "./state.js";
import { createSync } from "./sync.js";
import { createUnread } from "./unread.js";
import { createWriting } from "./writing.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").MessageItem} MessageItem
 * @typedef {import("./model.js").Message} Message
 * @typedef {import("./compose.js").Draft} Draft
 * @typedef {import("./present.js").Row} Row
 * @typedef {import("./present.js").Nav} Nav
 * @typedef {import("./present.js").ReaderModel} ReaderModel
 * @typedef {{
 *   nav(nav: Nav): void,
 *   list(rows: Row[], selected: string | null, state: { more: boolean, loading: boolean, empty: string, failed?: string | null }): void,
 *   reader(model: ReaderModel | null): void,
 *   composer(draft: Draft | null, problems: string[]): void,
 *   status(text: string): void,
 *   focus(where: "list" | "reader" | "composer"): void,
 * }} View
 */

const VIEW_KEY = "view";
const DRAFTS_KEY = "drafts";
const ANSWERS_KEY = "answers";

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "settings" | "surface">} ctx
 * @param {View} view
 * @param {{ now?: () => number, recountMs?: number, batchMs?: number }} [options]
 */
export function createMail({ bridge, commands, settings, surface }, view, options = {}) {
  const now = options.now ?? (() => Date.now());
  const s = initialState(now());
  const actions = createActions({ bridge, commands });
  let said = "";

  const say = (/** @type {string} */ text) => {
    if (text === said) return;
    said = text;
    view.status(text);
  };
  const store = (/** @type {string} */ key, /** @type {unknown} */ value) =>
    bridge.call("store.set", { key, value }).catch(() => {});
  /** All the drafts are one value, so together they can outgrow the store; the screen still has them. */
  const saveDrafts = () =>
    bridge
      .call("store.set", { key: DRAFTS_KEY, value: s.drafts })
      .catch((error) => say(`Your drafts are not saved: ${error.message ?? error}.`));
  const place = createLater((value) => store(VIEW_KEY, value));
  const savePlace = () =>
    place.set({ mailbox: s.mailboxId, account: s.account, selected: s.selected });
  const mailbox = () => mailboxOf(s.mailboxId) ?? MAILBOXES[0];

  const nav = () => view.nav(navOf(s));
  const render = () => {
    const rows = rowsOf(s);
    if (s.selected !== null && !rows.some((row) => row.id === s.selected)) s.selected = null;
    view.list(rows, s.selected, {
      more: s.cursor !== undefined,
      loading: s.loading,
      failed: s.failed,
      empty: emptyText(s),
    });
  };
  const showReader = () => view.reader(readerOf(s, now));

  /** Fill the mailbox from the index: the first page, or the next one with `more`. */
  const load = async (more = false) => {
    if (!mailbox().live) {
      s.messages = [];
      s.cursor = undefined;
      s.oldest = undefined;
      s.threads = [];
      s.failed = null;
      render();
      return true;
    }
    s.loading = true;
    render();
    try {
      const query = queryFor(mailbox(), {
        text: s.search,
        account: s.account ?? undefined,
        page: s.page,
        ...(more && s.cursor ? { cursor: s.cursor } : {}),
      });
      const result = await actions.query(query);
      const items = /** @type {MessageItem[]} */ (result.items.filter((i) => i.kind === "message"));
      s.messages = merged(more ? s.messages : [], items);
      s.cursor = result.cursor;
      s.oldest = result.cursor ? items.at(-1)?.receivedAt : undefined;
      s.threads = threadsOf(s.messages);
      s.failed = null;
      say("");
      return true;
    } catch (error) {
      s.failed = error instanceof Error ? error.message : String(error);
      say(s.failed);
      return false;
    } finally {
      s.loading = false;
      render();
    }
  };

  const unread = createUnread({
    state: s,
    query: actions.query,
    changed: nav,
    delayMs: options.recountMs ?? 250,
  });
  const sync = createSync({
    state: s,
    actions,
    bridge,
    say,
    changed: (list, reader) => {
      if (list) render();
      if (reader) showReader();
    },
    counted: unread.take,
    batchMs: options.batchMs ?? 80,
  });

  /** Show one message: the thread's earlier messages, the connector's actions, the invitation. */
  const show = async (/** @type {Message} */ message) => {
    s.open = message;
    s.earlier = s.messages.filter((m) => m.thread === message.thread && m.key !== message.key);
    s.available = [];
    showReader();
    const [available, rest] = await Promise.all([
      actions.available(message.source.connector).catch(() => []),
      actions
        .query(threadQuery(message.thread, sourceKey(message.source)))
        .then((r) => /** @type {MessageItem[]} */ (r.items.filter((i) => i.kind === "message")))
        .catch(() => []),
    ]);
    if (s.open?.key !== message.key) return;
    s.available = available;
    s.earlier = merged(s.earlier, rest).filter((m) => m.key !== message.key);
    showReader();
    if (message.unread && s.conf.markRead === "open")
      await sync.setFlags(message, { unread: false }).catch(() => {});
  };

  const select = (/** @type {string | null} */ id) => {
    s.selected = id;
    render();
    savePlace();
  };
  /** Enter or a click: a thread opens its latest message, a draft opens in the composer. */
  const activate = async (/** @type {string} */ id) => {
    if (id.startsWith("draft:")) {
      writing.openDraft(id.slice("draft:".length));
      view.focus("composer");
      return;
    }
    const thread = s.threads.find((t) => t.id === id);
    if (!thread) return;
    await show(thread.latest);
    view.focus("reader");
  };
  /** A key pressed on the list; resolves whether the list used it. */
  const key = async (/** @type {string} */ name) => {
    if (name === "Enter") {
      if (s.selected !== null) await activate(s.selected);
      return s.selected !== null;
    }
    const next = move(
      rowsOf(s).map((r) => ({ id: r.id })),
      s.selected,
      name,
    );
    if (next === undefined) return false;
    select(next);
    return true;
  };

  const setMailbox = async (/** @type {string} */ id) => {
    const box = mailboxOf(id);
    if (!box) throw new Error(`${id} is not a mailbox.`);
    s.mailboxId = box.id;
    s.selected = null;
    nav();
    savePlace();
    void place.flush();
    await load();
    return s.mailboxId;
  };
  const setAccount = async (/** @type {string | null} */ account) => {
    if (account !== null && !s.accounts.includes(account))
      throw new Error(`${account} is not a connected account.`);
    s.account = account;
    nav();
    savePlace();
    void place.flush();
    await Promise.all([load(), unread.count()]);
  };
  const setSearch = async (/** @type {string} */ text) => {
    s.search = text.trim();
    nav();
    await load();
    return s.search;
  };
  const refresh = async () => {
    [s.accounts, s.installed] = await Promise.all([actions.accounts(), actions.installed()]);
    nav();
    await Promise.all([load(), unread.count()]);
    if (s.open) await show(s.open);
    if (s.accounts.length === 0) say(NO_ACCOUNT);
  };
  /** The message a command names (`{ source, id }`, from an agent), or the open one. */
  const named = async (/** @type {Record<string, unknown>} */ a) => {
    const source = /** @type {{ connector?: unknown, instance?: unknown }} */ (a.source ?? {});
    const id = asString(a.id);
    if (!id || typeof source.connector !== "string" || typeof source.instance !== "string") {
      if (!s.open) throw new Error("Open a message first.");
      return s.open;
    }
    const key = `${source.connector}/${source.instance}#${id}`;
    const here =
      s.messages.find((m) => m.key === key) ?? (s.open?.key === key ? s.open : undefined);
    if (here) return here;
    const item = await actions.get({ connector: source.connector, instance: source.instance }, id);
    if (item?.kind !== "message") throw new Error(`There is no message ${id}.`);
    return messageOf(item);
  };

  const writing = createWriting({
    actions,
    view,
    say,
    conf: () => ({ signature: s.conf.signature, addresses: s.conf.addresses }),
    current: () => s.open,
    account: () => s.account ?? s.accounts[0],
    drafts: {
      all: () => s.drafts,
      put: (draft) => {
        s.drafts = [...s.drafts.filter((d) => d.id !== draft.id), draft];
        void saveDrafts();
      },
      remove: (id) => {
        s.drafts = s.drafts.filter((d) => d.id !== id);
        void saveDrafts();
      },
    },
    answers: {
      get: (k) => s.answers[k],
      set: (k, answer) => {
        s.answers = { ...s.answers, [k]: answer };
        void store(ANSWERS_KEY, s.answers);
      },
    },
    changed: () => {
      nav();
      render();
      showReader();
    },
    now,
  });

  const { command, answer } = registerCommands({
    commands,
    surface,
    view,
    say,
    writing,
    app: {
      mailboxId: () => s.mailboxId,
      search: () => s.search,
      open: () => s.open,
      show,
      named,
      setMailbox,
      setSearch,
      refresh,
      pick: actions.pick,
      setFlags: sync.setFlags,
      moveTo: sync.moveTo,
      latest: async (args) => {
        const { box, query } = latestQuery(args);
        const result = await actions.query(query);
        const items = /** @type {MessageItem[]} */ (
          result.items.filter((i) => i.kind === "message")
        );
        return latestOf(box, items);
      },
    },
  });

  answerAgents(answer, {
    actions,
    named,
    draft: writing.composing,
    messageOf,
    account: () => s.account ?? s.accounts[0],
    conf: () => ({ signature: s.conf.signature, addresses: s.conf.addresses }),
    say,
    now,
  });

  surface.onUnload(async () => {
    await place.flush();
  });
  settings.onChange(({ key: name, value }) => {
    if (name === "notify" && typeof value === "boolean") s.conf.notify = value;
    if (name === "mark-read" && typeof value === "string") s.conf.markRead = value;
    if (name === "signature" && typeof value === "string") s.conf.signature = value;
    if (name === "addresses") s.conf.addresses = addressList(value);
    if (name === "page" && Number.isInteger(value) && Number(value) > 0) s.page = Number(value);
  });

  /** Read the settings and the saved state, show the mailbox, and follow the index. */
  const start = async () => {
    s.startedAt = now();
    const init = await bridge.call("init.get", {}).catch(() => ({ settings: {} }));
    const setting = async (/** @type {keyof typeof DEFAULTS} */ name) =>
      (await settings.get(name).catch(() => undefined)) ??
      /** @type {Record<string, unknown> | undefined} */ (init.settings)?.[`endue.mail.${name}`] ??
      DEFAULTS[name];
    const size = Number(await setting("page"));
    s.page = Number.isInteger(size) && size > 0 && size <= 500 ? size : DEFAULTS.page;
    s.conf = {
      notify: (await setting("notify")) !== false,
      markRead: asString(await setting("mark-read")) ?? DEFAULTS["mark-read"],
      signature: asString(await setting("signature")) ?? "",
      addresses: addressList(await setting("addresses")),
    };
    const read = async (/** @type {string} */ key) =>
      /** @type {{ value?: unknown }} */ (await bridge.call("store.get", { key }).catch(() => ({})))
        .value;
    const saved = asArgs(await read(VIEW_KEY));
    const drafts = await read(DRAFTS_KEY);
    // A blank draft an earlier version kept (opened and closed empty) is not shown.
    s.drafts = /** @type {Draft[]} */ (
      (Array.isArray(drafts) ? drafts : []).filter(
        (d) =>
          d && typeof d === "object" && typeof d.id === "string" && !blank(d, s.conf.signature),
      )
    );
    s.answers = /** @type {typeof s.answers} */ (asArgs(await read(ANSWERS_KEY)));
    const box = mailboxOf(asString(saved.mailbox) ?? "");
    if (box) s.mailboxId = box.id;
    [s.accounts, s.installed] = await Promise.all([actions.accounts(), actions.installed()]);
    const chosen = asString(saved.account);
    s.account = chosen && s.accounts.includes(chosen) ? chosen : null;
    s.selected = asString(saved.selected) ?? null;
    nav();
    render();
    await Promise.all([load(), unread.count(), sync.follow()]);
    render();
  };

  return {
    start,
    select,
    activate,
    key,
    more: () => load(true),
    command,
    setMailbox,
    setAccount,
    setSearch,
    refresh,
    show,
    writing,
    /** Save the place now: the page goes. */
    flush: place.flush,
    /** The message the reader shows, for tests. */
    current: () => s.open,
  };
}
