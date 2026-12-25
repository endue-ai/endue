// Writing mail and answering invitations: the draft being composed (new, a reply, a forward), its
// autosave into the store, the send through the connector's action, and the iTIP REPLY an
// Accept, Tentative or Decline sends to the organizer (RFC 5546, RFC 6047). It talks to the DOM
// only through the view and to the bridge only through actions.js.
import {
  blank,
  composeDraft,
  forwardDraft,
  parseAddresses,
  problemsFor,
  replyDraft,
  sendArgs,
} from "./compose.js";
import { whenLine } from "./format.js";
import {
  ANSWERS,
  myAttendee,
  readCalendar,
  replyBody,
  replyCalendar,
  replySubject,
  summaryOf,
} from "./ical/itip.js";
import { localZone } from "./ical/values.js";
import { Failure, failure } from "./words.js";

/**
 * @typedef {import("./compose.js").Draft} Draft
 * @typedef {import("./model.js").Message} Message
 * @typedef {import("./actions.js").Action} Action
 * @typedef {import("./ical/itip.js").Invitation} Invitation
 * @typedef {import("./ical/itip.js").Attendee} Attendee
 * @typedef {import("./words.js").Say} Say
 * @typedef {keyof typeof ANSWERS} Answer
 * @typedef {{
 *   summary: string, when: ReturnType<typeof whenLine>, location?: string, description?: string,
 *   organizer?: string, attendees: Array<{ who: string, partstat: string }>, mine?: Attendee,
 *   answered?: Answer, method?: string, cancelled: boolean, rrule?: string, exceptions: number,
 *   canAnswer: boolean, problems: string[],
 * }} InvitationView
 * What the reader shows for a text/calendar part.
 * @typedef {{
 *   actions: ReturnType<typeof import("./actions.js").createActions>,
 *   view: { composer(draft: Draft | null, problems: Failure[]): void },
 *   say(what: import("./words.js").Told): void,
 *   t: Say,
 *   conf(): { signature: string, addresses: string[] },
 *   current(): Message | null,
 *   account(): string | undefined,
 *   drafts: { all(): Draft[], put(draft: Draft): void, remove(id: string): void },
 *   answers: { get(key: string): Answer | undefined, set(key: string, answer: Answer): void },
 *   changed(): void,
 *   now?: () => number,
 * }} Deps
 */

const STATUSES = /** @type {Record<string, Answer>} */ ({
  accepted: "ACCEPTED",
  tentative: "TENTATIVE",
  declined: "DECLINED",
});

/**
 * The invitation of a message as the reader shows it, or undefined when the message has no
 * calendar part. `answered` is what the person said here, else what the organizer's copy says.
 * @param {Message} message
 * @param {string[]} addresses the person's own
 * @param {Answer | undefined} said
 * @param {{ locale?: string, zone?: string, now?: number }} clock
 * @param {Say} t
 * @returns {InvitationView | undefined}
 */
export function invitationView(message, addresses, said, clock, t) {
  if (!message.calendar) return undefined;
  const resolvedClock = { ...clock, zone: clock?.zone ?? localZone() };
  const reading = readCalendar(message.calendar, resolvedClock.zone);
  const invitation = reading.invitations[0];
  if (!invitation) {
    return {
      summary: t("invite.unreadable"),
      when: { line: "" },
      attendees: [],
      cancelled: false,
      exceptions: 0,
      canAnswer: false,
      problems: reading.problems,
    };
  }
  const mine = myAttendee(invitation, mineAddresses(message, addresses));
  const partstat = mine && mine.partstat !== "NEEDS-ACTION" ? mine.partstat : undefined;
  const answered =
    said ?? (partstat && partstat in ANSWERS ? /** @type {Answer} */ (partstat) : undefined);
  const organizer = invitation.organizer;
  return {
    summary: summaryOf(invitation, t),
    when: whenLine(invitation, resolvedClock, t),
    ...(invitation.location ? { location: invitation.location } : {}),
    ...(invitation.description ? { description: invitation.description } : {}),
    ...(organizer ? { organizer: organizer.name ?? organizer.email } : {}),
    attendees: invitation.attendees.map((a) => ({
      who: a.name ?? a.email ?? t("unknown"),
      partstat: a.partstat,
    })),
    ...(mine ? { mine } : {}),
    ...(answered ? { answered } : {}),
    ...(invitation.method ? { method: invitation.method } : {}),
    cancelled: invitation.status === "CANCELLED",
    ...(invitation.rrule ? { rrule: invitation.rrule } : {}),
    exceptions: invitation.exceptions,
    canAnswer:
      (invitation.method === undefined || invitation.method === "REQUEST") &&
      invitation.status !== "CANCELLED" &&
      organizer?.email !== undefined,
    problems: reading.problems,
  };
}

