// What the mail app's answers to Eris and agents showed (ADR 0760): where on the page each lies,
// as the view measures it, and one line of it in the desk's language. Asking never moves the page:
// a row scrolled away, or a message the reader does not show, is left out of the focus.
import { answerWith, gistOf } from "@endue-ai/app-sdk";
import { sourceKey } from "./model.js";

/**
 * @typedef {import("@endue-ai/bridge").CmdFocus} CmdFocus
 * @typedef {{ threads?: string[], message?: string, composer?: boolean }} Where
 * @typedef {{ where(kind: "read" | "write", what: Where): CmdFocus | undefined }} Measures
 * @typedef {{ source: import("@endue-ai/bridge").ItemSource, thread: string }} InThread
 */

/** The list row of a message's thread. @param {InThread} message */
export const rowOf = (message) => `${sourceKey(message.source)}#${message.thread}`;

/**
 * @param {Measures} view
 * @param {import("./words.js").Say} t
 */
export function shownBy(view, t) {
  return {
    /**
     * endue.mail.find: the rows of the threads found.
     * @template {{ messages: InThread[] }} A @param {A} answer
     */
    found: (answer) =>
      answerWith(answer, {
        focus: view.where("read", { threads: answer.messages.map(rowOf) }),
        gist: answer.messages.length
          ? t("gist.found", { count: answer.messages.length })
          : t("gist.none"),
      }),

    /**
     * endue.mail.latest: the rows of the newest messages, and how many are unread.
     * @template {{ messages: Array<InThread & { unread: boolean }> }} A @param {A} answer
     */
    latest: (answer) =>
      answerWith(answer, {
        focus: view.where("read", { threads: answer.messages.map(rowOf) }),
        gist: t("gist.latest", {
          count: answer.messages.length,
          unread: answer.messages.filter((m) => m.unread).length,
        }),
      }),

    /**
     * endue.mail.read: its thread's row and the reader while it shows the message.
     * @template {InThread & { id: string, subject: string, from: { name: string | null, email: string | null } }} A
     * @param {A} answer
     */
    read: (answer) =>
      answerWith(answer, {
        focus: view.where("read", { threads: [rowOf(answer)], message: answer.id }),
        gist: gistOf(
          t("gist.read", {
            from: answer.from.name ?? answer.from.email ?? t("unknown"),
            subject: answer.subject || t("noSubject"),
          }),
        ),
      }),

    /**
     * endue.mail.draft: the composer it read.
     * @template {{ subject: string } | null} A @param {A} answer
     */
    draft: (answer) =>
      answer === null
        ? answer
        : answerWith(answer, {
            focus: view.where("read", { composer: true }),
            gist: gistOf(t("gist.draft", { subject: answer.subject.trim() || t("noSubject") })),
          }),

    /** endue.mail.edit-draft: the composer it wrote. @param {unknown} result */
    edited: (result) =>
      answerWith(result, {
        focus: view.where("write", { composer: true }),
        gist: t("gist.edited"),
      }),
  };
}
