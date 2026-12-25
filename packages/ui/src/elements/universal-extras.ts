// What desk-universal-view keeps for attention, fields and actions (ADR 0542): the seen marks, params
// and catalog the page hands it, the attention model last drawn and the rule that kept each entry,
// the lines that tick and the windowed lists. The element draws; this decides what goes on an entry
// and what a key runs.
import type {
  UniversalAction,
  UniversalOptions,
  UniversalType,
  UniversalView,
} from "@endue-ai/bridge";
import {
  type AttentionModel,
  attentionOf,
  type UniversalEnv,
  type UniversalRow,
  valueAt,
} from "../universal";
import { reflect } from "./base";
import { drawAttention } from "./universal-attention";
import { ChartPick } from "./universal-chart-pick";
import type { Drawing } from "./universal-draw";
import { Facets } from "./universal-facets";
import type { DeskUniversalActionDetail, DeskUniversalCommandDetail } from "./universal-head";
import {
  actionButtons,
  isCombo,
  type LineContext,
  Lines,
  offeredActions,
  typing,
} from "./universal-lines";
import { type RowWindow, rowWindow, WINDOW_FROM } from "./universal-window";
import { type UiWord, uiWord } from "./words";

type View = Omit<UniversalView, "source"> | null;
type Act = (action: UniversalAction, row: UniversalRow, item?: unknown) => void;
type Messages = (id: string, params?: Record<string, string | number>) => string | undefined;
const STATES: ReadonlySet<string> = new Set(["loading", "error", "denied"]);
/** The presentations that draw the view's fields under each entry's title. */
const LINED = new Set<UniversalType>(["attention", "list", "kanban", "timeline"]);

export class Extras {
  seen: ReadonlySet<string> = new Set();
  params: Record<string, unknown> = {};
  messages: Messages | null = null;
  model: AttentionModel | null = null;
  windows: RowWindow[] = [];
  #rules = new Map<string, string>();
  readonly #lines = new Lines();
  #context: LineContext | undefined;
  #focusButtons: HTMLElement | null = null;

  /** What the view's facets found, drawn on the cards and in the detail (ADR 0544). */
  readonly facets: Facets;

  /** A chart's picked x position (ADR 0887). */
  readonly chart: ChartPick;

  /** `host` fires what an action or key runs: `desk-action`, `desk-command`, `desk-facets`. */
  constructor(readonly host: HTMLElement) {
    this.chart = new ChartPick(host);
    const say = (id: string | undefined, params?: Record<string, string | number>) =>
      id ? this.messages?.(id, params) : undefined;
    this.facets = new Facets(host, say, this.act);
  }

