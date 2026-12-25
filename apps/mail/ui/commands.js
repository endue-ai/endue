// The app's commands (contributes.commands in app.json), answered by name: the palette, keys,
// Eris, agents and the app's own buttons all arrive here. A failure goes to the status line and
// ends the command with the same words, which the desk shows in its notice.
import { draftFields, originalFor } from "./compose.js";
import { asArgs, asString, messageTarget } from "./state.js";
import { failure } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./model.js").Message} Message
 * @typedef {{
 *   commands: AppContext["commands"], surface: AppContext["surface"],
 *   view: { focus(where: "list" | "reader" | "composer"): void },
 *   say(what: import("./words.js").Told): void,
 *   t: import("./words.js").Say,
 *   app: {
 *     mailboxId(): string, search(): string, open(): Message | null,
 *     show(message: Message): Promise<void>, named(args: Record<string, unknown>): Promise<Message>,
 *     setMailbox(id: string): Promise<string>, setSearch(text: string): Promise<string>,
 *     refresh(): Promise<void>, pick(title: string, placeholder: string): Promise<string | undefined>,
 *     setFlags(message: Message, flags: { unread?: boolean, flagged?: boolean }): Promise<void>,
 *     moveTo(message: Message, role: string): Promise<void>,
 *     latest(args: Record<string, unknown>): Promise<unknown>,
 *   },
 *   writing: ReturnType<typeof import("./writing.js").createWriting>,
 *   shown: ReturnType<typeof import("./shown.js").shownBy>,
 * }} Deps
 */

const NAME = "the mail app";
const MOVE_ROLES = new Set(["inbox", "archive", "trash", "junk"]);

/** @param {Deps} deps */
export function registerCommands({ commands, surface, view, say, t, app, writing, shown }) {
  /** @type {Map<string, (args: Record<string, unknown>) => unknown>} */
  const own = new Map();

  /**
   * Run one of the app's commands.
   * @param {string} name
   * @param {unknown} raw
   */
  const command = async (name, raw) => {
    const handler = own.get(name);
    if (!handler) throw new Error(`${NAME} has no command ${name}.`);
    try {
      return await handler(asArgs(raw));
    } catch (error) {
      say(() => failure(t, error));
      throw error;
    }
  };
  /** @type {(name: string, handler: (a: Record<string, unknown>) => unknown) => void} */
  const answer = (name, handler) => {
    own.set(name, handler);
    commands.on(name, (raw) => command(name, raw));
  };
  const composing = (/** @type {string} */ id) => {
    surface.show();
    view.focus("composer");
    return id;
  };

  answer("endue.mail.open", () => {
    surface.show();
    view.focus(app.open() ? "reader" : "list");
    return app.mailboxId();
  });
  answer("endue.mail.show", async (a) => {
    const message = await app.named(a);
    await app.show(message);
    surface.show();
    view.focus("reader");
    return message.key;
  });
  answer("endue.mail.mailbox", (a) => app.setMailbox(asString(a.mailbox) ?? "inbox"));
  answer("endue.mail.search", async (a) => {
    const text = asString(a.text) ?? (await app.pick(t("search.label"), t("search.words")));
    return text === undefined ? app.search() : app.setSearch(text);
  });
  answer("endue.mail.refresh", () => app.refresh());
  // Eris's tool (ADR 0089): data for the brain, and the screen left as it is.
  answer("endue.mail.latest", async (a) =>
    shown.latest(/** @type {{ messages: never[] }} */ (await app.latest(a))),
  );
  answer("endue.mail.compose", async (a) =>
    composing(writing.compose(a, await originalFor(a, app.named))),
  );
  answer("endue.mail.edit-draft", ({ to, cc, subject, body }) =>
    shown.edited(writing.editDraft(draftFields({ to, cc, subject, body }))),
  );
  answer("endue.mail.reply", (a) => composing(writing.reply(a.all === true)));
  answer("endue.mail.forward", () => composing(writing.forward()));
  answer("endue.mail.send", () => writing.send());
  answer("endue.mail.discard", () => writing.discard());
  answer("endue.mail.archive", async (a) => app.moveTo(await app.named(a), "archive"));
  answer("endue.mail.trash", async (a) => app.moveTo(await app.named(a), "trash"));
  answer("endue.mail.move", async (a) => {
    const mailbox = asString(a.mailbox);
    if (!mailbox || !MOVE_ROLES.has(mailbox))
      throw new Error("Name a mailbox: inbox, archive, trash or junk.");
    await app.moveTo(await app.named(messageTarget(a)), mailbox);
    return mailbox;
  });
  answer("endue.mail.flag", async (a) => {
    const message = await app.named(a);
    const flagged = typeof a.flagged === "boolean" ? a.flagged : !message.flagged;
    await app.setFlags(message, { flagged });
    return flagged;
  });
  answer("endue.mail.toggle-unread", async (a) => {
    const message = await app.named(a);
    const unread = typeof a.unread === "boolean" ? a.unread : !message.unread;
    await app.setFlags(message, { unread });
    return unread;
  });
  answer("endue.mail.rsvp", async (a) => {
    // An agent names the message ({ source, id }); it opens first, as the person's click would.
    if (a.id !== undefined) await app.show(await app.named(a));
    return writing.rsvp(asString(a.status) ?? "", asString(a.address));
  });

  return { command, answer, ids: () => [...own.keys()] };
}
