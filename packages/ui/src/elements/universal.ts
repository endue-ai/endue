import type { UniversalData, UniversalType } from "@endue-ai/bridge";
import {
  type AttentionModel,
  kanbanOf,
  movedTo,
  rowsOf,
  type UniversalEnv,
  type UniversalRow,
} from "../universal";
import { activeIn, Base, element, reflect, shadow } from "./base";
import { Composer } from "./universal-compose";
import { universalCss } from "./universal-css";
import type { Drawing } from "./universal-draw";
import { Extras } from "./universal-extras";
import {
  type DeskUniversalMoveDetail,
  type DeskUniversalRangeDetail,
  type DeskUniversalSelectDetail,
  type DeskUniversalTypeDetail,
  type DeskUniversalViewSpec,
  drawSwitch,
  typeName,
} from "./universal-head";
import { keyMove } from "./universal-keys";
import { present } from "./universal-present";
import { followLanguage, type UiWord, uiLocale, uiWord } from "./words";

const STATES: ReadonlySet<string> = new Set(["loading", "error", "denied"]);
const TALK = new Set<UniversalType>(["chat", "agent"]);
type Entry = { node: HTMLElement; row: UniversalRow; lane: number };

/**
 * `<desk-universal-view>`: one universal view (ADR 0087) over a universal data document, drawn as a
 * timeline, calendar, kanban, list, text, chat or agent run. Set `view` (a UniversalView; its source is
 * not read) and `data` (UniversalData); attributes `type` (the presentation shown, else the view's),
 * `time-zone`, `locale`, `now` (RFC 3339), `state` (`loading`, `error`, `denied` draw `message`
 * instead of an empty body), `label`, `compose` (a composer without a send command) and `density`.
 *
 * Entries take focus one at a time: arrows, Home and End move; Enter, Space and a click fire
 * `desk-select`. On a board, Left and Right change column and Shift with them (or a drag) moves the
 * card: `desk-move`. The switcher fires `desk-type`, the calendar's buttons `desk-range`, and the
 * composer (Enter sends, Shift+Enter breaks the line) `desk-send`. Attention, `fields` and actions
 * read `seen` (entry ids), `params` and `messages` (the app's catalog); an action's button or key
 * fires `desk-action`, a view key `desk-command` (ADR 0542).
 */
export class DeskUniversalView extends Base {
  static readonly styles = universalCss;
  static readonly observedAttributes = [
    "type",
    "time-zone",
    "locale",
    "now",
    "state",
    "message",
    "label",
    "compose",
    "hidden",
  ];
  readonly #title = element("h2", { class: "title", part: "title" });
  readonly #switch = element("div", { role: "tablist", class: "switch" });
  readonly #status = element("div", { class: "status", role: "status", part: "status" });
  readonly #body = element("div", { class: "body", part: "body" });
  readonly #compose = new Composer(this);
  #view: DeskUniversalViewSpec | null = null;
  #data: UniversalData | null = null;
  #rows: UniversalRow[] = [];
  #entries: Entry[] = [];
  #active: string | null = null;
  #anchor: string | undefined;
  #dragging: UniversalRow | null = null;
  readonly #x = new Extras(this);

