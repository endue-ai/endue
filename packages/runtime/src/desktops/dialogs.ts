/**
 * The desktops' two dialogs (ADR 0117): rename one, and remove one after asking what becomes of its
 * windows (moved to its neighbour, or closed). A desktop with no windows of its own is removed
 * without asking, as a move, so Undo brings it back (#158).
 */
import type { DesktopRef } from "../modes/types";
import { desktopId, desktopsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import { mountQuestions } from "../shell/question";
import { nameOf, ownWindows, remove, rename, tx } from "./actions";
import { NAME_LIMIT, neighbourOf } from "./model";

export interface Dialogs {
  rename(desktop: DesktopRef): void;
  remove(desktop: DesktopRef): void;
  dispose(): void;
}

export function mountDialogs(root: HTMLElement, ctx: ShellCtx): Dialogs {
  const { ask, close } = mountQuestions(
    root,
    () => root.querySelector<HTMLElement>(".desktops .desktop-button.is-active") ?? root,
  );
  const cancel = () =>
    h("button", { class: "desk-btn", type: "button", onClick: close }, ctx.tr("cancel"));

  return {
    rename(desktop) {
      const s = ctx.store.get();
      const id = desktopId(s, desktop);
      const input = h("input", {
        class: "desk-field",
        "data-key": "desktop-name",
        autocomplete: "off",
        maxlength: NAME_LIMIT,
        value: nameOf(s, id),
      });
      ask(
        {
          id: "desktop-rename-title",
          title: tx(ctx, "renameTitle"),
          body: [h("label", { class: "desk-form-field" }, h("span", {}, ctx.tr("name")), input)],
          actions: [
            cancel(),
            h("button", { class: "desk-btn desk-btn-primary", type: "submit" }, ctx.tr("save")),
          ],
          submit: () => {
            if (input.value.trim()) rename(ctx, id, input.value);
            close();
          },
        },
        input,
      );
      input.select();
    },

    remove(desktop) {
      const s = ctx.store.get();
      const list = desktopsOf(s);
      const id = desktopId(s, desktop);
      const into = neighbourOf(list, id);
      if (list.length <= 1 || !into) return;
      const count = ownWindows(s, id);
      if (count === 0) {
        // Nothing to move or close: no question, and the notice offers Undo.
        remove(ctx, id, "move");
        return;
      }
      const name = nameOf(s, id);
      const move = h(
        "button",
        {
          class: "desk-btn desk-btn-primary",
          type: "submit",
          "data-key": "desktop-remove-move",
        },
        tx(ctx, "removeNow"),
      );
      const shut = h(
        "button",
        {
          class: "desk-btn is-start",
          type: "button",
          "data-key": "desktop-remove-close",
          onClick: () => {
            close();
            remove(ctx, id, "close");
          },
        },
        tx(ctx, "closeWindows"),
      );
      const to = nameOf(s, into);
      const why =
        count === 1
          ? tx(ctx, "removeHintOne", { name: to })
          : tx(ctx, "removeHint", { n: count, name: to });
      ask(
        {
          id: "desktop-remove-title",
          title: tx(ctx, "removeTitle", { name }),
          body: [h("p", {}, why)],
          actions: [shut, cancel(), move],
          submit: () => {
            close();
            remove(ctx, id, "move");
          },
        },
        move,
      );
    },

    dispose: close,
  };
}
