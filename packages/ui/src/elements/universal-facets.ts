// What desk-universal-view draws of a view's facets (ADR 0544): on each card its count form (the
// facet's title and number, or its text, and a thin bar with `full`), in the detail its list form
// (the kept items as rows with the facet's actions) and one line naming the sources that are off.
// The page's loader asks the sources; the element says which entries are in view (`desk-facets`,
// once a frame) and is handed what each found (`facets`), which it writes in place.
import type {
  UniversalAction,
  UniversalEntry,
  UniversalFacet,
  UniversalView,
} from "@endue-ai/bridge";
import type { UniversalRow } from "../universal";
import { element } from "./base";
import { uiLocale } from "./words";

/** What one facet found for one entry, as the page's loader hands it. */
export interface FacetFound {
  id: string;
  count: number;
  value: number | null;
  values: readonly string[];
  answer?: unknown;
  items: readonly { title: string; detail: string; item: unknown }[];
}

/** Every entry's facets by its key, and the facets that are off. */
export interface FacetValues {
  values: ReadonlyMap<string, readonly FacetFound[]>;
  off: readonly string[];
}

/** `desk-facets`: the entries in view now, by the key each is drawn with. */
export type DeskUniversalFacetsDetail = { entries: { key: string; entry: UniversalEntry }[] };

type View = Omit<UniversalView, "source"> | null;
type Say = (id: string | undefined, params?: Record<string, string | number>) => string | undefined;
type Act = (action: UniversalAction, row: UniversalRow, item?: unknown) => void;
interface Drawn {
  node: HTMLElement;
  box: HTMLElement;
  row: UniversalRow;
  facets: readonly UniversalFacet[];
  list: boolean;
}

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;
/** Once the drawing in hand is done: a burst of draws says what is in view once. */
const soon = (run: () => void) => setTimeout(run, 0);

/** The line naming the sources that are off, when the app's catalog has no `facets.off`. */
const OFF: Record<string, string> = {
  en: "Not shown while off: {sources}",
  ko: "꺼져 있어 표시하지 않음: {sources}",
  ja: "オフのため表示していません: {sources}",
  zh: "已关闭，未显示：{sources}",
  fr: "Non affiché car désactivé : {sources}",
  de: "Nicht angezeigt, weil aus: {sources}",
};

/** The language of the nearest `[lang]` around `node`, or of the page; English without one. */
function languageOf(node: Element): string {
  // Some hosts (and the elements' test DOM) lack closest or a document element.
  const near = typeof node.closest === "function" ? node.closest("[lang]") : null;
  const lang = near?.getAttribute("lang") ?? node.ownerDocument?.documentElement?.lang ?? "";
  return lang.toLowerCase().split("-")[0] ?? "";
}

/** The value at a dotted path. */
const at = (value: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined),
      value,
    );

/** The name of a facet's source: the app's `source.<provider>` message, else the provider. */
export const providerOf = (command: string) => command.split(".").slice(0, -1).join(".") || command;

export class Facets {
  #state: FacetValues | null = null;
  #drawn: Drawn[] = [];
  #visible = new Set<Element>();
  #observer: IntersectionObserver | null = null;
  #due = false;

