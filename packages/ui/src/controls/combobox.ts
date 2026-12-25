/**
 * A field with a list to pick from (ADR 0955): what is typed narrows the list, the arrows move through
 * it, Enter or a press takes one, and Escape puts the list away and nothing else. The person may also
 * type what the list does not have; the field's own checks say whether it is right. It follows the ARIA
 * practices' editable combobox, so the focus stays in the field.
 */
import { type Layer, openLayer } from "../layer";
import { make } from "./make";

export interface ComboOption {
  /** What the field gets. */
  value: string;
  /** What the list says; the value when left out. */
  label?: string;
  /** A few quieter words at the row's end. */
  note?: string;
}

export interface Combobox {
  /** The options from now on. */
  offer(options: readonly ComboOption[]): void;
  open(): void;
  close(): void;
}

export interface ComboboxOptions {
  /** The options; those of the field's own `<datalist>`, as they are when it opens, when left out. */
  options?: readonly ComboOption[];
  /** What the list says when nothing fits what is typed; no list shows without it. */
  none?: string;
  /** What stands between the values of a field that takes several, as the comma between recipients: the
   *  list is for the last one and leaves those before it. One in quotes is part of a value. */
  separator?: string;
  /** Called after an option is in the field, with `input` and `change` fired on it. */
  picked?: (option: ComboOption) => void;
}

/** As many rows as a person reads; what is typed brings the rest. */
const MOST = 100;
let last = 0;

/** Letters as they are looked for: no case, no accents, no width, and a syllable by its parts. */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .trim();

/** The options that fit `typed`: those that begin with it first, then those that have it anywhere. */
export function fitting(options: readonly ComboOption[], typed: string): ComboOption[] {
  const sought = plain(typed);
  if (!sought) return options.slice(0, MOST);
  const said = ({ value, label, note }: ComboOption) => [label ?? value, value, note ?? ""];
  const fits = (test: (text: string) => boolean) => (option: ComboOption) =>
    said(option).map(plain).some(test);
  const first = options.filter(fits((text) => text.startsWith(sought)));
  const begins = new Set(first);
  const rest = options.filter((o) => !begins.has(o) && fits((text) => text.includes(sought))(o));
  return [...first, ...rest].slice(0, MOST);
}

const optionsOf = (list: Element | null): ComboOption[] =>
  [...(list?.querySelectorAll("option") ?? [])].map(({ value, label }) => ({
    value,
    ...(label && label !== value ? { label } : {}),
  }));

/** Where the last value in `text` begins. */
function lastIn(text: string, separator: string | undefined): number {
  let [start, quoted] = [0, false];
  for (let i = 0; separator && i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    else if (text[i] === separator && !quoted) start = i + 1;
  }
  return start;
}