  /** What a select carries in a view with actions: the first offered, the rule and the mark. */
  offer(row: UniversalRow, view: View): Partial<DeskUniversalActionDetail> {
    if (!view?.actions?.length || !this.#context) return {};
    const rule = this.#rules.get(row.key);
    const [action] = offeredActions(view.actions, row, this.#context);
    return { action, seen: this.seen.has(row.id), ...(rule ? { rule } : {}) };
  }

  /** Fire `desk-action` for `action` on `row`, or on a facet's `item` of it. */
  readonly act: Act = (action, row, item) => {
    const rule = this.#rules.get(row.key);
    const seen = this.seen.has(row.id);
    const detail: DeskUniversalActionDetail = { action, row, entry: row.entry, seen };
    if (rule) detail.rule = rule;
    if (item !== undefined) detail.item = item;
    this.#fire("desk-action", detail);
  };

  #fire(type: string, detail: unknown): void {
    this.host.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
  }

  /** A new drawing: the lists and lines of the last one are dropped. */
  begin(env: UniversalEnv, rows: readonly UniversalRow[]): LineContext {
    for (const each of this.windows) each.dispose();
    this.windows = [];
    this.model = null;
    this.facets.begin();
    this.#context = this.context(env, rows);
    this.#lines.reset(this.#context);
    return this.#context;
  }

  /** What lines, rules and actions read at `env`'s time. */
  context(env: UniversalEnv, rows: readonly UniversalRow[]): LineContext {
    const byId = new Map(rows.map((row) => [row.id, row]));
    return {
      env,
      scope: { now: env.now, params: this.params },
      seen: (row) => this.seen.has(row.id),
      rule: (row) => this.#rules.get(row.key),
      lookup: (ids, field) =>
        (Array.isArray(ids) ? ids : [ids])
          .map((id) => valueAt(byId.get(String(id))?.entry, field))
          .filter((value) => value !== undefined && value !== null && value !== "")
          .join(", "),
      message: (id) => (id ? this.messages?.(id) : undefined),
    };
  }

  /** `rows` into `list`: every one, or from WINDOW_FROM on only those in view of `scroller`. */
  place(
    list: HTMLElement,
    rows: readonly UniversalRow[],
    height: number,
    scroller: HTMLElement,
    one: (row: UniversalRow) => HTMLElement,
    drop: (node: HTMLElement) => void,
  ): void {
    if (rows.length < WINDOW_FROM) list.append(...rows.map(one));
    else {
      const draw = (i: number) => one(rows[i] as UniversalRow);
      this.windows.push(rowWindow(list, scroller, rows.length, height, draw, drop));
    }
  }

  /** Needs you over `rows`: the model kept for counts and the timer, drawn with `d`. */
  attention(
    rows: readonly UniversalRow[],
    options: UniversalOptions,
    env: UniversalEnv,
    d: Drawing,
    words: { empty: string; needs: string },
  ): HTMLElement {
    const seen = (row: UniversalRow) => this.seen.has(row.id);
    const model = attentionOf(rows, options.rules ?? [], {
      now: env.now,
      params: this.params,
      seen,
    });
    this.model = model;
    this.#rules = new Map([...model.needs, ...model.rest].map((e) => [e.row.key, e.rule]));
    const rest = (options.rules ?? []).filter((r) => r.counts === false).map((r) => r.id);
    const label = { needs: words.needs, rest: rest.join(", ") };
    return drawAttention(model, d, words.empty, label);
  }

  /** An entry's lines and facets, on an attention card its buttons; the detail's facet lists. */
  decorate(node: HTMLElement, row: UniversalRow, type: UniversalType, view: View): void {
    if (type === "detail") this.facets.list(node, row, view);
    if (!LINED.has(type)) return;
    this.#lines.draw(node, row, view?.fields ?? []);
    this.facets.card(node, row, view);
    if (type !== "attention") return;
    const buttons = this.buttons(row, view);
    if (buttons) node.append(buttons);
  }

  /**
   * The buttons on `focus` alone, where a presentation other than attention draws them only on the
   * entry in focus.
   */
  buttonsOn(focus: HTMLElement, row: UniversalRow, view: View): void {
    this.#focusButtons?.remove();
    this.#focusButtons = this.buttons(row, view);
    if (this.#focusButtons) focus.append(this.#focusButtons);
  }

  buttons(row: UniversalRow, view: View): HTMLElement | null {
    const context = this.#context;
    if (!context) return null;
    const offered = offeredActions(view?.actions ?? [], row, context);
    const title = (action: UniversalAction) =>
      context.message(action.titleMessage) ?? action.title ?? action.command;
    return actionButtons(offered, title, (action) => this.act(action, row));
  }

  /**
   * What a key does: an action's key on the row in focus fires `desk-action`, else a view key fires
   * `desk-command`; whether one ran (its default is then prevented). None while the person types.
   */
  keys(event: KeyboardEvent, view: View, row: UniversalRow | null): boolean {
    if (event.isComposing || typing(event) || !this.#context) return false;
    const actions = row ? offeredActions(view?.actions ?? [], row, this.#context) : [];
    const action = actions.find((each) => each.key && isCombo(each.key, event));
    const bound = action ? undefined : view?.keys?.find((each) => isCombo(each.key, event));
    if (action && row) this.act(action, row);
    else if (bound?.command) {
      const detail: DeskUniversalCommandDetail = { command: bound.command };
      if (bound.args !== undefined) detail.args = bound.args;
      this.#fire("desk-command", detail);
    } else return false;
    event.preventDefault();
    return true;
  }

  /** The status line (a busy source's words, else the empty words) and whether the body shows. */
  status(status: HTMLElement, body: HTMLElement, type: UniversalType, empty: boolean, view: View) {
    const state = this.host.getAttribute("state") ?? "";
    const busy = STATES.has(state);
    const text = busy
      ? (this.host.getAttribute("message") ?? uiWord(this.host, `view.${state}` as UiWord))
      : empty && type !== "attention"
        ? this.emptyText(view, uiWord(this.host, "nothing"))
        : "";
    status.textContent = text;
    status.hidden = !text;
    reflect(status, "data-state", text ? (busy ? state : "empty") : null);
    // A board's columns, a calendar's days and Needs you are worth seeing empty, a busy source never.
    const kept = type === "kanban" || type === "calendar" || type === "attention";
    body.hidden = empty && (busy || !kept);
  }

  /** The empty words: the app's message, the view's own, else the element's. */
  emptyText(view: View, fallback: string): string {
    const message = view?.emptyMessage ? this.messages?.(view.emptyMessage) : undefined;
    return message ?? view?.empty ?? fallback;
  }

  /**
   * Wait for the next change the clock alone makes, while `shown`: a line's text, or an entry
   * coming into Needs you, which `render` draws whole.
   */
  arm(shown: boolean, env: () => UniversalEnv, render: () => void): void {
    this.#lines.wake(this.model?.changesAt);
    const tick = () => {
      const now = env();
      if (this.model?.changesAt !== undefined && this.model.changesAt <= now.now) render();
      else {
        this.#lines.refill(now);
        this.#lines.wake(this.model?.changesAt);
        this.#lines.arm(shown, () => Date.now(), tick);
      }
    };
    this.#lines.arm(shown, () => Date.now(), tick);
  }

  stop(): void {
    this.#lines.stop();
  }
}
