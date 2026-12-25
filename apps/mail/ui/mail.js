// The mail app without its DOM: the mailboxes, the page of threads on screen, the message that
// is open, and the flow between them. Messages come from the desk's index (actions.js: data.query
// with one ask on a refusal, data.subscribe for changes, sync.js); acting on one runs the
// connector's command; writing is writing.js; the commands are commands.js. It talks only to
// ctx.bridge, ctx.commands, ctx.settings, ctx.surface and a view, so the SDK's test host runs it.

import { untilRead } from "@endue-ai/app-sdk";
import { caught } from "@endue-ai/ui";
import { createActions } from "./actions.js";
import { answerAgents } from "./agent.js";
import { registerCommands } from "./commands.js";
import { createConnect } from "./connect.js";
import { createLater } from "./later.js";
import { latestOf, latestQuery } from "./latest.js";
import { createLoad } from "./load.js";
import { mailboxOf, merged, messageOf, move, sourceKey, threadQuery } from "./model.js";
import { emptyText, navOf, readerOf, rowsOf } from "./present.js";
import { ANSWERS_KEY, changed, DRAFTS_KEY, restore, VIEW_KEY } from "./restore.js";
import { shownBy } from "./shown.js";
import { asString, initialState } from "./state.js";
import { createSync } from "./sync.js";
import { createUnread } from "./unread.js";
import { Failure } from "./words.js";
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
 *   list(rows: Row[], selected: string | null, state: { more: boolean, loading: boolean, empty: string, failed?: unknown }): void,
 *   reader(model: ReaderModel | null): void,
 *   composer(draft: Draft | null, problems: Error[]): void,
 *   status(said: import("./words.js").Status): void,
 *   focus(where: "list" | "reader" | "composer"): void,
 *   speak(redraw: () => void): void,
 *   connect?(model: import("./connect.js").ConnectModel | null): void,
 * } & import("./shown.js").Measures} View
 */

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "settings" | "surface" | "messages">} ctx
 * @param {View} view
 * @param {{ now?: () => number, recountMs?: number, batchMs?: number }} [options]
 */
export function createMail(ctx, view, options = {}) {
  const { bridge, settings, surface, messages } = ctx;
  const { t, language } = messages;
  // A command that comes as the app starts waits for the drafts and answers kept.
  const { commands, read } = untilRead(ctx.commands);
  const now = options.now ?? (() => Date.now());
  const s = initialState(now());
  const actions = createActions({ bridge, commands }, t);
  const connect = createConnect({ bridge, commands, t, view, connected: () => refresh() });
  /** @type {import("./words.js").Status} */
  let said = "";
  /** What the status line says, worded again when the language changes. @type {import("./words.js").Told} */
  let saying = "";

  /** @param {import("./words.js").Told} what a sentence, a failure, or a function that words it now */
  const say = (what) => {
    saying = what;
    const now = typeof what === "function" ? what() : what;
    if (now === said) return;
    said = now;
    // A failure put away stays away: a change of language does not bring it back.
    view.status(typeof now === "string" ? now : { ...now, dismiss: () => say("") });
  };
  const store = (/** @type {string} */ key, /** @type {unknown} */ value) =>
    bridge.call("store.set", { key, value }).catch(() => {});
  /** All the drafts are one value, so together they can outgrow the store; the screen still has them. */
  const saveDrafts = () =>
    bridge
      .call("store.set", { key: DRAFTS_KEY, value: s.drafts })
      .catch((/** @type {unknown} */ error) =>
        say(() => caught(error, t("status.draftsNotSaved"))),
      );
  const place = createLater((value) => store(VIEW_KEY, value));
  const savePlace = () =>
    place.set({ mailbox: s.mailboxId, account: s.account, selected: s.selected });
  const nav = () => view.nav(navOf(s, t));
  const render = () => {
    const rows = rowsOf(s, t);
    if (s.selected !== null && !rows.some((row) => row.id === s.selected)) s.selected = null;
    view.list(rows, s.selected, {
      more: s.cursor !== undefined,
      loading: s.loading,
      failed: s.failed,
      empty: emptyText(s, t),
    });
    void connect.update(s);
  };
  const showReader = () => view.reader(readerOf(s, now, t, language()));

  const load = createLoad({ state: s, query: actions.query, render, say, t });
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
    t,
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
      await sync.setFlags(message, { unread: false }, true).catch(() => {});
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
      rowsOf(s, t).map((r) => ({ id: r.id })),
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
    if (s.accounts.length === 0) say(() => t("error.noAccount"));
  };
  /** The message a command names (`{ source, id }`, from an agent), or the open one. */
  const named = async (/** @type {Record<string, unknown>} */ a) => {
    const source = /** @type {{ connector?: unknown, instance?: unknown }} */ (a.source ?? {});
    const id = asString(a.id);
    if (!id || typeof source.connector !== "string" || typeof source.instance !== "string") {
      if (!s.open) throw new Failure("openFirst", {}, "Open a message first.");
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
    t,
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

  const shown = shownBy(view, t);
  const { command, answer } = registerCommands({
    commands,
    surface,
    view,
    say,
    t,
    writing,
    shown,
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
    t,
    now,
    shown,
  });

  // A change of language: the fixed words, then every list, the reader and the status line again.
  messages.onChange(() =>
    view.speak(() => {
      nav();
      render();
      showReader();
      if (typeof saying === "function") say(saying);
    }),
  );
  surface.onUnload(async () => {
    await place.flush();
  });
  settings.onChange((change) => changed(change, s));

  /** Read the settings and the saved state, show the mailbox, and follow the index. */
  const start = async () => {
    s.startedAt = now();
    const saved = await read(() => restore({ bridge, settings, state: s }));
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
    connect,
    /** Save the place now: the page goes. */
    flush: place.flush,
    /** The message the reader shows, for tests. */
    current: () => s.open,
  };
}
