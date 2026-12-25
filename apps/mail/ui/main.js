// The mail app: the person's mail as the desk's index holds it, acted on through the connector's
// commands. It uses only the public SDK and bridge API, exactly as a community app would.
import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { createConnectView } from "./connect-view.js";
import { createMail } from "./mail.js";
import { offerRecipients, recipients } from "./recipients.js";
import { createView } from "./view.js";
import { label } from "./words.js";

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    const { t, language } = ctx.messages;
    /** @type {ReturnType<typeof createMail> | undefined} */
    let app;
    // Buttons and letters run the app's own commands, as a key or the palette would; a failure
    // is said on the status line by the command itself.
    const view = createView(
      document,
      {
        select: (id) => app?.select(id),
        activate: (id) => app?.activate(id),
        key: (name) => app?.key(name),
        more: () => app?.more(),
        mailbox: (id) => app?.setMailbox(id).catch(() => {}),
        account: (key) => app?.setAccount(key).catch(() => {}),
        search: (text) => app?.setSearch(text),
        command: (id, args) => app?.command(id, args ?? {}).catch(() => {}),
        openMessage: (key) => app?.command("endue.mail.show", keyArgs(key)).catch(() => {}),
        edit: (fields) => app?.writing.edit(fields),
        // A failed send reaches the composer, which keeps the draft and says why (CT-10), so the
        // status line has nothing to add.
        send: () => app?.writing.send(),
        // The person's Discard asks before a written draft goes; endue.mail.discard is for agents.
        discard: () => app?.writing.confirmDiscard(),
        closeComposer: () => app?.writing.close(),
      },
      { t, language },
    );
    label(document, t);
    // No account yet: the ways to connect one (connect.js), in place of the columns.
    const connect = createConnectView(
      document,
      {
        connect: (id) => void app?.connect.connect(id),
        settings: () => void app?.connect.settings(),
      },
      { t, language },
    );
    app = createMail(ctx, Object.assign(view, { connect: connect.show }));
    window.addEventListener("pagehide", () => void app?.flush());
    // Addresses from the contacts, when the person lets Mail read them; otherwise none.
    const composer = /** @type {HTMLElement} */ (document.getElementById("composer"));
    void recipients(ctx.bridge).then((list) => offerRecipients(composer, list));
    await app.start();
  },
});

/** `connector/instance#id` back into the arguments endue.mail.show takes. */
function keyArgs(/** @type {string} */ key) {
  const hash = key.indexOf("#");
  const [connector = "", instance = "default"] = key.slice(0, hash).split("/");
  return { source: { connector, instance }, id: key.slice(hash + 1) };
}
