// From the state to what the view shows: the navigation with its counts, the rows of the list
// (threads, or the drafts), the reader's model with the invitation card, and the words for an empty
// mailbox. Pure functions over state.js.
import { subjectOf } from "./format.js";
import { MAILBOXES, mailboxOf } from "./model.js";
import { invitationView } from "./writing.js";

/**
 * @typedef {import("./state.js").State} State
 * @typedef {import("./model.js").Message} Message
 * @typedef {import("./model.js").MailboxId} MailboxId
 * @typedef {import("./model.js").Thread} Thread
 * @typedef {import("./compose.js").Draft} Draft
 * @typedef {import("./actions.js").Action} Action
 * @typedef {import("./writing.js").InvitationView} InvitationView
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ id: string, title: string, people: string, time: string, snippet: string,
 *   unread: number, flagged: boolean, count: number, draft: boolean, attachments: boolean,
 *   invitation: boolean }} Row
 * One row of the list: a thread, or a draft (`draft:<id>`).
 * @typedef {{ message: Message, earlier: Message[], actions: Action[], invitation?: InvitationView }} ReaderModel
 * @typedef {{ mailboxes: Array<{ id: MailboxId, title: string, count?: string }>, current: MailboxId,
 *   accounts: string[], account: string | null, search: string }} Nav
 */

/** @param {Thread} thread @param {Say} t @returns {Row} */
export const rowOf = (thread, t) => ({
  id: thread.id,
  title: subjectOf(thread.latest, t),
  people: thread.people.map((who) => who || t("unknown")).join(", "),
  time: thread.latest.receivedAt,
  snippet: thread.latest.snippet,
  unread: thread.unread,
  flagged: thread.flagged,
  count: thread.messages.length,
  draft: false,
  attachments: thread.messages.some((m) => m.attachments.length > 0),
  invitation: thread.messages.some((m) => m.calendar !== undefined),
});

/** @param {Draft} draft @param {Say} t @returns {Row} */
export const draftRow = (draft, t) => ({
  id: `draft:${draft.id}`,
  title: draft.subject.trim() || t("noSubject"),
  people: draft.to.trim() || t("noRecipient"),
  time: draft.savedAt,
  snippet: draft.body.trim().split("\n")[0] ?? "",
  unread: 0,
  flagged: false,
  count: 1,
  draft: true,
  attachments: false,
  invitation: draft.calendar !== undefined,
});

/** The rows of the mailbox on screen: its threads, or the drafts newest first. @param {State} s @param {Say} t */
export const rowsOf = (s, t) =>
  s.mailboxId === "drafts"
    ? [...s.drafts].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1)).map((d) => draftRow(d, t))
    : s.threads.map((thread) => rowOf(thread, t));

/** @param {State} s @param {Say} t @returns {Nav} */
export const navOf = (s, t) => ({
  mailboxes: MAILBOXES.map((box) => ({
    id: box.id,
    title: t(`mailbox.${box.id}`),
    ...(box.id === "inbox" && s.unread ? { count: s.unread } : {}),
    ...(box.id === "drafts" && s.drafts.length ? { count: String(s.drafts.length) } : {}),
  })),
  current: s.mailboxId,
  accounts: s.accounts,
  account: s.account,
  search: s.search,
});

/**
 * Names as a sentence lists them: "Fastmail", "Fastmail or Gmail", "Fastmail, Gmail or iCloud".
 * The catalog's `listLocale` is the locale whose list reads that way in the language.
 * @param {string[]} names @param {Say} t
 */
const anyOf = (names, t) =>
  new Intl.ListFormat(t("listLocale"), { type: "disjunction", style: "long" }).format(names);

/**
 * The sentence an empty list shows. With no account connected it names the installed connectors
 * that bring messages, or says plainly that none does. @param {State} s @param {Say} t
 */
export function emptyText(s, t) {
  const box = mailboxOf(s.mailboxId) ?? MAILBOXES[0];
  const mailbox = t(`mailbox.${box.id}`);
  if (s.accounts.length === 0 && box.live)
    return s.installed.length
      ? t("empty.connect", { names: anyOf(s.installed, t) })
      : t("empty.noConnector");
  if (s.search) return t("empty.search", { search: s.search, mailbox });
  return t("empty.box", { mailbox });
}

/** The answer the person gave the open message's invitation here, if any. @param {State} s */
export function answerFor(s, /** @type {Message} */ message) {
  const found = Object.entries(s.answers).find(([key]) => key.startsWith(`${message.key}#`));
  return found?.[1];
}

/**
 * @param {State} s @param {() => number} now
 * @param {Say} t @param {string} locale
 * @returns {ReaderModel | null}
 */
export function readerOf(s, now, t, locale) {
  if (!s.open) return null;
  const invitation = s.open.calendar
    ? invitationView(s.open, s.conf.addresses, answerFor(s, s.open), { now: now(), locale }, t)
    : undefined;
  return {
    message: s.open,
    earlier: s.earlier,
    actions: s.available,
    ...(invitation ? { invitation } : {}),
  };
}
