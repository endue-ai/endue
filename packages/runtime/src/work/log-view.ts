/**
 * What she does in a folder, in her turn's card under the folder's row (ADR 0892): her steps in
 * their order (`log-step.ts`), the programs she runs with what they print, and the files her work
 * changed, with an Undo of this one turn once it is over, and why when nothing could go back. While
 * she works the newest steps show;
 * once she is done they fold into the row, which opens and folds them. A program that still runs
 * stays in sight either way.
 */
import type { BrainStep } from "../bridge/types";
import { rowTitle } from "../eris/row-words";
import type { Row } from "../eris/turn-model";
import { REDO_HERS, UNDO_HERS } from "../eris/undo-intent";
import { failureLine } from "../failure";
import type { ShellCtx } from "../shell/context";
import { type Child, h, render } from "../shell/dom";
import { icon } from "../shell/icons";
import { workText } from "./copy";
import { type ChangedFile, type Entry, WorkLog } from "./log";
import { callStep, programStep, type StepView, type Words } from "./log-step";
import { workFor } from "./state";
import "./log.css";

/** The steps that show while she works; the earlier ones open with a press. */
const NEWEST = 5;
/** The changed files that show before a press for the rest. */
const FILES = 5;

export interface WorkLogView {
  readonly el: HTMLElement;
  /** The folder's row, drawn over the log; none where she has not worked in a folder. */
  head(row: HTMLElement | null): void;
  /** What that row says: what she does there now, or how many steps it took. */
  said(row: Row): string;
  /** The folder's name, for the row. */
  folder(): string | undefined;
  /** `listener` hears when the log takes more room. */
  grew(listener: () => void): void;
  begin(): void;
  /** The turn has its id: the core names it in what it tells of programs and files. */
  named(turn: string): void;
  step(step: BrainStep): void;
  end(): void;
  /** Open the steps, or fold them. */
  toggle(): void;
  dispose(): void;
}

/** Make `parent`'s children `els`, moving none that stays: a press or the keyboard may be on it. */
function hold(parent: Element, els: readonly Element[]): void {
  const stay = new Set(els);
  for (const child of [...parent.children]) if (!stay.has(child)) child.remove();
  els.forEach((el, at) => {
    const there = parent.children[at] ?? null;
    if (there !== el) parent.insertBefore(el, there);
  });
}

/** `src/app.ts` as its name and the folder it is in. */
const parts = (path: string): [string, string] => {
  const cut = path.lastIndexOf("/");
  return [path.slice(cut + 1), path.slice(0, Math.max(cut, 0))];
};

