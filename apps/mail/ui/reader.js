// The reading pane: who wrote, to whom and when, the subject, the body as text (never HTML), the
// attachments by name, the earlier messages of the thread, the connector's actions as buttons, and
// the invitation card for a text/calendar part with Accept, Tentative and Decline.
import { fullTime, peopleLine, personLine, subjectOf } from "./format.js";

/**
 * @typedef {import("./present.js").ReaderModel} ReaderModel
 * @typedef {import("./writing.js").InvitationView} InvitationView
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ command(id: string, args?: Record<string, unknown>): unknown, openMessage(key: string): unknown }} Actions
 */

/** The id that words each state of an attendee. */
const STATES = /** @type {Record<string, string>} */ ({
  ACCEPTED: "accepted",
  DECLINED: "declined",
  TENTATIVE: "tentative",
  DELEGATED: "delegated",
  "NEEDS-ACTION": "needsAction",
});
/** The answers: the id of each, and the letter that gives it. */
const ANSWERS = [
  ["accepted", "y"],
  ["tentative", "m"],
  ["declined", "n"],
];

/**
 * @param {Document} doc
 * @param {HTMLElement} root
 * @param {Actions} actions
 * @param {{ t: Say, language(): string }} words
 */
export function createReader(doc, root, actions, { t, language }) {
  const sizeOf = (/** @type {number} */ bytes) => {
    const number = (/** @type {number} */ n, /** @type {number} */ digits) =>
      new Intl.NumberFormat(language(), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(n);
    return bytes < 1024
      ? `${number(bytes, 0)} B`
      : bytes < 1_048_576
        ? `${number(bytes / 1024, 0)} KB`
        : `${number(bytes / 1_048_576, 1)} MB`;
  };
  const state = (/** @type {string} */ partstat) =>
    STATES[partstat] ? t(`state.${STATES[partstat]}`) : partstat.toLowerCase();
  let canAnswer = false;
  let showing = false;
  const el = (
    /** @type {string} */ tag,
    /** @type {string} */ className,
    /** @type {string} */ text = "",
  ) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (/** @type {string} */ label, /** @type {() => unknown} */ run, title = "") => {
    const node = doc.createElement("button");
    node.type = "button";
    node.className = "desk-btn desk-btn-quiet";
    node.textContent = label;
    if (title) node.title = title;
    node.addEventListener("click", () => void run());
    return node;
  };

  /** @param {InvitationView} invitation */
  const card = (invitation) => {
    const section = el("section", "invitation");
    section.setAttribute("aria-label", t("invite.label"));
    const kind = invitation.cancelled
      ? "cancelled"
      : invitation.method === "REPLY"
        ? "reply"
        : invitation.method === "PUBLISH"
          ? "publish"
          : "request";
    section.append(el("h3", "", t(`invite.${kind}`, { summary: invitation.summary })));
    if (invitation.when.line) section.append(el("p", "when", invitation.when.line));
    if (invitation.when.elsewhere) section.append(el("p", "muted", invitation.when.elsewhere));
    if (invitation.when.note) section.append(el("p", "muted", invitation.when.note));
    if (invitation.rrule)
      section.append(
        el(
          "p",
          "muted",
          invitation.exceptions
            ? t("invite.repeatsExcept", { rule: invitation.rrule, count: invitation.exceptions })
            : t("invite.repeats", { rule: invitation.rrule }),
        ),
      );
    if (invitation.location)
      section.append(el("p", "", t("invite.where", { location: invitation.location })));
    if (invitation.organizer)
      section.append(el("p", "", t("invite.organizer", { name: invitation.organizer })));
    if (invitation.attendees.length) {
      const list = el("ul", "attendees");
      for (const a of invitation.attendees)
        list.append(el("li", "", t("invite.attendee", { who: a.who, state: state(a.partstat) })));
      section.append(list);
    }
    if (invitation.description) section.append(el("pre", "description", invitation.description));
    for (const problem of invitation.problems) section.append(el("p", "error", problem));
    canAnswer = invitation.canAnswer;
    if (invitation.answered)
      section.append(el("p", "answered", t(`invite.you.${STATES[invitation.answered]}`)));
    if (canAnswer) {
      const answers = el("div", "answers");
      answers.setAttribute("role", "group");
      answers.setAttribute("aria-label", t("invite.yourAnswer"));
      for (const [status, key] of ANSWERS) {
        const label = t(`invite.answer.${status}`);
        const b = button(
          label,
          () => actions.command("endue.mail.rsvp", { status }),
          t("tip", { name: label, key: key ?? "" }),
        );
        b.setAttribute("aria-pressed", String(invitation.answered?.toLowerCase() === status));
        answers.append(b);
      }
      section.append(answers);
    }
    return section;
  };

  return {
    canAnswer: () => canAnswer,
    showing: () => showing,
    focus: () => root.focus(),

    /** @param {ReaderModel | null} model */
    show(model) {
      canAnswer = false;
      showing = model !== null;
      if (!model) {
        root.replaceChildren();
        root.hidden = true;
        return;
      }
      root.hidden = false;
      const { message, earlier, actions: available } = model;
      const header = el("header", "message-head");
      header.append(el("h2", "", subjectOf(message, t)));
      const meta = el("dl", "meta");
      const add = (/** @type {string} */ term, /** @type {string} */ detail) => {
        if (!detail) return;
        meta.append(el("dt", "", term), el("dd", "", detail));
      };
      add(t("field.from"), personLine(message.from));
      add(t("field.to"), peopleLine(message.to));
      add(t("field.cc"), peopleLine(message.cc));
      add(t("field.date"), fullTime(message.receivedAt, { locale: language() }));
      header.append(meta);
      const tools = el("div", "tools");
      tools.setAttribute("role", "toolbar");
      tools.setAttribute("aria-label", t("reader.actions"));
      const can = (/** @type {string} */ action) =>
        available.includes(/** @type {never} */ (action));
      const tool = (
        /** @type {string} */ words,
        /** @type {string} */ id,
        /** @type {string} */ needs,
        args = {},
      ) => {
        const b = button(t(words), () => actions.command(id, args));
        b.disabled = !can(needs);
        if (b.disabled) b.title = t(`reader.no.${needs}`);
        return b;
      };
      tools.append(
        tool("action.reply", "endue.mail.reply", "send"),
        tool("action.replyAll", "endue.mail.reply", "send", { all: true }),
        tool("action.forward", "endue.mail.forward", "send"),
        tool("action.archive", "endue.mail.archive", "move"),
        tool("action.trash", "endue.mail.trash", "move"),
        tool(message.flagged ? "action.unflag" : "action.flag", "endue.mail.flag", "flag"),
        tool(
          message.unread ? "action.markRead" : "action.markUnread",
          "endue.mail.toggle-unread",
          "flag",
        ),
      );
      if (message.mailbox === "archive" || message.mailbox === "trash") {
        tools.append(
          tool("action.moveInbox", "endue.mail.move", "move", {
            source: message.source,
            id: message.id,
            mailbox: "inbox",
          }),
        );
      }
      // Only a web address opens its app: any other scheme is no link at all.
      if (message.deepLink && /^https?:/i.test(message.deepLink.trim())) {
        const link = doc.createElement("a");
        link.href = message.deepLink;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = t("action.openInApp");
        tools.append(link);
      }
      header.append(tools);
      const parts = [header];
      if (model.invitation) parts.push(card(model.invitation));
      parts.push(el("pre", "body", message.body || t("reader.noText")));
      if (message.attachments.length) {
        const list = el("ul", "attachments");
        list.setAttribute("aria-label", t("reader.attachments"));
        for (const a of message.attachments)
          list.append(
            el("li", "", `${a.name}${a.size === undefined ? "" : ` · ${sizeOf(a.size)}`}`),
          );
        parts.push(list);
      }
      if (earlier.length) {
        const section = el("section", "earlier");
        section.append(el("h3", "", t("reader.more", { count: earlier.length })));
        const list = el("ul", "");
        for (const m of earlier) {
          const li = el("li", "");
          li.append(
            button(
              t("reader.earlier", {
                who: personLine(m.from),
                when: fullTime(m.receivedAt, { locale: language() }),
                snippet: m.snippet,
              }),
              () => actions.openMessage(m.key),
            ),
          );
          list.append(li);
        }
        section.append(list);
        parts.push(section);
      }
      root.replaceChildren(...parts);
    },
  };
}
