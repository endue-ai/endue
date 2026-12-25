/**
 * What the desk itself asks before it goes on, with the parts of the kit's dialog (ADR 0956). It stands on
 * the shell's own scrim, as the overview and the studios do: the compositor finds one by its class and
 * paints it over every window (ADR 0180), and `containModal` keeps the shell's keys from what is behind
 * it. One at a time; Escape, a press on the scrim and Cancel are all a no.
 */
import { type Child, h } from "./dom";
import { containModal } from "./modal";

export interface Question {
  /** Its title's id. */
  id: string;
  title: string;
  /** What it is about, in a line under its title. */
  hint?: string;
  body?: Child[];
  /** Its buttons, the one it leads to last. */
  actions: HTMLElement[];
  submit(): void;
}

export interface Questions {
  /** Ask it, in the place of the one that is open. */
  ask(question: Question, focus: HTMLElement): void;
  close(): void;
}

/** The parts of a dialog, for the shell's own `<dialog>`s too. */
export const dialogHead = (...children: Child[]) =>
  h("div", { class: "desk-dialog-head" }, h("div", {}, ...children));
export const dialogBody = (...children: Child[]) =>
  h("div", { class: "desk-dialog-body" }, ...children);
export const dialogFoot = (...children: Child[]) =>
  h("div", { class: "desk-dialog-foot" }, ...children);

/** `fallback` has the focus when what had it before is gone; `closed` hears that nothing is asked. */
export function mountQuestions(
  slot: HTMLElement,
  fallback: () => HTMLElement,
  closed: () => void = () => {},
): Questions {
  let current: { scrim: HTMLElement; release: () => void } | undefined;
  const drop = () => {
    const was = current;
    current = undefined;
    was?.scrim.remove();
    was?.release();
    // What to fall back to is read again as it closes: a draw may have replaced it.
    const at = slot.ownerDocument.activeElement;
    if (was && (!at || at === slot.ownerDocument.body || !at.isConnected)) fallback().focus();
  };
  const close = () => {
    drop();
    closed();
  };
  return {
    ask({ id, title, hint, body, actions, submit }, focus) {
      drop();
      const form = h(
        "form",
        {
          class: "dialog desk-dialog",
          role: "dialog",
          "aria-modal": "true",
          "aria-labelledby": id,
          onSubmit: (event: Event) => {
            event.preventDefault();
            submit();
          },
        },
        dialogHead(
          h("h2", { class: "desk-dialog-title", id }, title),
          hint ? h("p", { class: "desk-hint" }, hint) : null,
        ),
        body?.length ? dialogBody(...body) : null,
        dialogFoot(...actions),
      );
      const scrim = h(
        "div",
        { class: "scrim", onClick: (e: Event) => e.target === e.currentTarget && close() },
        form,
      );
      slot.append(scrim);
      current = { scrim, release: containModal(form, close, fallback()) };
      focus.focus();
    },
    close,
  };
}
