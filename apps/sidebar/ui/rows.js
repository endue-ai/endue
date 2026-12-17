// The Apps list's rows and status line, without the SDK so tests can build them. A row is a
// checkbox and the app's name; the list's own row stays on (there would be no way back), a failed
// app says why, and an app held off for this start only (app.list's heldOff) says what holds
// it. Its box still turns it on: app.setEnabled ends the hold.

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
  const box = doc.createElement("input");
  box.type = "checkbox";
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
  const note =
    app.status === "failed"
      ? loadFailure(app.error, t)
      : !app.enabled && app.heldOff
        ? t(HOLDS[app.heldOff])
        : undefined;
  if (note) {
    const small = doc.createElement("small");
    if (app.status === "failed") small.className = "failed";
    small.textContent = note;
    item.append(small);
  }
  return item;
}

/** A failed app's note, in a sentence (SH-17). */
export const loadFailure = (
  /** @type {string | undefined} */ error,
  /** @type {import("./words.js").Say} */ t,
) => (error ? t("load.failed", { error: error.replace(/\.$/u, "") }) : t("load.failedPlain"));

/**
 * Why turning an app on or off did not go through, in a sentence (SH-17).
 * @param {string} name
 * @param {boolean} on
 * @param {unknown} error
 * @param {import("./words.js").Say} t
 */
export function toggleFailure(name, on, error, t) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  const turn = on ? "on" : "off";
  const said = (error instanceof Error && error.message) || code;
  if (code === "permission_denied") return t(`toggle.${turn}Denied`, { name });
  if (!said) return t(`toggle.${turn}Silent`, { name });
  return t(`toggle.${turn}Error`, { name, error: said.replace(/\.$/u, "") });
}

/**
 * The status line: how many are installed and the desk's key that opens this list from any desk,
 * with the dock and the palette off too (packages/runtime/src/core/keys.ts).
 * @param {number} count
 * @param {"mac" | "other"} platform
 * @param {import("./words.js").Say} t
 */
export function status(count, platform, t) {
  const key = platform === "mac" ? "⇧⌘X" : "Ctrl+Shift+X";
  return t("status", { count, key });
}
