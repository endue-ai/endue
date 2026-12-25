/**
 * The talk line's list (ADR 0555, ADR 0726, ADR 0732, ADR 0755): what Enter can do with what is
 * typed, drawn over the line. While the line asks something (one of many, or a command's values;
 * talk-question.ts), the list is that question's, under its title. Typed `@`, who the next line
 * goes to (talk-choices.ts). Otherwise what the desk finds (talk-find.ts): what holds the words
 * whole stands first, then the line's own option ("Tell Eris · …"), then the rest as it arrives. So
 * the first row is what Enter does, and nothing that arrives late changes it. A plain line that
 * finds nothing lists nothing. With nothing typed the list is what was run from here last, or the
 * answers to the question of Eris's that waits, and none of it is chosen until an arrow moves to
 * it. A row the arrows chose stays the chosen one while rows arrive around it. While her question
 * waits, a typed line is its answer and lists nothing.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import type { Attachments } from "./attachments";
import { fromPath } from "./attachments";
import type { ShellCtx } from "./context";
import { h, render } from "./dom";
import { askHints } from "./talk-ask";
import { agentChoices, type Choice, choiceRow, erisLead, foundChoice } from "./talk-choices";
import { createFinder } from "./talk-find";
import { createQuestions, type PickArgs } from "./talk-question";

/** One of many, asked on the line: what the palette's `desk.palette.pick` hands over (ADR 0755). */
export const PICK = "desk.shell.pick";

/** Whether the line can take a question now: not under a dialog, nor while an app holds its edge. */
export const lineTakes = (el: HTMLElement): boolean =>
  !el.ownerDocument.querySelector("dialog[open], .scrim") && !el.closest("[data-role-yielded]");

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
  /** Send `text` as a line: an answer picked from the list goes as if it were typed. */
  say(text: string): void;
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
  /** Escape: true when what the line asks took it (a question before, or out of the question). */
  escape(): boolean;
  /** The line opened. */
  opened(): void;
  /** The line folded: what it asked is cancelled. */
  folded(): void;
  dispose(): void;
}