  constructor(
    readonly host: HTMLElement,
    readonly say: Say,
    readonly act: Act,
  ) {
    if (typeof IntersectionObserver === "function")
      this.#observer = new IntersectionObserver((seen) => {
        for (const each of seen)
          if (each.isIntersecting) this.#visible.add(each.target);
          else this.#visible.delete(each.target);
        this.#announce();
      });
  }

  /** A new drawing: the cards drawn before are forgotten. */
  begin(): void {
    this.#drawn = [];
    this.#visible.clear();
    this.#observer?.disconnect();
  }

  /** What the loader found: every box drawn is written again in place. */
  update(state: FacetValues | null): void {
    this.#state = state;
    this.#drawn = this.#drawn.filter((d) => d.node.isConnected);
    for (const drawn of this.#drawn) this.#fill(drawn);
  }

  /** The count form under a card's lines. */
  card(node: HTMLElement, row: UniversalRow, view: View): void {
    this.#add(node, row, view, false, (box) => node.append(box));
  }

  /** The list form below the detail of `head`'s entry. */
  list(head: HTMLElement, row: UniversalRow, view: View): void {
    this.#add(head, row, view, true, (box) => (head.parentElement ?? head).append(box));
  }

  #add(
    node: HTMLElement,
    row: UniversalRow,
    view: View,
    list: boolean,
    put: (box: HTMLElement) => void,
  ) {
    const facets = view?.facets ?? [];
    if (facets.length === 0) return;
    const box = element(
      "div",
      list
        ? { class: "facet-lists", part: "facet-lists" }
        : { class: "entry-facets", part: "facets" },
    );
    const drawn = { node, box, row, facets, list };
    this.#drawn.push(drawn);
    this.#fill(drawn);
    put(box);
    this.#observer?.observe(node);
    this.#announce();
  }

  /** Say, once the drawing is done, which entries are in view; none while the view is hidden. */
  #announce(): void {
    if (this.#due) return;
    this.#due = true;
    soon(() => {
      this.#due = false;
      const shown = this.host.isConnected && !this.host.hidden;
      const entries = new Map<string, UniversalEntry>();
      for (const { node, row } of this.#drawn)
        if (shown && node.isConnected && (!this.#observer || this.#visible.has(node)))
          entries.set(row.key, row.entry);
      const detail: DeskUniversalFacetsDetail = {
        entries: [...entries].map(([key, entry]) => ({ key, entry })),
      };
      this.host.dispatchEvent(
        new CustomEvent("desk-facets", { bubbles: true, composed: true, detail }),
      );
    });
  }

  #fill(drawn: Drawn): void {
    const found = new Map((this.#state?.values.get(drawn.row.key) ?? []).map((f) => [f.id, f]));
    const parts: HTMLElement[] = [];
    for (const facet of drawn.facets) {
      const one = found.get(facet.id);
      // Nothing kept, or nothing to add up: no box, zero or error.
      if (!one || one.count === 0 || one.value === null) continue;
      parts.push(
        drawn.list ? this.#rows(facet, one, drawn.row) : this.#chip(facet, one, drawn.row),
      );
    }
    if (drawn.list) {
      const off = this.#offLine(drawn.facets);
      if (off) parts.push(off);
    }
    drawn.box.replaceChildren(...parts);
    drawn.box.hidden = parts.length === 0;
  }

  #title(facet: UniversalFacet): string {
    return this.say(facet.titleMessage) ?? facet.title;
  }

  /** The count form's words: its text over {count}, {value}, {values} and {answer.<path>}. */
  text(facet: UniversalFacet, found: FacetFound): string {
    const locale = uiLocale(this.host);
    const big = (found.value ?? 0) >= 10_000;
    const number = new Intl.NumberFormat(
      locale,
      big ? { notation: "compact", maximumFractionDigits: 1 } : { maximumFractionDigits: 1 },
    );
    const values = new Intl.ListFormat(locale, { type: "conjunction" }).format(found.values);
    const value = found.value === null ? "" : number.format(found.value);
    const params = { count: found.count, value, values };
    const template =
      this.say(facet.textMessage, params) ?? facet.text ?? `${this.#title(facet)} ${value}`;
    const scope: Record<string, unknown> = { ...params, answer: found.answer };
    return template.replace(PLACEHOLDER, (_, path: string) => {
      const filled = at(scope, path);
      return filled === undefined || filled === null ? "" : String(filled);
    });
  }

  #chip(facet: UniversalFacet, found: FacetFound, row: UniversalRow): HTMLElement {
    const [open] = facet.actions ?? [];
    const chip = element(open ? "button" : "span", { class: "entry-facet", part: "facet" });
    chip.setAttribute("data-facet", facet.id);
    chip.setAttribute("title", this.#title(facet));
    const words = element("span", { class: "entry-facet-text" });
    words.textContent = this.text(facet, found);
    chip.append(words);
    if (facet.full && found.value !== null) {
      const bar = element("span", { class: "entry-facet-bar", "aria-hidden": "true" });
      const fill = element("span", { class: "entry-facet-fill" });
      const share = Math.min(1, Math.max(0, found.value / facet.full));
      fill.style.transform = `scaleX(${share.toFixed(4)})`;
      bar.append(fill);
      chip.append(bar);
    }
    if (open) {
      chip.setAttribute("type", "button");
      chip.setAttribute("tabindex", "-1");
      chip.addEventListener("click", (event) => {
        event.stopPropagation();
        this.act(open, row);
      });
    }
    return chip;
  }

  #rows(facet: UniversalFacet, found: FacetFound, row: UniversalRow): HTMLElement {
    const section = element("section", { class: "facet-list", part: "facet-list" });
    section.setAttribute("data-facet", facet.id);
    const head = element("h3", { class: "facet-list-title" });
    head.textContent = this.text(facet, found);
    const list = element("ul", { class: "facet-rows" });
    const actions = facet.actions ?? [];
    for (const { title, detail, item } of found.items) {
      const line = element("li", { class: "facet-row", tabindex: "0" });
      const name = element("span", { class: "facet-row-title" });
      name.textContent = title || this.#title(facet);
      line.append(name);
      if (detail) {
        const more = element("span", { class: "facet-row-detail" });
        more.textContent = detail;
        line.append(more);
      }
      for (const action of actions) {
        const button = element("button", { type: "button", class: "facet-action" });
        button.setAttribute("data-command", action.command);
        button.textContent = this.say(action.titleMessage) ?? action.title ?? action.command;
        button.addEventListener("click", () => this.act(action, row, item));
        line.append(button);
      }
      // The first action opens: Enter on the row runs it.
      line.addEventListener("keydown", (event: KeyboardEvent) => {
        const first = actions[0];
        if (event.key !== "Enter" || event.target !== line || !first) return;
        event.preventDefault();
        this.act(first, row, item);
      });
      list.append(line);
    }
    section.append(head, list);
    return section;
  }

  /** One line naming each source that is off, once; null when none is. */
  #offLine(facets: readonly UniversalFacet[]): HTMLElement | null {
    const off = new Set(this.#state?.off ?? []);
    const names = [
      ...new Set(
        facets
          .filter((f) => off.has(f.id))
          .map((f) => {
            const provider = providerOf(f.command);
            return this.say(`source.${provider}`) ?? provider;
          }),
      ),
    ];
    if (names.length === 0) return null;
    const line = element("p", { class: "facet-off", part: "facet-off" });
    const sources = new Intl.ListFormat(uiLocale(this.host), { type: "conjunction" }).format(names);
    const words = this.say("facets.off", { sources }) ?? OFF[languageOf(this.host)] ?? OFF.en ?? "";
    line.textContent = words.replace("{sources}", sources);
    return line;
  }
}
