import { productText } from "@endue-ai/ui";
import type { ShellCtx } from "../shell/context";
import { h, render } from "../shell/dom";
import { openTalk } from "../system/endue-open";
import { erisText } from "./copy";
import { tellCutTurn } from "./cut-turn";
import { defineDelegation, HELPERS, type Helper, helperRows, helperStateLabel } from "./delegation";
import { CLEAR, RUN_AGAIN } from "./delegation-store";
import { helperNote } from "./turn-helpers";

export function mountHelpers(root: HTMLElement, ctx: ShellCtx) {
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(ctx.store.get().lang, key);
  /** The whole reply, or why the task did not finish. */
  const note = (row: Helper) => {
    const said = helperNote(row);
    return !said ? "" : "key" in said ? tr(said.key) : row.text;
  };
  // The desk's own words name endue AI with its mark; an agent's answer stays as it said it.
  const helperAnswer = (row: Helper) => {
    const said = helperNote(row);
    return said && "key" in said ? productText(tr(said.key)) : note(row);
  };
  const title = h("h2", { id: "eris-helpers-heading", class: "dialog-title" });
  const rows = h("ul", { class: "eris-helper-list" });
  const empty = h("p", { class: "dialog-hint" });
  const close = h("button", {
    type: "button",
    class: "btn btn-outline",
    onClick: () => dialog.close(),
  });
  const run = (id: string, args?: unknown) =>
    void ctx.runtime.commands.run(id, args).catch(() => {});
  const more = h("button", {
    type: "button",
    class: "btn btn-outline",
    "data-key": "eris-helpers-more",
    onClick: () => run(HELPERS, { more: true }),
  });
  const clear = h("button", {
    type: "button",
    class: "btn btn-outline",
    "data-key": "eris-helpers-clear",
    onClick: () => run(CLEAR),
  });
  const dialog = h(
    "dialog",
    { class: "dialog eris-helpers-panel", "aria-labelledby": title.id },
    title,
    empty,
    rows,
    h("div", { class: "dialog-actions" }, more, clear, close),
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
    more.textContent = tr("helpers.more");
    clear.textContent = tr("helpers.clear");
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
                  onClick: (e: MouseEvent) =>
                    openTalk(ctx, { url: href, ...(row.agent ? { agent: row.agent } : {}) }, e),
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
            productText(
              `${tr(row.source === "local" ? "helpers.local" : "helpers.cloud")} · ${tr(helperStateLabel(row.state))}`,
            ),
          ),
          h("p", {}, row.task),
          note(row) ? h("p", { class: "eris-helper-answer" }, helperAnswer(row)) : null,
          link,
          row.batch && ["interrupted", "failed", "stopped"].includes(row.state)
            ? h(
                "button",
                {
                  type: "button",
                  "data-key": `again-${row.id}`,
                  class: "btn btn-xs",
                  onClick: () => run(RUN_AGAIN, { id: row.id }),
                },
                tr("helpers.runAgain"),
              )
            : null,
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
  void tellCutTurn(ctx);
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
