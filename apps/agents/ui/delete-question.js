// Deleting an agent takes it from every channel, so Delete waits until the agent's name is typed.
import { openDialog } from "@endue-ai/ui";
import { button, el } from "./dom.js";
import { t } from "./say.js";
import { deleteConfirmed } from "./studio.js";

/**
 * Ask for the name of the agent before it goes.
 * @param {Document} doc
 * @param {string} name  the agent's
 * @param {{ confirmDelete: (typed: string) => void, cancelDelete: () => void }} actions
 */
export function askDelete(doc, name, actions) {
  const typed = /** @type {HTMLInputElement} */ (
    el(doc, "input", {
      class: "desk-field",
      type: "text",
      autocomplete: "off",
      spellcheck: "false",
    })
  );
  let going = false;
  const send = () => {
    if (!going) actions.confirmDelete(typed.value);
  };
  const remove = /** @type {HTMLButtonElement} */ (
    button(doc, t("delete.confirm"), send, { variant: "danger" })
  );
  const check = () => {
    remove.disabled = !deleteConfirmed(typed.value, name);
  };
  check();
  typed.addEventListener("input", check);
  // The kit leaves a red button to a press; here the name typed in full is the deliberate step.
  typed.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    remove.click();
  });
  // The sentence names the agent in bold, wherever the language puts the name.
  const [before = "", after = ""] = t("delete.text", { name: "\u0000" }).split("\u0000");
  let over = false;
  const dialog = openDialog({
    title: t("delete.title"),
    body: [
      el(doc, "p", {}, before, el(doc, "strong", { text: name }), after),
      el(
        doc,
        "label",
        { class: "desk-form-field" },
        el(doc, "span", { text: t("delete.nameLabel") }),
        typed,
      ),
    ],
    actions: [button(doc, t("action.cancel"), () => dialog.close()), remove],
    closed: () => {
      if (!over) actions.cancelDelete();
    },
  });
  return {
    /** Whether the agent is on its way out: the button says so, and asks nothing twice. */
    saving(/** @type {boolean} */ on) {
      going = on;
      remove.setAttribute("aria-busy", String(on));
      remove.textContent = t(on ? "delete.deleting" : "delete.confirm");
    },
    /** The agent is gone, or another is shown: nothing is asked any more. */
    close() {
      over = true;
      dialog.close();
    },
  };
}
