// The dialog that runs a script a feature writes from the person's answers (objects PG-52,
// privileges PG-54): where it runs (the connection and its environment tag), its fields (a password
// in a hidden field) and choices, the feature's own part, the notes, and the exact script, written
// again as the person types and chooses. A script the answers cannot make says why in its place and
// the run button waits. Run answers the fields' values and the choices on; Cancel and Escape answer
// nothing (view-dialog.js). Every class and id starts with the feature's prefix, so each feature
// keeps its own sheet.

import { el, offer } from "./dom.js";
import { tagWord } from "./tags.js";

/**
 * @typedef {{ name: string, label: string, kind: "text" | "password" | "select" | "textarea", value: string, options?: string[], words?: Record<string, string>, list?: string[], hint?: string }} Field
 *   `words`: what a select shows for an option, the option itself where it has none.
 * @typedef {{ name: string, label: string, hint: string, checked: boolean, disabled?: boolean }} Choice
 * @typedef {{ title: string, where: string, tag: string, fields: Field[], choices: Choice[], notes: string[], run: string, danger: boolean }} ScriptModel
 * @typedef {{ values: Record<string, string>, choices: string[] }} Answers
 * @typedef {{
 *   prefix: string, form: string, rows: number,
 *   words: { cancel: string, options: string, runs: string },
 *   script: (answers: Answers) => string, part?: Node,
 * }} ScriptDialog
 *   `prefix` starts every class and id; `form` is the form's own class; `rows` is how tall a box of
 *   lines is; `script` writes the script or throws why there is none; `part` follows the choices.
 */

/** One field: a line, a hidden line, a list to pick from, or a box of lines. */
function fieldOf(
  /** @type {Document} */ doc,
  /** @type {Field} */ field,
  /** @type {string} */ prefix,
  /** @type {number} */ rows,
) {
  const id = `${prefix}-field-${field.name}`;
  const base = { id, name: field.name, class: "desk-field" };
  /** @type {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} */
  let input;
  if (field.kind === "select")
    input = /** @type {HTMLSelectElement} */ (
      el(
        doc,
        "select",
        base,
        ...(field.options ?? []).map((o) => el(doc, "option", { value: o }, field.words?.[o] ?? o)),
      )
    );
  else if (field.kind === "textarea")
    input = /** @type {HTMLTextAreaElement} */ (
      el(doc, "textarea", { ...base, rows: String(rows), spellcheck: "false" })
    );
  else
    input = /** @type {HTMLInputElement} */ (
      el(doc, "input", {
        ...base,
        spellcheck: "false",
        ...(field.kind === "password"
          ? { type: "password", autocomplete: "new-password" }
          : { autocomplete: "off" }),
      })
    );
  input.value = field.value;
  const label = el(
    doc,
    "label",
    { class: `${prefix}-field`, for: id },
    el(doc, "span", {}, field.label),
    input,
    field.hint ? el(doc, "span", { class: "hint" }, field.hint) : undefined,
  );
  offer(/** @type {HTMLInputElement} */ (input), field.list);
  return { label, input };
}

/**
 * @param {Document} doc
 * @param {ScriptModel} model
 * @param {ScriptDialog} how
 * @param {(answer?: unknown) => void} done
 */
export function scriptDialog(doc, model, how, done) {
  const { prefix, words } = how;
  const fields = model.fields.map((field) => fieldOf(doc, field, prefix, how.rows));
  /** @type {Map<string, HTMLInputElement>} */
  const boxes = new Map();
  const choices = model.choices.map((choice) => {
    const box = /** @type {HTMLInputElement} */ (
      el(doc, "input", { type: "checkbox", class: "desk-check", name: choice.name })
    );
    box.checked = choice.checked;
    box.disabled = choice.disabled === true;
    boxes.set(choice.name, box);
    return el(
      doc,
      "label",
      { class: `desk-choice ${prefix}-choice` },
      box,
      el(doc, "span", { class: `${prefix}-choice-name` }, choice.label),
      el(doc, "span", { class: "hint" }, choice.hint),
    );
  });
  const script = el(doc, "pre", {
    class: `${prefix}-script desk-code is-wrap`,
    id: `${prefix}-script`,
    tabindex: "0",
    "aria-live": "polite",
    "aria-labelledby": `${prefix}-script-label`,
  });
  const problem = el(doc, "p", {
    class: "desk-field-error",
    "data-part": "problem",
    role: "alert",
  });
  const run = /** @type {HTMLButtonElement} */ (
    el(
      doc,
      "button",
      {
        type: "submit",
        class: `desk-btn ${model.danger ? "desk-btn-danger" : "desk-btn-primary"}`,
      },
      model.run,
    )
  );
  const cancel = el(doc, "button", { type: "button", class: "desk-btn" }, words.cancel);
  cancel.addEventListener("click", () => done());

  /** @returns {Answers} */
  const answers = () => ({
    values: Object.fromEntries(model.fields.map((f, i) => [f.name, fields[i]?.input.value ?? ""])),
    choices: [...boxes].filter(([, box]) => box.checked && !box.disabled).map(([name]) => name),
  });
  /** Write the script from the answers, or say why there is none. */
  const update = () => {
    try {
      script.textContent = how.script(answers());
      problem.textContent = "";
      problem.hidden = true;
      run.disabled = false;
    } catch (error) {
      script.textContent = "";
      problem.textContent = error instanceof Error ? error.message : String(error);
      problem.hidden = false;
      run.disabled = true;
    }
  };

  const form = /** @type {HTMLFormElement} */ (
    el(
      doc,
      "form",
      { class: `dialog ${how.form}`, "aria-labelledby": `${prefix}-title` },
      el(doc, "h2", { id: `${prefix}-title` }, model.title),
      el(
        doc,
        "p",
        { class: `hint ${prefix}-where` },
        model.where,
        model.tag
          ? el(doc, "span", { class: `tag tag-${model.tag}` }, tagWord(model.tag))
          : undefined,
      ),
      ...fields.map((f) => f.label),
      choices.length
        ? el(
            doc,
            "fieldset",
            { class: `${prefix}-choices` },
            el(doc, "legend", { class: "sr-only" }, words.options),
            ...choices,
          )
        : undefined,
      how.part,
      ...model.notes.map((note) => el(doc, "p", { class: `hint ${prefix}-note` }, note)),
      el(doc, "p", { class: `${prefix}-script-label`, id: `${prefix}-script-label` }, words.runs),
      script,
      problem,
      el(doc, "p", { class: "buttons" }, cancel, run),
    )
  );
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    update();
    if (!run.disabled) done(answers());
  });
  update();
  return form;
}