  constructor() {
    super();
    const head = element("div", { class: "head", part: "head" });
    head.append(this.#title, this.#switch);
    const view = element("div", { class: "view", part: "view" });
    view.append(head, this.#status, this.#body, this.#compose.node);
    shadow(this, universalCss, [view], { delegatesFocus: true });
    view.addEventListener("keydown", (event) => {
      // A view key (or an action's key on the entry in focus) from outside the entries.
      if (event.defaultPrevented || this.#entryAt(event.target)) return;
      this.#x.keys(event, this.#view, this.activeRow);
    });
    this.#body.addEventListener("keydown", this.#onKeyDown);
    this.#body.addEventListener("click", this.#onClick);
    followLanguage(this, () => this.#render());
    this.#render();
  }

  get view(): DeskUniversalViewSpec | null {
    return this.#view;
  }

  set view(view: DeskUniversalViewSpec | null) {
    this.#view = view;
    this.#anchor = undefined;
    this.#render();
  }

  get data(): UniversalData | null {
    return this.#data;
  }

  set data(data: UniversalData | null) {
    this.#data = data;
    this.#render();
  }

  /** The ids of the entries the person has seen (the view's `seen`). */
  get seen(): ReadonlySet<string> {
    return this.#x.seen;
  }

  set seen(ids: ReadonlySet<string>) {
    this.#x.seen = ids;
    this.#render();
  }

  /** The view's params, which conditions and rules read as {params.<name>}. */
  set params(params: Record<string, unknown>) {
    this.#x.params = params;
    this.#render();
  }

  /** The drawing app's messages, which valueMessage, titleMessage and emptyMessage read. */
  set messages(messages: ((id: string) => string | undefined) | null) {
    this.#x.messages = messages;
    this.#render();
  }

  /** What attention drew last: its entries, counts and next change; null for another type. */
  get attention(): AttentionModel | null {
    return this.#x.model;
  }

  /** The row in focus, or the first. */
  get activeRow(): UniversalRow | null {
    const found = this.#entries.find((entry) => entry.row.key === this.#active);
    return (found ?? this.#entries[0])?.row ?? null;
  }

  /** Move the focus to the next entry (1) or the one before (-1). */
  moveFocus(step: 1 | -1): void {
    const entry = this.#entries.find((each) => each.row.key === this.#active) ?? this.#entries[0];
    const move =
      entry && keyMove(this.#entries, entry, step > 0 ? "ArrowDown" : "ArrowUp", false, "line");
    if (entry) this.#focus(move && "focus" in move ? move.focus : entry);
  }

  /** The rows as drawn: the entries read through the maps. */
  get rows(): UniversalRow[] {
    return this.#rows;
  }

  /** The presentation shown now. */
  get type(): UniversalType {
    return (this.getAttribute("type") as UniversalType | null) ?? this.#view?.type ?? "list";
  }

  set type(type: UniversalType) {
    this.setAttribute("type", type);
  }

  /** The composer's text: what the person is writing, or what to put back after a failed send. */
  get draft(): string {
    return this.#compose.draft;
  }

  set draft(text: string) {
    this.#compose.draft = text;
  }

  /** The row a node of the view belongs to, or null: for a page's context menu. */
  entryOf(node: EventTarget | null): UniversalRow | null {
    return this.#entryAt(node)?.row ?? null;
  }

  /** Give focus to the entry with this key, when it is drawn. */
  focusEntry(key: string): void {
    const found = this.#entries.find((entry) => entry.row.key === key);
    if (found) this.#focus(found);
  }

  attributeChangedCallback(): void {
    this.#render();
  }

  connectedCallback(): void {
    this.#render();
  }

  disconnectedCallback(): void {
    this.#x.stop();
  }

  #env(): UniversalEnv {
    const now = Date.parse(this.getAttribute("now") ?? "");
    const zone = this.getAttribute("time-zone") ?? this.#view?.options?.zone;
    const locale = this.getAttribute("locale") ?? uiLocale(this);
    return {
      now: Number.isNaN(now) ? Date.now() : now,
      ...(zone ? { zone } : {}),
      ...(locale ? { locale } : {}),
    };
  }

  #render(): void {
    const root = this.shadowRoot;
    const hadFocus = !!root && !!activeIn(this) && this.#entryAt(root.activeElement) !== null;
    const env = this.#env();
    const view = this.#view;
    this.#rows = rowsOf(this.#data, { ...(view?.map ? { map: view.map } : {}), ...env });
    const type = this.type;
    this.#title.textContent = this.getAttribute("label") ?? view?.title ?? this.#data?.title ?? "";
    this.#title.hidden = !this.#title.textContent;
    drawSwitch(this, this.#switch, view, type, (each) => this.#switchTo(each));
    this.#entries = [];
    this.#x.begin(env, this.#rows);
    // A board's columns are lanes 0, 1, ...; every other presentation is one lane.
    let lane = -1;
    let drawn = false;
    const make = (row: UniversalRow, tag = "div") => {
      const node = element(tag, { class: "entry", role: "listitem", tabindex: "-1" });
      node.setAttribute("data-key", row.key);
      if (row.status) node.setAttribute("data-tone", row.tone);
      this.#entries.push({ node, row, lane: Math.max(lane, 0) });
      return node;
    };
    const drawing: Drawing = {
      make,
      lane: () => {
        lane += 1;
      },
      say: (key) => uiWord(this, key),
      place: (list, rows, height, fill) => {
        const one = (row: UniversalRow) => {
          const node = make(row);
          fill(node, row);
          // A row drawn on a later scroll gets its lines and buttons at once.
          if (drawn) this.#x.decorate(node, row, type, view);
          return node;
        };
        const drop = (node: HTMLElement) => {
          this.#entries = this.#entries.filter((entry) => entry.node !== node);
        };
        this.#x.place(list, rows, height, this.#body, one, drop);
      },
    };
    this.#body.replaceChildren(this.#draw(type, env, drawing));
    for (const entry of this.#entries) this.#x.decorate(entry.node, entry.row, type, view);
    drawn = true;
    this.#body.setAttribute("data-type", type);
    this.#drawStatus(type);
    const talk = TALK.has(type) && (!!view?.send || this.hasAttribute("compose"));
    const hint = view?.options?.placeholder ?? uiWord(this, "write");
    this.#compose.update(talk, uiWord(this, "view.send"), hint);
    const active =
      this.#entries.find((entry) => entry.row.key === this.#active) ?? this.#entries[0] ?? null;
    this.#active = active?.row.key ?? null;
    active?.node.setAttribute("tabindex", "0");
    if (active && type !== "attention") this.#buttonsOn(active);
    if (hadFocus && active) active.node.focus();
    const shown = this.isConnected && !this.hidden && !this.hasAttribute("now");
    this.#x.arm(
      shown,
      () => this.#env(),
      () => this.#render(),
    );
  }

  /** The buttons of the entry in focus, where a presentation draws them on no other entry. */
  #buttonsOn(entry: Entry): void {
    this.#x.buttonsOn(entry.node, entry.row, this.#view);
  }

  #draw(type: UniversalType, env: UniversalEnv, d: Drawing): HTMLElement {
    const options = this.#view?.options ?? {};
    return present(type, this.#rows, env, d, {
      options,
      empty: this.#view?.empty,
      active: this.#active,
      anchor: this.#anchor,
      range: (anchor, range) => {
        this.#anchor = anchor;
        this.#render();
        this.#fire("desk-range", { anchor, range } satisfies DeskUniversalRangeDetail);
      },
      drag: (row) => {
        this.#dragging = row;
      },
      drop: (group) => {
        const row = this.#dragging;
        this.#dragging = null;
        if (row) this.#move(row, group);
      },
      attention: () => {
        const empty = this.#x.emptyText(this.#view, uiWord(this, "nothing"));
        const words = { empty, needs: typeName(this, "attention") };
        return this.#x.attention(this.#rows, options, env, d, words);
      },
    });
  }

  #switchTo(type: UniversalType): void {
    if (type === this.type) return;
    this.setAttribute("type", type);
    this.#fire("desk-type", { type } satisfies DeskUniversalTypeDetail);
  }

  #fire(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
  }

