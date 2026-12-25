// What a universal view's entries carry beyond their roles: the view's `fields` as lines under the
// title (attention, list, kanban, timeline), its actions as buttons where their `when` holds, and
// their keys. A line with `relative` or `since` changes with the clock alone: one timer waits for the
// earliest such change, a tick writes only the lines whose text changed, and a hidden or detached
// view holds no timer.
import type { UniversalAction, UniversalField } from "@endue-ai/bridge";
import {
  type ConditionScope,
  filledNothing,
  fillTemplate,
  type Lookup,
  offered,
  recordOf,
  type UniversalEnv,
  type UniversalRow,
} from "../universal";
import { element } from "./base";

/** What lines and actions read beside a row. */
export interface LineContext {
  env: UniversalEnv;
  scope: ConditionScope;
  /** The view's seen mark of a row. */
  seen(row: UniversalRow): boolean;
  /** The attention rule that kept a row, if any. */
  rule(row: UniversalRow): string | undefined;
  lookup: Lookup;
  /** A catalog message of the drawing app, or undefined. */
  message(id: string | undefined): string | undefined;
}

interface Line {
  node: HTMLElement;
  template: string;
  record: Record<string, unknown>;
  text: string;
}

/** The timer a view's lines wait on, and the lines it rewrites. */
export class Lines {
  #lines: Line[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  #due: number | undefined;
  #context: LineContext | undefined;

  /** Forget the lines drawn before; the next draw adds the current ones. */
  reset(context: LineContext): void {
    this.#lines = [];
    this.#context = context;
    this.#due = undefined;
  }

  /** The lines of `row` under its title, appended to `node`. */
  draw(node: HTMLElement, row: UniversalRow, fields: readonly UniversalField[]): void {
    const context = this.#context;
    if (!context || fields.length === 0) return;
    const rule = context.rule(row);
    const seen = context.seen(row);
    const record = recordOf(row, seen, rule);
    const box = element("div", { class: "entry-lines", part: "lines" });
    for (const field of fields) {
      if (!offered(field.when, row, { ...(rule ? { rule } : {}), seen }, context.scope)) continue;
      const template = context.message(field.valueMessage) ?? field.value;
      if (filledNothing(template, record)) continue;
      const filled = fillTemplate(template, record, context.env, context.lookup);
      const line = element("span", { class: "entry-line" });
      if (field.label) {
        const label = element("span", { class: "entry-line-label" });
        label.textContent = field.label;
        line.append(label);
      }
      const text = element("span", { class: "entry-line-text" });
      text.textContent = filled.text;
      line.append(text);
      box.append(line);
      this.#lines.push({ node: text, template, record, text: filled.text });
      this.wake(filled.changesAt);
    }
    if (box.childNodes.length > 0) node.append(box);
  }

  /** Note a time the view changes by the clock alone. */
  wake(at: number | undefined): void {
    if (at !== undefined) this.#due = Math.min(this.#due ?? Number.POSITIVE_INFINITY, at);
  }

  /** Wait for the earliest change, if the view is to be kept current. */
  arm(shown: boolean, now: () => number, tick: () => void): void {
    this.stop();
    if (!shown || this.#due === undefined) return;
    this.#timer = setTimeout(tick, Math.max(0, this.#due - now()));
  }

  stop(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  /** Fill every line again at `env`'s time; write the ones whose text changed. */
  refill(env: UniversalEnv): void {
    const context = this.#context;
    if (!context) return;
    this.#context = { ...context, env };
    this.#due = undefined;
    // A windowed row scrolled away takes its lines with it.
    this.#lines = this.#lines.filter((line) => line.node.isConnected);
    for (const line of this.#lines) {
      const filled = fillTemplate(line.template, line.record, env, context.lookup);
      if (filled.text !== line.text) {
        line.text = filled.text;
        line.node.textContent = filled.text;
      }
      this.wake(filled.changesAt);
    }
  }
}

/** The actions offered on a row, in the view's order. */
export function offeredActions(
  actions: readonly UniversalAction[],
  row: UniversalRow,
  context: Pick<LineContext, "scope" | "seen" | "rule">,
): UniversalAction[] {
  const rule = context.rule(row);
  const seen = context.seen(row);
  return actions.filter((action) =>
    offered(action.when, row, { ...(rule ? { rule } : {}), seen }, context.scope),
  );
}

/** One button per action, each running `run` with its action. */
export function actionButtons(
  actions: readonly UniversalAction[],
  title: (action: UniversalAction) => string,
  run: (action: UniversalAction) => void,
): HTMLElement | null {
  if (actions.length === 0) return null;
  const box = element("div", { class: "entry-actions", part: "actions" });
  for (const action of actions) {
    const button = element("button", { type: "button", class: "entry-action", tabindex: "-1" });
    button.setAttribute("data-command", action.command);
    button.textContent = title(action);
    if (action.key) button.setAttribute("aria-keyshortcuts", action.key);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      run(action);
    });
    box.append(button);
  }
  return box;
}

const MODIFIERS = new Set(["Mod", "Meta", "Control", "Ctrl", "Alt", "Shift"]);

/** Whether a key event is the combo `combo` (Mod+K, Shift+A, j, Enter). */
export function isCombo(combo: string, event: KeyboardEvent): boolean {
  const parts = combo === "+" ? ["+"] : combo.split("+");
  const key = parts.pop() ?? "";
  const mods = new Set(parts.filter((part) => MODIFIERS.has(part)));
  const ctrl = mods.has("Control") || mods.has("Ctrl");
  const meta = mods.has("Meta");
  const either = mods.has("Mod");
  const [metaKey, ctrlKey, altKey, shiftKey] = [
    !!event.metaKey,
    !!event.ctrlKey,
    !!event.altKey,
    !!event.shiftKey,
  ];
  if (either ? !(metaKey || ctrlKey) : metaKey !== meta || ctrlKey !== ctrl) return false;
  if (altKey !== mods.has("Alt")) return false;
  if (key.length === 1) {
    if (mods.has("Shift") !== shiftKey && /[a-z]/i.test(key)) return false;
    return event.key.toLowerCase() === key.toLowerCase();
  }
  return shiftKey === mods.has("Shift") && event.key === key;
}

/** Whether a key event comes from a field the person types in. */
export function typing(event: Event): boolean {
  for (const target of event.composedPath()) {
    const node = target as Partial<HTMLInputElement>;
    if (node.isContentEditable) return true;
    const tag = node.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const type = node.type ?? "text";
      if (!["button", "checkbox", "radio", "submit", "reset", "range"].includes(type)) return true;
    }
  }
  return false;
}
