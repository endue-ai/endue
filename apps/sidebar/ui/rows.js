// The Apps list's rows and status line, without the SDK so tests can build them. A row is a
// checkbox and the app's name; the list's own row stays on (there would be no way back), a failed
// app says why, and an app held off for this start only (app.list's heldOff) says what holds
// it. Its box still turns it on: app.setEnabled ends the hold. A failure is the kit's panel
// (docs/design/errors.md), in the words of Settings › Apps.
import { caught, errorPanel } from "@endue-ai/ui";

/** What holds an app off for this start, as the id of the words the list says it in. */
export const HOLDS = {
  init: "hold.init",
  "safe-mode": "hold.safeMode",
  quarantine: "hold.quarantine",
};

/**
 * One row for `app`. `self` is the list's own id; `toggle(id, on)` runs when its box changes and
 * may throw (or reject) to put the box back.
 * @param {Document} doc
 * @param {{ id: string, status: string, enabled: boolean, manifest?: { name?: string },
 *   error?: string, heldOff?: keyof typeof HOLDS }} app
 * @param {{ self: string, toggle: (id: string, on: boolean) => unknown, t: import("./words.js").Say }} options
 */
export function row(doc, app, { self, toggle, t }) {
  const item = doc.createElement("li");
  item.className = "desk-list-row";
  const label = doc.createElement("label");
  label.className = "desk-choice";
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  box.className = "desk-check";
  box.checked = app.enabled;
  box.disabled = app.status !== "ready" || app.id === self;
  box.addEventListener("change", async () => {
    try {
      await toggle(app.id, box.checked);
    } catch {
      box.checked = !box.checked;
    }
  });
  label.append(box, app.manifest?.name ?? app.id);
  item.append(label);
  if (app.status === "failed") {
    const why = errorPanel(doc, loadFailure(app.error, t));
    // The state of a row, there each time the list is drawn: nothing to announce.
    why.removeAttribute("role");
    item.append(why);
  } else if (!app.enabled && app.heldOff) {
    const small = doc.createElement("small");
    small.textContent = t(HOLDS[app.heldOff]);
    item.append(small);
  }
  return item;
}

/**
 * An app that did not load: what is wrong in its app.json, in the core's words, is in Details.
 * @param {string | undefined} error
 * @param {import("./words.js").Say} t
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function loadFailure(error, t) {
  const title = t("load.failed");
  if (!error) return { title, look: "compact" };
  return { title, error, cause: t("load.cause"), fix: t("load.fix"), look: "compact" };
}

/**
 * A switch that did not go through (SH-17).
 * @param {string} name
 * @param {boolean} on
 * @param {unknown} error
 * @param {import("./words.js").Say} t
 */
export const toggleFailure = (name, on, error, t) =>
  caught(error, t(on ? "toggle.on" : "toggle.off", { name }));

/**
 * The status line: how many are installed and the desk's key that opens Settings › Apps, where apps
 * are managed, from any desk (packages/runtime/src/core/keys.ts, ADR 0930).
 * @param {number} count
 * @param {"mac" | "other"} platform
 * @param {import("./words.js").Say} t
 */
export function status(count, platform, t) {
  const key = platform === "mac" ? "⇧⌘X" : "Ctrl+Shift+X";
  return t("status", { count, key });
}
