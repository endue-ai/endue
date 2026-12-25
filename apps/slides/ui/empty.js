// What the window shows with no file open: the button that opens one. It has the focus while the
// window has the keys.
import { offerStart } from "@endue-ai/app-sdk";
import { caught } from "@endue-ai/ui";

/** @param {Document} doc */
export function createEmpty(doc) {
  const section = /** @type {HTMLElement} */ (doc.getElementById("empty"));
  const button = /** @type {HTMLElement} */ (doc.getElementById("open-file"));
  const focus = () => {
    if (!section.hidden) button.focus();
  };
  const arrived = () => {
    if (doc.hasFocus() && doc.activeElement === doc.body) focus();
  };
  doc.defaultView?.addEventListener("focus", arrived);
  arrived();
  return {
    focus,
    /** @param {boolean} on */
    show(on) {
      if (section.hidden === !on) return;
      section.hidden = !on;
      if (doc.hasFocus()) focus();
    },
  };
}

/**
 * The button opens a file as the desk does: its own picker, and the app its rules name.
 * @param {Document} doc
 * @param {Pick<import("@endue-ai/app-sdk").AppContext, "commands">} ctx
 * @param {(said: import("@endue-ai/ui").Status) => void} say
 * @param {import("@endue-ai/app-sdk").AppMessages["t"]} t
 */
export function offerFile(doc, ctx, say, t) {
  doc.getElementById("open-file")?.addEventListener("click", () => {
    ctx.commands.run("desk.files.open").catch((error) => say(caught(error, t("empty.failed"))));
  });
}

/**
 * Under the button, the files this app opened lately and how else to begin (ADR 0809).
 * @param {Document} doc
 * @param {Pick<import("@endue-ai/app-sdk").AppContext, "commands" | "messages">} ctx
 * @param {(said: import("@endue-ai/ui").Status) => void} say
 */
export function offerRecent(doc, ctx, say) {
  const keys = { recent: "start.recent", hints: ["start.drop", "start.eris"] };
  offerStart(doc.getElementById("empty"), ctx, keys, (_, error) =>
    say(caught(error, ctx.messages.t("empty.failed"))),
  );
}