export function mountTalkList(ctx: ShellCtx, deps: TalkListDeps): TalkList {
  const { el, list, input } = deps;
  const questions = createQuestions(ctx, { input, close: deps.close, changed: () => draw() });
  const finder = createFinder(
    ctx,
    {
      core: deps.core,
      attach: (path) => void deps.attached.add([fromPath(path)]),
      askArgs: (command) => questions.askArgs(command),
    },
    () => draw(),
  );
  const mod = ctx.platform === "mac" ? "⌘↵" : "Ctrl+↵";
  const asks = asksFor(ctx.store);
  /** The row the arrows chose, by what it is. */
  let moved: string | undefined;
  /** The row Enter runs now; -1 with none chosen. */
  let pick = -1;
  let rows: Choice[] = [];
  /** What the field said before the line asked something. */
  let saidBefore: string | undefined;
  const found = (f: Parameters<typeof foundChoice>[0]) => foundChoice(f, finder.remember);

  /**
   * The answers her question in front reads, as rows: picked, the answer's words go as the line
   * (ADR 0755). A tier 3 question's number is never a row: it is read off the screen and typed or
   * said; a task's question takes the person's own words.
   */
  const answers = (): Choice[] => {
    const front = asks.asked();
    if (!front) return [];
    const lang = ctx.store.get().lang;
    return askHints(front.ask, front.code)
      .filter(({ key }) => key !== "ask.hint.number" && key !== "ask.hint.reply")
      .map(({ key }) => {
        const words = erisText(lang, key);
        return {
          id: `answer:${key}`,
          label: words,
          lead: erisLead,
          does: ctx.tr("askAnswer"),
          run: () => deps.say(words),
        };
      });
  };

  /** The rows for `text`, whether they are a choice to show, and whether one is chosen at once. */
  const rowsFor = (text: string): { options: Choice[]; offered: boolean; first: boolean } => {
    if (questions.now()) return { options: questions.rows(text), offered: true, first: true };
    if (!text.trim()) {
      finder.ask("");
      // While her question waits, the empty line offers its answers, and nothing else.
      if (asks.asked()) return { options: answers(), offered: true, first: false };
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
    const asked = questions.now();
    rows = options;
    const kept = moved === undefined ? -1 : options.findIndex((o) => o.id === moved);
    if (kept < 0) moved = undefined;
    pick = kept >= 0 ? kept : first ? Math.min(0, options.length - 1) : -1;
    const listed = shown.length > 0 || asked !== undefined;
    list.hidden = !listed;
    // The talk pill draws one tray around the list, its chips and itself (talk-over.css).
    el.toggleAttribute("data-listed", listed);
    el.toggleAttribute("data-question", asked !== undefined);
    // The empty field says how to answer while the line asks; after, what it said before.
    if (asked) {
      saidBefore ??= input.placeholder;
      input.placeholder = asked.placeholder;
    } else if (saidBefore !== undefined) {
      input.placeholder = saidBefore;
      saidBefore = undefined;
    }
    input.setAttribute("aria-expanded", String(shown.length > 0));
    input.setAttribute(
      "aria-activedescendant",
      shown.length && pick >= 0 ? `composer-option-${pick}` : "",
    );
    // What is asked heads its rows: the question, and why the last answer was refused.
    const heading = asked
      ? h(
          "li",
          { class: "composer-heading", role: "presentation" },
          h("span", { class: "composer-question" }, asked.title),
          asked.why ? h("span", { class: "composer-why", role: "alert" }, asked.why) : null,
        )
      : null;
    render(list, () => [
      heading,
      ...shown.map((o, i) => choiceRow(o, i, i === pick, (held) => execute(o, held), mod)),
    ]);
    list.querySelector(".is-selected")?.scrollIntoView?.({ block: "nearest" });
    return options;
  };

  /** Run a row: the line folds after it, or stays open and empty for what to say (`stay`). */
  const execute = (o: Choice, held = false) => {
    const act = held && o.also ? o.also : o;
    moved = undefined;
    void act.run();
    if (o.keep && act === o) return;
    if (act.stay) deps.clear();
    else deps.close();
  };

  const offPick = ctx.runtime.commands.define(PICK, {
    title: () => ctx.tr("cmdPick"),
    owner: "desk.shell",
    keywords: ["pick", "choose", "고르기"],
    // `{ declined: true }` where the line cannot ask (under a dialog): the palette's window asks.
    run: async (args) => {
      if (!lineTakes(el)) return { declined: true };
      const a = (args ?? {}) as Partial<PickArgs> & { items?: unknown };
      const items = (Array.isArray(a.items) ? a.items : []).flatMap((item) => {
        const i = item as { id?: unknown; label?: unknown; detail?: unknown };
        if (i?.id === undefined || i.id === null) return [];
        const id = String(i.id);
        return [
          {
            id,
            label: typeof i.label === "string" ? i.label : id,
            ...(typeof i.detail === "string" && i.detail ? { detail: i.detail } : {}),
          },
        ];
      });
      const id = await questions.pick({
        items,
        ...(typeof a.title === "string" ? { title: a.title } : {}),
        ...(a.free === true ? { free: true } : {}),
        ...(typeof a.query === "string" ? { query: a.query } : {}),
        ...(typeof a.placeholder === "string" ? { placeholder: a.placeholder } : {}),
      });
      return { id };
    },
  });

  return {
    draw,
    submit(held = false) {
      draw();
      const option = rows[pick];
      if (option) execute(option, held);
      // A question that takes free text, with nothing listed: what was typed is the answer.
      else if (questions.now()) questions.typed(input.value);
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
    escape: () => questions.escape(),
    opened: () => finder.open(),
    folded: () => questions.folded(),
    dispose: () => {
      offPick();
      questions.dispose();
      finder.dispose();
    },
  };
}
