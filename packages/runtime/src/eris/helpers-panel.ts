import { productText } from "@endue-ai/ui";
import type { ShellCtx } from "../shell/context";
import { h, render } from "../shell/dom";
import { dialogBody, dialogFoot, dialogHead } from "../shell/question";
import { openTalk } from "../system/endue-open";
import { erisText } from "./copy";
import { defineDelegation, HELPERS, type Helper, helperRows, helperStateLabel } from "./delegation";
import { CLEAR, RUN_AGAIN } from "./delegation-store";
import { prose } from "./prose";
import { helperNote } from "./turn-helpers";

/** Past this many characters or lines a part shows folded: an instruction, then a reply. */
interface Long {
  chars: number;
  lines: number;
}
const TASK_LONG: Long = { chars: 180, lines: 3 };
const ANSWER_LONG: Long = { chars: 480, lines: 8 };
export const isLong = (text: string, long: Long) =>
  [...text].length > long.chars || text.split("\n").length > long.lines;

/**
 * Eris's agents (`desk.eris.helpers`): each task she handed, its agent and how it stands, what she
 * asked and what came back. A long instruction or reply shows its first lines with a button that
 * unfolds it, so one long reply does not push the rest out of sight.
 */
export function mountHelpers(root: HTMLElement, ctx: ShellCtx) {
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(ctx.store.get().lang, key);
  /** The whole reply, or why the task did not finish. */
  const note = (row: Helper) => {
    const said = helperNote(row);
    return !said ? "" : "key" in said ? tr(said.key) : row.text;
  };
  // The desk's own words name endue AI with its mark; an agent's answer stays as it said it, its
  // lists, code and tables kept (`prose.ts`).
  const helperAnswer = (row: Helper) => {
    const said = helperNote(row);
    if (said && "key" in said)
      return h("p", { class: "eris-helper-answer" }, productText(tr(said.key)));
    return h("div", { class: "eris-helper-answer eris-prose" }, prose(document, note(row)));
  };
  const title = h("h2", { id: "eris-helpers-heading", class: "desk-dialog-title" });
  const rows = h("ul", { class: "eris-helper-list" });
  const empty = h("p", { class: "desk-hint" });
  const close = h("button", {
    type: "button",
    class: "desk-btn",
    "data-key": "eris-helpers-close",
    onClick: () => dialog.close(),
  });
  const run = (id: string, args?: unknown) =>
    void ctx.runtime.commands.run(id, args).catch(() => {});
  const more = h("button", {
    type: "button",
    class: "desk-btn is-start",
    "data-key": "eris-helpers-more",
    onClick: () => run(HELPERS, { more: true }),
  });
  const clear = h("button", {
    type: "button",
    class: "desk-btn",
    "data-key": "eris-helpers-clear",
    onClick: () => run(CLEAR),
  });
  const dialog = h(
    "dialog",
    { class: "dialog desk-dialog eris-helpers-panel", "aria-labelledby": title.id },
    dialogHead(title),
    dialogBody(empty, rows),
    dialogFoot(more, clear, close),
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
                  class: "desk-btn is-xs",
                  onClick: (e: MouseEvent) =>
                    openTalk(ctx, { url: href, ...(row.agent ? { agent: row.agent } : {}) }, e),
                },
                tr("turn.conversation"),
              )
            : null;
        const again =
          row.batch && ["interrupted", "failed", "stopped"].includes(row.state)
            ? h(
                "button",
                {
                  type: "button",
                  "data-key": `again-${row.id}`,
                  class: "desk-btn is-xs",
                  onClick: () => run(RUN_AGAIN, { id: row.id }),
                },
                tr("helpers.runAgain"),
              )
            : null;
        const said = note(row);
        return h(
          "li",
          { "data-job": row.id, "data-state": row.state },
          h(
            "div",
            { class: "eris-helper-head" },
            h("strong", { class: "eris-helper-name" }, row.name),
            h(
              "span",
              { class: "desk-hint eris-helper-meta" },
              productText(
                `${tr(row.source === "local" ? "helpers.local" : "helpers.cloud")} · ${tr(helperStateLabel(row.state))}`,
              ),
            ),
          ),
          ...folding(`${row.id}:task`, row.task, TASK_LONG, () =>
            h("p", { class: "eris-helper-task" }, row.task),
          ),
          ...(said ? folding(`${row.id}:answer`, said, ANSWER_LONG, () => helperAnswer(row)) : []),
          link || again ? h("div", { class: "eris-helper-actions" }, link, again) : null,
        );
      }),
    );
  }
  /**
   * A long instruction or reply shows its first lines, folded, with a button that unfolds it whole
   * and folds it again; it stays as the person left it while the list is drawn again.
   */
  const opened = new Set<string>();
  const folding = (key: string, text: string, long: Long, part: () => HTMLElement) => {
    const el = part();
    if (!isLong(text, long)) return [el];
    const open = opened.has(key);
    el.classList.add("eris-helper-fold");
    if (!open) el.dataset.folded = "";
    const toggle = h(
      "button",
      {
        type: "button",
        class: "desk-btn desk-btn-quiet is-xs eris-helper-toggle",
        "data-key": `fold-${key}`,
        "aria-expanded": String(open),
        onClick: () => {
          if (opened.has(key)) opened.delete(key);
          else opened.add(key);
          draw();
        },
      },
      tr(open ? "helpers.fold" : "helpers.unfold"),
    );
    return [el, toggle];
  };
  const show = () => {
    if (!dialog.open) {
      root.append(dialog);
      dialog.showModal();
      close.focus();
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