/**
 * The addresses that may be the person's: the ones set, else the recipients of the message.
 * @param {Message} message
 * @param {string[]} addresses
 */
function mineAddresses(message, addresses) {
  if (addresses.length > 0) return addresses;
  return [...message.to, ...message.cc].flatMap((p) => p.email ?? []);
}

/** @param {Deps} deps */
export function createWriting(deps) {
  const { actions, view, say, drafts, answers, t } = deps;
  const now = deps.now ?? (() => Date.now());
  /** @type {Draft | null} */
  let draft = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let saving;

  const show = (/** @type {Failure[]} */ problems = []) => view.composer(draft, problems);
  /** Whether a draft holds anything worth keeping or asking about. @param {Draft} d */
  const written = (d) => !blank(d, deps.conf().signature);
  /** Save the draft on screen; a blank one is not kept, and leaves the store if it was there. */
  const keep = () => {
    const current = draft;
    if (!current) return;
    if (written(current)) drafts.put({ ...current, savedAt: new Date(now()).toISOString() });
    else if (drafts.all().some((d) => d.id === current.id)) drafts.remove(current.id);
  };
  const open = (/** @type {Draft} */ next) => {
    clearTimeout(saving);
    if (draft?.id !== next.id) keep();
    draft = next;
    keep();
    show();
    deps.changed();
    return draft.id;
  };
  const needOpen = () => {
    const message = deps.current();
    if (!message) throw new Failure("openFirst", {}, "Open a message first.");
    return message;
  };
  const discard = () => {
    if (!draft) return false;
    clearTimeout(saving);
    drafts.remove(draft.id);
    draft = null;
    show();
    deps.changed();
    return true;
  };

  return {
    composing: () => draft,

    /** Start a new message, reply or forward for review. */
    compose: (
      /** @type {Record<string, unknown>} */ given,
      /** @type {Message | undefined} */ original,
    ) =>
      open(
        composeDraft(
          given,
          { ...deps.conf(), account: deps.account(), now: new Date(now()).toISOString() },
          original,
          t,
        ),
      ),

    reply: (all = false) =>
      open(
        replyDraft(
          needOpen(),
          {
            all,
            addresses: deps.conf().addresses,
            signature: deps.conf().signature,
            now: new Date(now()).toISOString(),
          },
          t,
        ),
      ),

    forward: () =>
      open(
        forwardDraft(
          needOpen(),
          {
            signature: deps.conf().signature,
            now: new Date(now()).toISOString(),
          },
          t,
        ),
      ),

    /** Go on with a saved draft. @param {string} id */
    openDraft: (id) => {
      if (draft?.id === id) return open(draft);
      const saved = drafts.all().find((d) => d.id === id);
      if (!saved) throw new Failure("draftGone", {}, "That draft is gone.");
      return open(saved);
    },

    /** The person changed a field; the draft is saved a moment later. */
    edit: (
      /** @type {Partial<Pick<Draft, "to" | "cc" | "bcc" | "subject" | "body" | "account">>} */ fields,
    ) => {
      if (!draft) return;
      draft = { ...draft, ...fields };
      clearTimeout(saving);
      saving = setTimeout(() => {
        keep();
        deps.changed();
      }, 300);
    },

    /** Apply fields through the visible composer and keep them immediately. */
    editDraft: (/** @type {Partial<Pick<Draft, "to" | "cc" | "subject" | "body">>} */ fields) => {
      if (!draft) throw new Failure("nothingWritten", {}, "Nothing is being written.");
      return open({ ...draft, ...fields });
    },

    /** Send the draft through the account's connector; the composer closes once it went. */
    send: async () => {
      if (!draft) throw new Failure("nothingWritten", {}, "Nothing is being written.");
      const sent = draft;
      const problems = problemsFor(sent, await actions.accounts());
      if (problems.length > 0) {
        if (draft === sent) show(problems);
        throw problems[0];
      }
      const [connector = ""] = (sent.account ?? "").split("/");
      const result = await actions
        .run(connector, "send", sendArgs(sent, t))
        .catch((/** @type {unknown} */ error) => {
          // The composer says why above its fields; once it was put away, the status line does.
          if (draft?.id !== sent.id) say(() => failure(t, error));
          throw error;
        });
      say(() => t("status.sent", { subject: sent.subject.trim() || t("noSubject") }));
      if (draft === sent) discard();
      else {
        if (draft?.id !== sent.id) drafts.remove(sent.id);
        deps.changed();
      }
      return result;
    },

    /**
     * Close the composer and drop the draft, without asking: endue.mail.discard. The command is
     * irreversible, so an agent's call of it waited for the person's approval first (ADR 0078).
     */
    discard,

    /**
     * The person's Discard: a draft with text goes only once they pick Discard in the palette; Keep
     * or a closed palette keeps it. An empty draft goes without a question. Agents run discard(),
     * which never asks, because the core held their call for the person's approval.
     */
    confirmDiscard: async () => {
      if (!draft) return false;
      if (written(draft)) {
        const asked = draft.id;
        let answer;
        try {
          answer = await actions.choose(t("discard.title"), [
            { id: "discard", label: t("discard") },
            { id: "keep", label: t("discard.keep") },
          ]);
        } catch (error) {
          say(() => failure(t, error));
          return false;
        }
        // The draft on screen may have changed while the palette was open: only that one goes.
        if (answer !== "discard" || draft?.id !== asked) return false;
      }
      return discard();
    },

    /** Put the composer away, keeping the draft when it holds anything. */
    close: () => {
      if (!draft) return;
      clearTimeout(saving);
      keep();
      draft = null;
      show();
      deps.changed();
    },

    /**
     * Answer the open message's invitation: an iTIP REPLY goes to the organizer through the
     * account's connector, and the answer is remembered for the card.
     * @param {string} status accepted, tentative or declined
     * @param {string} [address] the person's address when the invitation does not say
     */
    rsvp: async (status, address) => {
      const answer = STATUSES[status.toLowerCase()];
      if (!answer)
        throw new Failure(
          "notAnswer",
          { status },
          `${status} is not an answer: accepted, tentative or declined.`,
        );
      const message = needOpen();
      if (!message.calendar)
        throw new Failure("noInvitation", {}, "This message holds no invitation.");
      const { invitations, method } = readCalendar(message.calendar);
      const invitation = invitations[0];
      if (!invitation)
        throw new Failure("invitationUnreadable", {}, "The invitation cannot be read.");
      if (method !== undefined && method !== "REQUEST")
        throw new Failure("notRequest", { method }, `A ${method} is not an invitation to answer.`);
      if (invitation.status === "CANCELLED")
        throw new Failure("cancelled", {}, "The meeting was cancelled.");
      if (!invitation.organizer?.email)
        throw new Failure("noOrganizer", {}, "The invitation names no organizer.");
      const given = address ? parseAddresses(address).people[0] : undefined;
      const mine =
        (given ? myAttendee(invitation, [given.email ?? ""]) : undefined) ??
        myAttendee(invitation, mineAddresses(message, deps.conf().addresses));
      const me = mine ?? given;
      if (!me?.email)
        throw new Failure("sayAddress", {}, "Say which of your addresses the invitation came to.");
      const ics = replyCalendar(invitation, me, answer, now());
      const [connector = ""] = message.source.connector.split("/");
      const result = await actions.run(connector, "send", {
        instance: message.source.instance,
        to: [invitation.organizer],
        subject: replySubject(answer, invitation, t),
        body: replyBody(me, answer, invitation, t),
        calendar: { method: "REPLY", ics },
        ...(message.messageId ? { inReplyTo: message.messageId } : {}),
        replyTo: { source: message.source, id: message.id },
      });
      answers.set(`${message.key}#${invitation.uid}`, answer);
      say(() => t(`status.answered.${ANSWERS[answer]}`, { summary: summaryOf(invitation, t) }));
      deps.changed();
      return result;
    },
  };
}