/** Gives `input` a list. The field goes in a `.desk-combo` of its own when it is not in one. */
export function combobox(input: HTMLInputElement, given: ComboboxOptions = {}): Combobox {
  const doc = input.ownerDocument;
  const datalist = input.list;
  let options = given.options;
  // The browser would open its own list over this one.
  input.removeAttribute("list");
  last += 1;
  const id = `desk-combo-${last}`;
  const list = make(doc, "ul", { id, class: "desk-menu", role: "listbox" });
  list.hidden = true;
  let box = input.closest<HTMLElement>(".desk-combo");
  if (!box) {
    box = make(doc, "span", { class: "desk-combo" });
    input.replaceWith(box);
    box.append(input);
  }
  box.append(list);
  const role = {
    role: "combobox",
    "aria-autocomplete": "list",
    "aria-expanded": "false",
    "aria-controls": id,
    autocomplete: "off",
  };
  for (const [attribute, value] of Object.entries(role)) input.setAttribute(attribute, value);

  let shown: ComboOption[] = [];
  let at = -1;
  let layer: Layer | undefined;
  const written = () => input.value.slice(lastIn(input.value, given.separator));

  const mark = (next: number) => {
    at = next;
    for (const [i, row] of [...list.children].entries())
      row.toggleAttribute("data-active", i === at);
    const row = shown.length > 0 ? list.children[at] : undefined;
    if (row) input.setAttribute("aria-activedescendant", row.id);
    else input.removeAttribute("aria-activedescendant");
    row?.scrollIntoView?.({ block: "nearest" });
  };
  const close = () => {
    layer?.close();
    layer = undefined;
    mark(-1);
    input.setAttribute("aria-expanded", "false");
  };
  const rowOf = (option: ComboOption, i: number) => {
    const row = make(doc, "li", { id: `${id}-${i}`, class: "desk-row", role: "option" });
    row.setAttribute("aria-selected", String(option.value === written().trim()));
    row.append(make(doc, "span", {}, option.label ?? option.value));
    if (option.note) row.append(make(doc, "span", { class: "desk-combo-note" }, option.note));
    return row;
  };
  const open = (typed = "") => {
    if (input.disabled || input.readOnly) return;
    shown = fitting(options ?? optionsOf(datalist), typed);
    // One row that is what stands in the field already says nothing, and would lie on the next field.
    const done = shown.length === 1 && shown[0]?.value === typed.trim();
    if (done || (shown.length === 0 && !given.none)) return close();
    // The field's name as it is now; a `<label>` around both would have the rows in it too.
    list.replaceChildren();
    const name = input.getAttribute("aria-label") ?? input.labels?.[0]?.textContent?.trim();
    if (name) list.setAttribute("aria-label", name);
    const none = { class: "desk-combo-none", role: "option", "aria-disabled": "true" };
    list.replaceChildren(
      ...(shown.length > 0 ? shown.map(rowOf) : [make(doc, "li", none, given.none ?? "")]),
    );
    if (layer) layer.place();
    else layer = openLayer(list, input, { fill: true });
    mark(-1);
    input.setAttribute("aria-expanded", "true");
  };
  const pick = (option: ComboOption) => {
    const before = input.value.slice(0, lastIn(input.value, given.separator));
    input.value = before ? `${before} ${option.value}` : option.value;
    close();
    for (const event of ["input", "change"])
      input.dispatchEvent(new Event(event, { bubbles: true }));
    given.picked?.(option);
  };

  // Only what the person types opens the list: a value that was picked, or that the page set, does not.
  const typing = doc.defaultView?.InputEvent;
  input.addEventListener("input", (event) => {
    if (event.isTrusted || (typing && event instanceof typing)) open(written());
  });
  input.addEventListener("click", () => (layer ? close() : open()));
  input.addEventListener("blur", close);
  // Ahead of the page's own keys for the field, whenever it added them: a key that the list takes is
  // the list's alone, so Enter on a row does not also add what is typed or answer the dialog around it.
  const keys = (event: KeyboardEvent) => {
    // While a syllable is being written, the keys are the input method's.
    if (event.isComposing) return;
    const active = shown[at];
    const taken = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!layer) open();
      const most = shown.length;
      if (!layer || most === 0) return;
      taken();
      mark(event.key === "ArrowDown" ? (at + 1) % most : (at <= 0 ? most : at) - 1);
    } else if (event.key === "Enter" && layer && active) {
      taken();
      pick(active);
    } else if (event.key === "Escape" && layer) {
      taken();
      close();
    }
  };
  input.addEventListener("keydown", keys, { capture: true });
  // The press must not take the focus from the field, which would close the list before the click.
  for (const press of ["pointerdown", "mousedown"])
    list.addEventListener(press, (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    // A `<label>` around the field would pass the press on to it, which opens the list again.
    event.preventDefault();
    const row = (event.target as Element).closest("li");
    const option = row && shown[[...list.children].indexOf(row)];
    if (option) pick(option);
  });

  return {
    offer(next) {
      options = next;
      if (layer) open(written());
    },
    open: () => open(),
    close,
  };
}
