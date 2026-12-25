/**
 * The profile switcher's dialogs: a name for a new profile (the desk as it is), a new name for one,
 * and deleting one, or restoring an app's profile the person saved over. Save stays off until there
 * is a name.
 */
import { saveAsNewMode } from "./actions";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { homeFor, MODE_NAME_LIMIT, modeName, originOf, removeMode, renameMode } from "./mode-edit";
import { mountQuestions } from "./question";

export interface ModeDialogs {
  /** The profile menu's "New profile": what store.dialog "new-mode" opens. */
  create(): void;
  rename(id: string): void;
  /** Delete the person's own profile, or restore an app's they saved over; nothing for an app's. */
  remove(id: string): void;
  close(): void;
}

export function mountModeDialogs(
  slot: HTMLElement,
  ctx: ShellCtx,
  fallback: () => HTMLElement,
): ModeDialogs {
  const { ask, close } = mountQuestions(slot, fallback, () => {
    if (ctx.store.get().dialog === "new-mode") ctx.store.set({ dialog: null });
  });
  const cancel = () =>
    h("button", { class: "desk-btn", type: "button", onClick: close }, ctx.tr("cancel"));

  /** A dialog that asks for a name: Save is off while the name is empty. */
  const named = (
    key: string,
    title: string,
    hint: string | undefined,
    value: string,
    submit: (name: string) => void,
  ) => {
    const input = h("input", {
      class: "desk-field",
      "data-key": key,
      autocomplete: "off",
      maxlength: MODE_NAME_LIMIT,
      value,
      onInput: () => {
        save.disabled = !modeName(input.value);
      },
    });
    const save = h(
      "button",
      { class: "desk-btn desk-btn-primary", type: "submit", disabled: !modeName(value) },
      ctx.tr("save"),
    );
    ask(
      {
        id: `${key}-title`,
        title,
        ...(hint ? { hint } : {}),
        body: [h("label", { class: "desk-form-field" }, h("span", {}, ctx.tr("name")), input)],
        actions: [cancel(), save],
        submit: () => {
          const name = modeName(input.value);
          if (name) submit(name);
        },
      },
      input,
    );
    input.select();
  };

  return {
    create() {
      named("new-mode-name", ctx.tr("saveNowTitle"), ctx.tr("saveNowHint"), "", (name) =>
        saveAsNewMode(ctx, name),
      );
    },

    rename(id) {
      const mode = ctx.store.get().modes.find((m) => m.manifest.id === id);
      if (!mode) return;
      const title = ctx.tr("renameModeTitle");
      named("rename-mode-name", title, undefined, mode.manifest.name, (name) => {
        close();
        void renameMode(ctx, id, name);
      });
    },

    remove(id) {
      const origin = originOf(ctx, id);
      const s = ctx.store.get();
      const mode = s.modes.find((m) => m.manifest.id === id);
      if (origin === "app" || !mode) return;
      const restore = origin === "changed";
      const name = mode.manifest.name;
      const home = homeFor(s.modes, id);
      const why = restore
        ? ctx.tr("restoreModeHint")
        : id === s.modeId && home
          ? ctx.tr("removeModeHint", { home: home.manifest.name })
          : null;
      // Cancel holds the focus: Enter never deletes by accident.
      const keep = cancel();
      const does = h(
        "button",
        {
          class: `desk-btn ${restore ? "desk-btn-primary" : "desk-btn-danger"}`,
          type: "submit",
          "data-key": "mode-remove-confirm",
        },
        ctx.tr(restore ? "restoreModeConfirm" : "removeModeConfirm"),
      );
      ask(
        {
          id: "mode-remove-title",
          title: ctx.tr(restore ? "restoreModeTitle" : "removeModeTitle", { name }),
          body: why ? [h("p", {}, why)] : [],
          actions: [keep, does],
          submit: () => {
            close();
            void removeMode(ctx, id);
          },
        },
        keep,
      );
    },

    close,
  };
}
