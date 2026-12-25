/**
 * A question over the page (ADR 0956), in the browser's own `<dialog>`: the focus stays in it and comes back
 * to what opened it, Escape closes it, and what is behind it is out of reach. It closes on a press
 * outside too, as long as nothing was typed in it. Enter in a field presses its last button, except one
 * that takes something away: that is pressed on purpose.
 */
import { activeIn, focusables } from "../elements/base";
import { type UiWord, uiWord } from "../elements/words";
import { iconPicture } from "../icon-picture";
import { make } from "./make";

type Part = Node | string;

export interface DialogOptions {
  /** The question, or what it does: "New project". */
  title: string;
  /** What it is about, in a line under its title. */
  hint?: string;
  /** What is between the title and the buttons. A text is a paragraph. */
  body?: Part | Part[];
  /** Its buttons, the one it leads to last. */
  actions?: HTMLElement[];
  /** For a form in two columns, or a list to choose from. */
  wide?: boolean;
  /** What has the focus first: the first field when left out, its text selected, or the last button. */
  focus?: () => HTMLElement | null | undefined;
  /** Called once it is closed, whatever closed it. */
  closed?: () => void;
  /** Closes it. */
  signal?: AbortSignal | undefined;
}

export interface Dialog {
  readonly element: HTMLDialogElement;
  close(): void;
}

export interface ConfirmOptions {
  /** The question, with what and how many: "Delete 12 notes?" */
  title: string;
  /** What goes and what stays. A text is a paragraph. */
  body?: Part | Part[];
  /** What its button does, in the title's verb: "Delete 12 notes". */
  action: string;
  /** It cannot be undone: the button is red, and the focus starts on Cancel. */
  danger?: boolean;
  /** What stays when the answer is no, where "Cancel" could mean two things: "Keep editing". */
  cancel?: string;
  /** Answers no, when what it asks about is over. */
  signal?: AbortSignal | undefined;
}

let last = 0;
const isField = (element: Element) => element.matches("input, select, textarea");
const word = (key: UiWord) => uiWord(document.documentElement, key);
const paragraphs = (body: Part | Part[] = []) =>
  (Array.isArray(body) ? body : [body]).map((part) =>
    typeof part === "string" ? make(document, "p", {}, part) : part,
  );

/** Opens a dialog with a close button at its head. */
export function openDialog(options: DialogOptions): Dialog {
  const x = make(document, "button", {
    class: "desk-icon-btn is-xs",
    type: "button",
    "aria-label": word("close"),
  });
  x.append(iconPicture("close", 16));
  const dialog = open(options, x);
  x.addEventListener("click", dialog.close);
  return dialog;
}

/** Asks before something that cannot be undone, or that costs. Whatever is not a yes is a no. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const { title, body, action, danger = false, cancel = word("cancel"), signal } = options;
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let yes = false;
    const button = (kind: string, name: string) =>
      make(document, "button", { class: `desk-btn${kind}`, type: "button" }, name);
    const no = button("", cancel);
    const does = button(danger ? " desk-btn-danger" : " desk-btn-primary", action);
    const { element, close } = open({
      title,
      body: body ?? [],
      actions: [no, does],
      focus: () => (danger ? no : does),
      closed: () => resolve(yes),
      signal,
    });
    element.setAttribute("role", "alertdialog");
    no.addEventListener("click", close);
    does.addEventListener("click", () => {
      yes = true;
      close();
    });
  });
}

function open(options: DialogOptions, x?: HTMLElement): Dialog {
  const { title, hint, actions = [], wide = false, signal } = options;
  last += 1;
  const id = `desk-dialog-${last}`;
  const name = make(document, "h2", { class: "desk-dialog-title", id }, title);
  const about = hint ? [make(document, "p", { class: "desk-hint" }, hint)] : [];
  const parts = paragraphs(options.body);
  const body = make(document, "div", { class: "desk-dialog-body", id: `${id}-body` }, ...parts);
  const element = make(
    document,
    "dialog",
    {
      class: `desk-dialog${wide ? " is-wide" : ""}`,
      "aria-labelledby": id,
      "aria-describedby": parts.some((part) => part.nodeName === "P") ? body.id : null,
    },
    make(
      document,
      "div",
      { class: "desk-dialog-head" },
      make(document, "div", {}, name, ...about),
      ...(x ? [x] : []),
    ),
    ...(parts.length ? [body] : []),
    ...(actions.length ? [make(document, "div", { class: "desk-dialog-foot" }, ...actions)] : []),
  );

  const before = activeIn(document.body);
  let typed = false;
  const close = () => {
    if (!element.isConnected) return;
    signal?.removeEventListener("abort", close);
    if (typeof element.close === "function" && element.open) element.close();
    element.remove();
    // The browser gives the focus back; one without a dialog of its own leaves it to us.
    const now = activeIn(document.body);
    if (!now || now === document.body) before?.focus();
    options.closed?.();
  };
  signal?.addEventListener("abort", close);
  element.addEventListener("input", () => {
    typed = true;
  });
  // A file field in it has a `cancel` of its own, which passes here.
  element.addEventListener("cancel", (event) => {
    if (event.target !== element) return;
    event.preventDefault();
    close();
  });
  element.addEventListener("close", (event) => {
    if (event.target === element) close();
  });
  element.addEventListener("pointerdown", (event) => {
    if (event.target !== element || typed) return;
    const box = element.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) close();
  });
  element.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const from = event.target as HTMLElement;
    const main = actions.at(-1);
    if (event.key === "Escape" && typeof element.showModal !== "function") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Enter" && from.matches("input") && !from.closest("form") && main) {
      event.preventDefault();
      if (!main.classList.contains("desk-btn-danger")) main.click();
    }
  });

  document.body.append(element);
  if (typeof element.showModal === "function") element.showModal();
  else element.setAttribute("open", "");
  const inside = focusables(body);
  const first = options.focus?.() ?? inside.find(isField) ?? actions.at(-1) ?? inside[0] ?? element;
  first.focus();
  // A name to change is replaced as it is typed.
  if (first instanceof HTMLInputElement) first.select();
  return { element, close };
}
