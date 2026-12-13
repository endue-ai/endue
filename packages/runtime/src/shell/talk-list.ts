/**
 * The talk line's list (ADR 0555, ADR 0726, ADR 0732): what Enter can do with what is typed, drawn
 * over the line. Typed `@`, who the next line goes to (talk-choices.ts). Otherwise what the desk
 * finds (talk-find.ts): what holds the words whole stands first, then the line's own option ("Tell
 * Eris · …"), then the rest as it arrives. So the first row is what Enter does, and nothing that
 * arrives late changes it. A plain line that finds nothing lists nothing. With nothing typed the
 * list is what was run from here last, and none of it is chosen until an arrow moves to it. A row
 * the arrows chose stays the chosen one while rows arrive around it. While a question of Eris's
 * waits, the line is its answer and lists nothing.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import type { Attachments } from "./attachments";
import { fromPath } from "./attachments";
import type { ShellCtx } from "./context";
import { render } from "./dom";
import { agentChoices, type Choice, choiceRow, foundChoice } from "./talk-choices";
import { createFinder } from "./talk-find";

/** The line's own option for what is typed. */
export interface OwnChoice {
  choice: Choice;
  /** It is a plain turn: alone, it is no choice and lists nothing. */
  plain: boolean;
  /** It runs a gesture of its own (stop, undo): nothing else is offered beside it. */
  alone: boolean;
}

export interface TalkListDeps {
  /** The composer, which says when its list shows (`data-listed`). */
  el: HTMLElement;
  list: HTMLElement;
  input: HTMLInputElement;
  attached: Attachments;
  /** The core, for what apps published and this computer's index. */
  core?: BridgeClient | undefined;
  own(text: string): OwnChoice;
  /** Fold the line, emptied. */
  close(): void;
  /** Empty the line and leave it open, the caret in it. */
  clear(): void;
}

export interface TalkList {
  /** Draw the list for the line as it stands; its rows, shown or not. */
  draw(): Choice[];
  /** Enter, or Send: run the chosen row; with `mod`, what Mod+Enter does on it. */
  submit(mod?: boolean): void;
  /** An arrow: the chosen row moves by `by`, round the ends. */
  move(by: 1 | -1): void;
  /** The line opened. */
  opened(): void;
  dispose(): void;
}

export function mountTalkList(ctx: ShellCtx, deps: TalkListDeps): TalkList {
  const { el, list, input } = deps;
  const finder = createFinder(
    ctx,
    { core: deps.core, attach: (path) => void deps.attached.add([fromPath(path)]) },
    () => draw(),
  );
  const mod = ctx.platform === "mac" ? "⌘↵" : "Ctrl+↵";
  const asks = asksFor(ctx.store);
  /** The row the arrows chose, by what it is. */
  let moved: string | undefined;
  /** The row Enter runs now; -1 with none chosen. */
  let pick = -1;
  let rows: Choice[] = [];
  const found = (f: Parameters<typeof foundChoice>[0]) => foundChoice(f, finder.remember);

  /** The rows for `text`, whether they are a choice to show, and whether one is chosen at once. */
  const rowsFor = (text: string): { options: Choice[]; offered: boolean; first: boolean } => {
    if (!text.trim()) {
      finder.ask("");
      return { options: finder.recent().map(found), offered: true, first: false };
    }
    const who = agentChoices(ctx, text);
    if (who.length) return { options: who, offered: true, first: true };
    const own = deps.own(text);
    // While her question waits, the line is where it is answered (ADR 0725): a word of the answer
    // finds nothing to run in its place.
    if (asks.asked()) return { options: [own.choice], offered: false, first: true };
    if (own.alone) return { options: [own.choice], offered: !own.plain, first: true };
    finder.ask(text);
    const { strong, rest } = finder.found();
    return {
      options: [...strong.map(found), own.choice, ...rest.map(found)],
      offered: strong.length + rest.length > 0 || !own.plain,
      first: true,
    };
  };

  const draw = (): Choice[] => {
    const s = ctx.store.get().composer;
    const { options, offered, first } = s.open
      ? rowsFor(s.text)
      : { options: [], offered: false, first: true };
    const shown = offered ? options : [];
    rows = options;
    const kept = moved === undefined ? -1 : options.findIndex((o) => o.id === moved);
    if (kept < 0) moved = undefined;
    pick = kept >= 0 ? kept : first ? Math.min(0, options.length - 1) : -1;
    list.hidden = shown.length === 0;
    // The talk pill draws one tray around the list, its chips and itself (talk-over.css).
    el.toggleAttribute("data-listed", shown.length > 0);
    input.setAttribute("aria-expanded", String(shown.length > 0));
    input.setAttribute(
      "aria-activedescendant",
      shown.length && pick >= 0 ? `composer-option-${pick}` : "",
    );
    render(list, () =>
      shown.map((o, i) => choiceRow(o, i, i === pick, (held) => execute(o, held), mod)),
    );
    list.querySelector(".is-selected")?.scrollIntoView?.({ block: "nearest" });
    return options;
  };

  /** Run a row: the line folds after it, or stays open and empty for what to say (`stay`). */
  const execute = (o: Choice, held = false) => {
    const act = held && o.also ? o.also : o;
    moved = undefined;
    void act.run();
    if (act.stay) deps.clear();
    else deps.close();
  };

  return {
    draw,
    submit(held = false) {
      draw();
      const option = rows[pick];
      if (option) execute(option, held);
    },
    move(by) {
      draw();
      if (rows.length === 0) return;
      const at =
        pick < 0 ? (by > 0 ? 0 : rows.length - 1) : (pick + by + rows.length) % rows.length;
      moved = rows[at]?.id;
      ctx.store.set((s) => ({ composer: { ...s.composer, selected: at } }));
      draw();
    },
    opened: () => finder.open(),
    dispose: () => finder.dispose(),
  };
}
