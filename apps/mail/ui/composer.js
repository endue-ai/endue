// The composer: To, Cc, Bcc, Subject and the text, with Send and Discard. Fields report every
// change (the draft autosaves); problems before a send are listed in words above the fields.
import { wording } from "./words.js";

/**
 * @typedef {import("./compose.js").Draft} Draft
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ edit(fields: Record<string, string>): unknown, send(): unknown, discard(): unknown, close(): unknown }} Actions
 */

/**
 * @param {Document} doc
 * @param {HTMLElement} root
 * @param {Actions} actions
 * @param {Say} t
 */
export function createComposer(doc, root, actions, t) {
  const field = (/** @type {string} */ name) =>
    /** @type {HTMLInputElement | HTMLTextAreaElement} */ (root.querySelector(`[name=${name}]`));
  const fields = ["to", "cc", "bcc", "subject", "body"].map(field);
  const problems = /** @type {HTMLElement} */ (root.querySelector(".problems"));
  const heading = /** @type {HTMLElement} */ (root.querySelector("h2"));
  /** @type {string | undefined} */
  let shownId;
  /** @type {Draft | null} */
  let shown = null;
  /** What stops the draft from going, as the page was told; kept so a change of language words it again. @type {Error[]} */
  let found = [];
  /** The failure of the last Send, said as "Not sent", or null. @type {unknown} */
  let unsent = null;

  for (const input of fields)
    input.addEventListener("input", () => actions.edit({ [input.name]: input.value }));
  const sendButton = /** @type {HTMLButtonElement} */ (root.querySelector("[type=submit]"));
  let sending = false;
  /** Whether the problems list holds the composer's own "Not sent" line. */
  let notSent = false;
  /** Send once: Send waits as "Sending…" until it went or failed; a failure keeps the draft (CT-10). */
  const send = async () => {
    if (sending) return;
    sending = true;
    sendButton.disabled = true;
    sendButton.textContent = t("composer.sending");
    root.setAttribute("aria-busy", "true");
    try {
      await actions.send();
    } catch (error) {
      // Problems found before the send are listed already; anything else is said here.
      if (problems.hidden || notSent) {
        notSent = true;
        unsent = error;
        paint();
      }
    } finally {
      sending = false;
      sendButton.disabled = false;
      sendButton.textContent = t("send");
      root.removeAttribute("aria-busy");
    }
  };
  root.addEventListener("submit", (event) => {
    event.preventDefault();
    void send();
  });
  /** @type {HTMLElement} */ (root.querySelector("[data-discard]")).addEventListener("click", () =>
    actions.discard(),
  );
  /** @type {HTMLElement} */ (root.querySelector("[data-close]")).addEventListener("click", () =>
    actions.close(),
  );
  root.addEventListener("keydown", (event) => {
    // Mod+Enter sends; Escape puts the composer away. Other chords reach the desk.
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    } else if (event.key === "Escape") {
      event.preventDefault();
      actions.close();
    }
  });

  /** The heading and the problems, in the language now. */
  const paint = () => {
    if (!shown) return;
    heading.textContent = shown.replyTo
      ? t("composer.reply")
      : shown.calendar
        ? t("composer.answer")
        : t("composer.new");
    const lines = notSent
      ? [t("composer.notSent", { why: wording(t, unsent).replace(/\.$/u, "") })]
      : found.map((problem) => wording(t, problem));
    problems.replaceChildren(
      ...lines.map((text) => {
        const li = doc.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    problems.hidden = lines.length === 0;
    if (sending) sendButton.textContent = t("composer.sending");
  };

  return {
    /** The language changed: the heading and the problems again; the fields keep what was typed. */
    speak: paint,

    focus: () => {
      const empty = fields.find((f) => f.name === "to" && f.value === "") ?? field("body");
      empty.focus();
    },

    /** @param {Draft | null} draft @param {Error[]} items */
    show(draft, items) {
      root.hidden = draft === null;
      shown = draft;
      if (!draft) {
        shownId = undefined;
        return;
      }
      // Typing is not interrupted: only another draft replaces what the fields hold.
      if (shownId !== draft.id)
        for (const input of fields)
          input.value = /** @type {Record<string, string>} */ (draft)[input.name] ?? "";
      shownId = draft.id;
      notSent = false;
      found = items;
      paint();
    },
  };
}
