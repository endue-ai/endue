import type { ShellCtx } from "../shell/context";
import { h, render } from "../shell/dom";
import { erisText } from "./copy";
import { defineDelegation, HELPERS, type Helper, helperRows, helperStateLabel } from "./delegation";
import { helperNote } from "./turn-helpers";

export function mountHelpers(root: HTMLElement, ctx: ShellCtx) {
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(ctx.store.get().lang, key);
  /** The whole reply, or why the task did not finish. */
  const note = (row: Helper) => {
    const said = helperNote(row);
    return !said ? "" : "key" in said ? tr(said.key) : row.text;
  };
  const title = h("h2", { id: "eris-helpers-heading", class: "dialog-title" });
  const rows = h("ul", { class: "eris-helper-list" });
  const empty = h("p", { class: "dialog-hint" });
  const close = h("button", {
    type: "button",
    class: "btn btn-outline",
    onClick: () => dialog.close(),
  });
  const dialog = h(
    "dialog",
    { class: "dialog eris-helpers-panel", "aria-labelledby": title.id },
    title,
    empty,
    rows,
    h("div", { class: "dialog-actions" }, close),
  );
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("close", () => {
    if (!dialog.open) dialog.remove();
  });
  function draw() {
    if (!dialog.open) return;
    const work = helperRows(ctx.store.get());
    title.textContent = tr("helpers.title");
    close.textContent = tr("said.close");
    empty.hidden = work.length > 0;
    empty.textContent = tr("helpers.none");
    render(rows, () =>
      work.map((row) => {
        const href = row.conversationUrl;
        const link =
          href && ctx.bridge.studio
            ? h(
                "button",
                {
                  type: "button",
                  "data-key": row.id,
                  class: "btn btn-xs",
                  onClick: () => void ctx.bridge.studio?.open(href),
                },
                tr("turn.conversation"),
              )
            : null;
        return h(
          "li",
          { "data-job": row.id },
          h("strong", {}, row.name),
          h(
            "span",
            { class: "dialog-hint" },
            `${tr(row.source === "local" ? "helpers.local" : "helpers.cloud")} · ${tr(helperStateLabel(row.state))}`,
          ),
          h("p", {}, row.task),
          note(row) ? h("p", { class: "eris-helper-answer" }, note(row)) : null,
          link,
        );
      }),
    );
  }
  const show = () => {
    if (!dialog.open) {
      root.append(dialog);
      dialog.showModal();
    }
    draw();
  };
  const off = defineDelegation(ctx, show);
  const unwatch = ctx.store.watch(
    (s) => (dialog.open ? [s.helpers, s.localRuns, s.erisRuns, s.lang] : null),
    draw,
  );
  return () => {
    off();
    unwatch();
    dialog.remove();
  };
}

/** The same command is reachable from the palette, Eris, or her agents menu in the talk line. */
export function helpersButton(ctx: ShellCtx) {
  return h(
    "button",
    {
      class: "menu-item",
      type: "button",
      "data-key": "eris-helpers",
      onClick: () => void ctx.runtime.commands.run(HELPERS),
    },
    erisText(ctx.store.get().lang, "helpers.show"),
  );
}
