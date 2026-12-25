// The rows of a sheet (together.js, ADR 0998) in the prompt's dialog: a setting a request, what it
// is for as the hint under its name, and the design system's switch (docs/design/forms.md) that
// leaves it out of the one Allow. Turning a switch redraws nothing: the same rows only take their new state, so the
// focus stays on the switch that was turned.

/**
 * @param {HTMLElement} dialog the prompt's dialog
 * @param {import("./model.js").SheetRow[] | undefined} rows
 * @param {import("./words.js").Say} t
 * @param {(promptId: string, on: boolean) => void} turn
 */
export function drawRows(dialog, rows, t, turn) {
  const box = /** @type {HTMLElement} */ (dialog.querySelector("#prompt-rows"));
  const doc = dialog.ownerDocument;
  box.hidden = !rows;
  if (!rows) {
    delete box.dataset.rows;
    delete box.dataset.said;
    return box.replaceChildren();
  }
  const ids = rows.map((row) => row.promptId).join(" ");
  if (box.dataset.rows === ids) {
    // The same sheet: its words may have changed with the language, its switches with a press.
    const switches = /** @type {NodeListOf<HTMLInputElement>} */ (box.querySelectorAll("input"));
    rows.forEach((row, i) => {
      const input = switches[i];
      if (input) input.checked = row.on;
    });
    if (box.dataset.said === said(rows)) return;
  }
  box.dataset.rows = ids;
  box.dataset.said = said(rows);
  const list = doc.createElement("div");
  list.className = "sheet-rows";
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", t("prompt.rowsLabel"));
  for (const row of rows) {
    const text = doc.createElement("span");
    text.className = "desk-setting-text";
    const what = doc.createElement("strong");
    what.textContent = row.permission;
    text.append(what);
    if (row.scope) {
      const scope = doc.createElement("code");
      scope.className = "scope";
      scope.textContent = row.scope;
      text.append(" ", scope);
    }
    if (row.reason) {
      const why = doc.createElement("span");
      why.className = "desk-hint";
      why.textContent = row.reason;
      text.append(why);
    }
    const input = doc.createElement("input");
    input.type = "checkbox";
    input.className = "desk-check";
    input.setAttribute("role", "switch");
    input.checked = row.on;
    input.dataset.prompt = row.promptId;
    input.addEventListener("change", () => turn(row.promptId, input.checked));
    const label = doc.createElement("label");
    label.className = "desk-setting";
    label.append(text, input);
    list.append(label);
  }
  box.replaceChildren(list);
}

/** What the rows say, without their switches: drawn again only when it changes. */
const said = (/** @type {import("./model.js").SheetRow[]} */ rows) =>
  rows.map((row) => `${row.permission}\n${row.scope}\n${row.reason}`).join("\n\n");
