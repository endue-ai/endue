// The Apps list's rows and status line, without the SDK so tests can build them. A row is a
// checkbox and the app's name; the list's own row stays on (there would be no way back), a failed
// app says why, and an app held off for this start only (app.list's heldOff) says what holds
// it. Its box still turns it on: app.setEnabled ends the hold.

/** What holds an app off for this start, as the list says it. */
export const HOLDS = {
  init: "Off for this start: init.yaml lists it in apps.disabled",
  "safe-mode": "Off for this start: safe mode",
  quarantine: "Off for this start: it stopped an earlier start",
};

/**
 * One row for `app`. `self` is the list's own id; `toggle(id, on)` runs when its box changes and
 * may throw (or reject) to put the box back.
 * @param {Document} doc
 * @param {{ id: string, status: string, enabled: boolean, manifest?: { name?: string },
 *   error?: string, heldOff?: keyof typeof HOLDS }} app
 * @param {{ self: string, toggle: (id: string, on: boolean) => unknown }} options
 */
export function row(doc, app, { self, toggle }) {
  const item = doc.createElement("li");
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
  label.append(box, ` ${app.manifest?.name ?? app.id}`);
  item.append(label);
  const note =
    app.status === "failed"
      ? loadFailure(app.error)
      : !app.enabled && app.heldOff
        ? HOLDS[app.heldOff]
        : undefined;
  if (note) {
    const small = doc.createElement("small");
    small.textContent = note;
    item.append(small);
  }
  return item;
}

/** A failed app's note, in a sentence (SH-17). */
export const loadFailure = (/** @type {string | undefined} */ error) =>
  error ? `Did not load: ${error.replace(/\.$/u, "")}.` : "Did not load.";

/**
 * Why turning an app on or off did not go through, in a sentence (SH-17).
 * @param {string} name
 * @param {boolean} on
 * @param {unknown} error
 */
export function toggleFailure(name, on, error) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  const why =
    code === "permission_denied"
      ? "this list may not manage apps"
      : (error instanceof Error && error.message) || code || "the desk did not answer";
  return `Could not turn ${name} ${on ? "on" : "off"}: ${why.replace(/\.$/u, "")}.`;
}

/**
 * The status line: how many are installed and the desk's key that opens this list from any desk,
 * with the dock and the palette off too (packages/runtime/src/core/keys.ts).
 * @param {number} count
 * @param {"mac" | "other"} platform
 */
export function status(count, platform) {
  const key = platform === "mac" ? "⇧⌘X" : "Ctrl+Shift+X";
  return `${count} installed · ${key} opens this list`;
}