export function mountWorkLog(ctx: Pick<ShellCtx, "store" | "runtime">): WorkLogView {
  const work = workFor(ctx.store);
  const log = new WorkLog();
  const tr: Words = (key, params) => workText(ctx.store.get().lang, key, params);
  /** The folder the turn works in, or worked in before the person took it back. */
  let where = work.now().folder;
  let open = false;
  /** Whether the changed files show, once the person said; until then they do when she is done. */
  let listed: boolean | undefined;
  let whole = false;
  let busy = false;
  /** What she said of an Undo that took nothing back. */
  let kept = "";
  let failure: unknown;
  let heard = () => {};

  const head = h("ul", { class: "work-head" });
  const earlier = h("button", {
    class: "btn btn-xs work-earlier",
    type: "button",
    onClick: () => toggle(),
  });
  const steps = h("ol", { class: "work-steps" });
  const files = h("div", { class: "work-changed" });
  const el = h("section", { class: "work-log", hidden: true }, head, earlier, steps, files);

  const views = new Map<string, { program: boolean; view: StepView }>();
  const viewOf = (entry: Entry): StepView => {
    const program = entry.program !== undefined;
    let known = views.get(entry.callId);
    if (known?.program !== program) {
      const stop = (runId: string) => void work.stop(runId);
      known = { program, view: program ? programStep(tr, stop, () => heard()) : callStep(tr) };
      views.set(entry.callId, known);
    }
    known.view.draw(entry);
    return known.view;
  };

  const drawSteps = () => {
    const all = log.entries();
    const from = open ? 0 : log.over() ? all.length : Math.max(all.length - NEWEST, 0);
    const shown = all.filter((entry, at) => at >= from || entry.program?.running);
    hold(
      steps,
      shown.map((entry) => viewOf(entry).el),
    );
    steps.hidden = shown.length === 0;
    steps.setAttribute("aria-label", tr("log.label"));
    const hidden = all.length - shown.length;
    earlier.hidden = open || log.over() || hidden === 0;
    earlier.textContent = tr("log.earlier", { count: hidden });
    const main = head.querySelector(".turn-row-main");
    main?.setAttribute("aria-expanded", String(open));
    const chevron = h(
      "span",
      { class: "work-chevron" },
      icon(open ? "chevron-down" : "chevron-right", 12),
    );
    main?.querySelector(".work-chevron")?.remove();
    main?.append(chevron);
  };

  /** The file on the desk, in the app that opens its kind. */
  const show = (file: ChangedFile) => {
    const path = file.to ?? file.path;
    const full = /^[~/]/.test(path) || !where ? path : `${where.path}/${path}`;
    void ctx.runtime.commands.run("desk.files.open", { path: full }).catch(() => {});
  };
  const counts = (added: number, removed: number) =>
    [added > 0 && `+${added}`, removed > 0 && `−${removed}`].filter(Boolean).join(" ");
  const became = (file: ChangedFile) => {
    if (file.change === "added") return tr("log.added");
    if (file.change === "deleted") return tr("log.deleted");
    return file.change === "moved" && file.to ? tr("log.moved", { to: file.to }) : "";
  };
  const fileEl = (file: ChangedFile) => {
    const [name, folder] = parts(file.path);
    // Where it went says more than where it was.
    const place = file.change === "moved" ? null : h("span", { class: "work-file-in" }, folder);
    const inside: Child[] = [
      h("span", { class: "work-file-name" }, name),
      place,
      h("span", { class: "work-file-became" }, became(file)),
      h("span", { class: "work-file-said" }, counts(file.added, file.removed)),
    ];
    const gone = file.change === "deleted" || log.undone();
    return h(
      "li",
      {},
      gone
        ? h("div", { class: "work-file", title: file.path }, inside)
        : h(
            "button",
            {
              class: "menu-item work-file",
              type: "button",
              title: file.path,
              "data-key": `work-file-${file.path}`,
              onClick: () => show(file),
            },
            inside,
          ),
    );
  };
  /** Take back what this turn changed, or do it again; the card says why when it could not. */
  const undo = async () => {
    const turn = log.turn();
    if (!turn || busy) return;
    busy = true;
    kept = "";
    failure = undefined;
    drawFiles();
    const back = log.undone();
    let missed: unknown;
    const ran = ctx.runtime.commands.run(back ? REDO_HERS : UNDO_HERS, { turn });
    const did = (await ran.catch((error: unknown) => {
      missed = error;
    })) as { done?: boolean; said?: string } | undefined;
    busy = false;
    if (log.turn() === turn) {
      if (did?.done) log.undid(!back);
      else kept = did?.said ?? "";
      failure = missed;
    }
    drawFiles();
    heard();
  };
  let drawn = "";
  const drawFiles = () => {
    const all = log.files();
    const { lang } = ctx.store.get();
    const news = [lang, all, log.changed(), log.over(), log.undone(), listed, whole, busy, kept];
    const key = JSON.stringify([...news, log.undoable(), failure === undefined || String(failure)]);
    if (key === drawn) return;
    drawn = key;
    files.hidden = log.changed() === 0;
    const unfolded = listed ?? log.over();
    const shown = whole ? all : all.slice(0, FILES);
    const sum = (of: "added" | "removed") => all.reduce((n, file) => n + file[of], 0);
    const fold = h(
      "button",
      {
        class: "btn btn-xs work-fold",
        type: "button",
        "aria-expanded": String(unfolded),
        "data-key": "work-files",
        onClick: () => {
          listed = !unfolded;
          drawFiles();
          heard();
        },
      },
      icon(unfolded ? "chevron-down" : "chevron-right", 12),
      tr("log.files", { count: log.changed() }),
      h("span", { class: "work-file-said" }, counts(sum("added"), sum("removed"))),
      log.undone() && h("span", { class: "work-file-said" }, tr("log.undone")),
    );
    const back = h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        disabled: busy,
        "data-key": "work-undo",
        onClick: () => void undo(),
      },
      tr(log.undone() ? "log.redo" : "log.undo"),
    );
    // Files the core did not name are counted, not listed: a press shows those it named.
    const more = all.length - shown.length;
    const rest = h(
      "button",
      {
        class: "btn btn-xs work-earlier",
        type: "button",
        "data-key": "work-files-more",
        onClick: () => {
          whole = true;
          drawFiles();
          heard();
        },
      },
      tr("log.more", { count: more }),
    );
    render(files, () => [
      h("div", { class: "work-changed-head" }, fold, log.over() && log.undoable() && back),
      kept && h("p", { class: "work-kept", role: "status" }, kept),
      failure !== undefined &&
        failureLine({
          title: tr(log.undone() ? "log.redoFailed" : "log.undoFailed"),
          error: failure,
        }),
      unfolded && h("ul", { class: "work-files" }, shown.map(fileEl)),
      unfolded && more > 0 && rest,
    ]);
  };
  const draw = () => {
    drawSteps();
    drawFiles();
    heard();
  };
  const toggle = () => {
    open = !open;
    draw();
  };
  const off = work.hear(({ event, data }) => {
    const mine = event === "work.run" ? log.run(data as never) : log.wrote(data as never);
    if (mine) draw();
  });

  return {
    el,
    head(row) {
      el.hidden = row === null;
      head.replaceChildren(...(row ? [row] : []));
      if (row) drawSteps();
    },
    said: (row) =>
      row.state === "done" ? tr("log.steps", { count: log.entries().length }) : rowTitle(row),
    folder: () => where?.name,
    grew(listener) {
      heard = listener;
    },
    begin() {
      log.begin();
      views.clear();
      where = work.now().folder;
      open = false;
      listed = undefined;
      whole = false;
      kept = "";
      failure = undefined;
      draw();
    },
    named: (turn) => log.named(turn),
    step(step) {
      // She may have been given a folder in this very turn.
      if (log.step(step)) where = work.now().folder ?? where;
      else return;
      draw();
    },
    end() {
      log.end();
      draw();
    },
    toggle,
    dispose: off,
  };
}
