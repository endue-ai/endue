/**
 * What the talk line asks the person (ADR 0755): one of many (`desk.shell.pick`, which the
 * palette's `desk.palette.pick` hands over when the desk has the line), or a command's values
 * (talk-args.ts). While a question is asked it is the list's: its title heads the list, its choices
 * are the rows, narrowed by what is typed, the first chosen, and a question that takes free text
 * offers what was typed as its first row. Enter answers, Escape steps back one value, then out;
 * the line folding cancels it. What the line held before comes back after. Without the line's DOM.
 */
import type { CommandInfo } from "../commands";
import { CommandError } from "../commands";
import { runGesture } from "../gesture";
import type { ShellCtx } from "./context";
import { icon } from "./icons";
import { type Asking, answer, back, given, start, type Why } from "./talk-args";
import type { Choice } from "./talk-choices";
import { better, rate } from "./talk-rank";

/** One of many, as `desk.palette.pick` takes it. */
export interface PickItem {
  id: string;
  label: string;
  detail?: string;
}

export interface PickArgs {
  title?: string;
  items: PickItem[];
  /** What was typed may be the answer, not only a listed item. */
  free?: boolean;
  /** The text the line starts with: a rename's old name. */
  query?: string;
  /** What the empty field says: an example of the answer. */
  placeholder?: string;
}

/** The question asked now, as the list heads it. */
export interface Asked {
  title: string;
  /** What the field says while it is empty: how to answer. */
  placeholder: string;
  /** Why the last answer was refused. */
  why?: string;
}

export interface QuestionDeps {
  input: HTMLInputElement;
  /** Fold the line, emptied. */
  close(): void;
  /** Draw the list again. */
  changed(): void;
}

export interface Questions {
  now(): Asked | undefined;
  /** The rows for what is typed, best first. */
  rows(text: string): Choice[];
  /** Enter with no row: what was typed is the answer, or the question says why not. */
  typed(text: string): void;
  /** Escape: true when the question took it. */
  escape(): boolean;
  /** The line folded: what is asked is cancelled. */
  folded(): void;
  /** Ask one of many; resolves with the id picked, rejects with `cancelled`. */
  pick(args: PickArgs): Promise<string>;
  /** Ask `command`'s values one at a time, then run it with them. */
  askArgs(command: CommandInfo): void;
  dispose(): void;
}

interface Current {
  title: string;
  placeholder: string;
  items: PickItem[];
  free: boolean;
  why?: string;
  answer(text: string): void;
  /** Escape: true to stay on the line (a question before), false to leave it. */
  escape(): boolean;
  cancel(): void;
}

const cancelled = () => new CommandError("cancelled", "nothing was picked");

/** The items that match `query`, best first; all of them, in order, with nothing typed. */
export function matching(query: string, items: PickItem[]): PickItem[] {
  if (query.trim() === "") return items;
  const rated = items
    .map((item, index) => ({ item, index, ...rate(query, item.label, [item.id]) }))
    .filter((r) => r.score > 0);
  const whole = rated.some((r) => r.whole) ? rated.filter((r) => r.whole) : rated;
  return whole.sort(better).map((r) => r.item);
}

export function createQuestions(ctx: ShellCtx, deps: QuestionDeps): Questions {
  const { input } = deps;
  let current: Current | undefined;
  /** What the line held before the first question, to give back after the last. */
  let draft: string | undefined;

  /** Put `text` in the line, open, the caret in it. */
  const show = (text: string) => {
    input.value = text;
    ctx.store.set({ composer: { open: true, text, selected: 0 } });
    input.focus();
    deps.changed();
  };
  /** Ask `next`, the line keeping what it held before the first question. */
  const ask = (next: Current, text: string) => {
    if (current) current.cancel();
    else draft = input.value;
    current = next;
    show(text);
  };
  /** The question is over: the line gives back what it held, or folds. */
  const done = () => {
    current = undefined;
    const back = draft ?? "";
    draft = undefined;
    if (back) show(back);
    else deps.close();
  };
  const why = (w: Why) =>
    w.key === "askPick"
      ? ctx.tr("askPick", { title: w.title, choices: w.choices })
      : ctx.tr(w.key, { title: w.title });

  /** The question `asking` asks now, its answers moving to the next or running the command. */
  const askArg = (asking: Asking, label: string, refused?: Why) => {
    const question = asking.questions[asking.at];
    if (!question) return;
    const next: Current = {
      title: `${label} · ${question.title}`,
      placeholder: question.pick ? ctx.tr("askNarrow") : question.title,
      items: (question.pick ?? []).map((value) => ({ id: value, label: value })),
      free: !question.pick,
      ...(refused ? { why: why(refused) } : {}),
      answer: (text) => {
        const step = answer(asking, text);
        if (step.run !== undefined) {
          done();
          void runGesture(ctx.runtime, step.run, step.args);
        } else if (step.why) {
          if (current) current.why = why(step.why);
          deps.changed();
        } else {
          current = undefined;
          askArg(step.asking, label);
          show(given(step.asking));
        }
      },
      escape: () => {
        const before = back(asking);
        if (!before) return false;
        current = undefined;
        askArg(before, label);
        show(given(before));
        return true;
      },
      cancel: () => {},
    };
    current = next;
  };

  return {
    now: () =>
      current && {
        title: current.title,
        placeholder: current.placeholder,
        ...(current.why ? { why: current.why } : {}),
      },
    rows(text) {
      const q = current;
      if (!q) return [];
      const typed = text.trim();
      const row = (item: PickItem): Choice => ({
        id: `item:${item.id}`,
        label: item.label,
        ...(item.detail ? { detail: item.detail } : {}),
        does: ctx.tr("askChoose"),
        keep: true,
        run: () => q.answer(item.id),
      });
      const rows = matching(text, q.items).map(row);
      if (q.free && typed && !q.items.some((item) => item.id === typed))
        rows.unshift({
          id: "item:typed",
          label: ctx.tr("askUse", { x: typed }),
          lead: () => icon("raise", 16),
          does: ctx.tr("askChoose"),
          keep: true,
          run: () => q.answer(text),
        });
      return rows;
    },
    typed(text) {
      current?.answer(text);
    },
    escape() {
      const q = current;
      if (!q) return false;
      if (q.escape()) return true;
      current = undefined;
      q.cancel();
      done();
      return true;
    },
    folded() {
      const q = current;
      if (!q) return;
      current = undefined;
      draft = undefined;
      q.cancel();
    },
    pick(args) {
      return new Promise<string>((resolve, reject) => {
        const next: Current = {
          title: args.title || ctx.tr("askPickOne"),
          placeholder:
            args.placeholder ||
            ctx.tr(args.items.length === 0 ? "askType" : args.free ? "askOrType" : "askNarrow"),
          items: args.items,
          free: args.free === true,
          answer: (id) => {
            done();
            resolve(id);
          },
          escape: () => false,
          cancel: () => reject(cancelled()),
        };
        ask(next, args.query ?? "");
      });
    },
    askArgs(command) {
      const asking = start({
        id: command.id,
        label: command.title,
        argsSchema: command.argsSchema,
      });
      if (asking.questions.length === 0) {
        void runGesture(ctx.runtime, command.id);
        return;
      }
      if (current) current.cancel();
      else draft = "";
      askArg(asking, command.title);
      show(given(asking));
    },
    dispose() {
      current?.cancel();
      current = undefined;
    },
  };
}