  #drawStatus(type: UniversalType): void {
    const state = this.getAttribute("state") ?? "";
    const busy = STATES.has(state);
    const empty = this.#rows.length === 0;
    const text = busy
      ? (this.getAttribute("message") ?? uiWord(this, `view.${state}` as UiWord))
      : empty && type !== "attention"
        ? this.#x.emptyText(this.#view, uiWord(this, "nothing"))
        : "";
    this.#status.textContent = text;
    this.#status.hidden = !text;
    reflect(this.#status, "data-state", text ? (busy ? state : "empty") : null);
    // A board's columns, a calendar's days and Needs you are worth seeing empty, a busy source never.
    const kept = type === "kanban" || type === "calendar" || type === "attention";
    this.#body.hidden = empty && (busy || !kept);
  }

  #entryAt(node: EventTarget | null): Entry | null {
    for (let at = node as Node | null; at && at !== this.#body; at = at.parentNode) {
      const found = this.#entries.find((entry) => entry.node === at);
      if (found) return found;
    }
    return null;
  }

  #focus(entry: Entry): void {
    for (const each of this.#entries) each.node.setAttribute("tabindex", "-1");
    entry.node.setAttribute("tabindex", "0");
    this.#active = entry.row.key;
    if (this.type !== "attention") this.#buttonsOn(entry);
    entry.node.focus();
    entry.node.scrollIntoView?.({ block: "nearest" });
  }

  #select(entry: Entry): void {
    this.#focus(entry);
    const detail: DeskUniversalSelectDetail = { row: entry.row, entry: entry.row.entry };
    this.#fire("desk-select", { ...detail, ...this.#x.offer(entry.row, this.#view) });
  }

  #move(row: UniversalRow, to: string): void {
    if (row.group === to) return;
    const detail: DeskUniversalMoveDetail = { row, entry: row.entry, from: row.group, to };
    const event = new CustomEvent("desk-move", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail,
    });
    if (!this.dispatchEvent(event) || !this.#data) return;
    const focused = this.#entryAt(this.shadowRoot?.activeElement ?? null)?.row.key === row.key;
    this.#active = row.key;
    this.#data = movedTo(this.#data, row, to, this.#view?.map);
    this.#render();
    if (focused) this.focusEntry(row.key);
  }

  #onKeyDown = (event: KeyboardEvent): void => {
    const entry = this.#entryAt(event.target);
    if (!entry) return;
    this.#active = entry.row.key;
    if (this.#x.keys(event, this.#view, this.activeRow)) return;
    const type = this.type;
    const layout = type === "kanban" ? "board" : type === "calendar" ? "grid" : "line";
    const move = keyMove(this.#entries, entry, event.key, event.shiftKey, layout);
    if (!move) return;
    event.preventDefault();
    if ("select" in move) this.#select(entry);
    else if ("shift" in move) this.#shift(entry.row, move.shift);
    else this.#focus(move.focus);
  };

  /** Move a card to the column beside its own. */
  #shift(row: UniversalRow, step: -1 | 1): void {
    const columns = kanbanOf(this.#rows, this.#view?.options?.groups ?? []);
    const index = columns.findIndex((column) => column.group === row.group);
    const target = columns[index + step];
    if (target) this.#move(row, target.group);
  }

  #onClick = (event: MouseEvent): void => {
    const entry = this.#entryAt(event.target);
    if (entry) this.#select(entry);
  };
}
