/**
 * The inspector's fields (ADR 0742): a label, its control and endue.ai's hint under it. A control
 * keeps the person's words in the draft as they type, and the foot's Save follows whether anything
 * changed, without drawing the inspector again.
 */
import { h } from "../../../shell/dom";
import type { InspectControl } from "./inspect";

export interface FieldHost {
  control: InspectControl;
  /** What endue AI has for each field, so a field without a draft shows it. */
  saved: Record<string, string>;
  /** A field was typed in: the foot's Save may change. */
  typed(): void;
  busy: boolean;
}

/** A field's value: the person's draft, or what endue AI has. */
export const fieldValue = (o: FieldHost, field: string) =>
  o.control.state().draft[field] ?? o.saved[field] ?? "";

let made = 0;

/** A field: its label naming the control, the control, and the hint describing it. */
export function labelled(label: string, control: HTMLElement, hint?: string): HTMLElement {
  made += 1;
  const id = control.id || `studio-insp-${made}`;
  control.id = id;
  if (hint) control.setAttribute("aria-describedby", `${id}-hint`);
  const named = /^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName);
  return h(
    "div",
    { class: "studio-insp-field" },
    named
      ? h("label", { class: "studio-insp-label", for: id }, label)
      : h("span", { class: "studio-insp-label", id: `${id}-label` }, label),
    control,
    hint ? h("span", { class: "studio-insp-hint", id: `${id}-hint` }, hint) : null,
  );
}

const keep = (o: FieldHost, field: string) => (e: Event) => {
  o.control.type(field, (e.target as HTMLInputElement).value);
  o.typed();
};

export function textField(
  o: FieldHost,
  field: string,
  max: number,
  extra: Record<string, unknown> = {},
): HTMLInputElement {
  return h("input", {
    class: "input",
    type: "text",
    maxlength: String(max),
    value: fieldValue(o, field),
    "data-key": `insp-${field}`,
    "data-field": field,
    ...(o.busy ? { disabled: true } : {}),
    onInput: keep(o, field),
    ...extra,
  });
}

export function areaField(
  o: FieldHost,
  field: string,
  rows: number,
  max: number,
  extra: Record<string, unknown> = {},
): HTMLTextAreaElement {
  const area = h("textarea", {
    class: "input studio-insp-area",
    rows: String(rows),
    maxlength: String(max),
    "data-key": `insp-${field}`,
    "data-field": field,
    ...(o.busy ? { disabled: true } : {}),
    onInput: keep(o, field),
    ...extra,
  });
  area.value = fieldValue(o, field);
  return area;
}

export function choiceField(
  o: FieldHost,
  field: string,
  options: [value: string, label: string][],
): HTMLSelectElement {
  const now = fieldValue(o, field);
  return h(
    "select",
    {
      class: "input desk-select",
      "data-key": `insp-${field}`,
      "data-field": field,
      ...(o.busy ? { disabled: true } : {}),
      onChange: keep(o, field),
    },
    options.map(([value, label]) => h("option", { value, selected: value === now }, label)),
  );
}
