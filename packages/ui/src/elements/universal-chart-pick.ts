// A chart's x positions: the one pointed at, in focus or picked (ADR 0887), else the one its page
// names (ADR 0894). That one is lit: its marks keep their colour while the others step back, its
// name is the text's, and a tag over its marks says its values. A reader hears each position's
// values as its label, and the page in `desk-point` when a press or Enter picks it. The chart is
// one stop for Tab: the arrows, Home and End move along the positions, Escape lets go of the pick.
import type { ChartModel } from "../universal";
import { element, reflect } from "./base";
import { keyMark } from "./universal-chart-marks";
import type { Drawing } from "./universal-draw";
import type { DeskUniversalPointDetail } from "./universal-head";

/** One x position: its name, its values (`k` the series' colour from 1, 0 for one series), in words. */
export interface Position {
  label: string;
  values: Array<{ series?: string; value: number; text: string; k: number }>;
  /** "Mon: Seoul 3, Busan 7 mm" */
  words: string;
}

/** A chart on screen, which draws other values in the marks it has. */
export interface ChartView {
  readonly root: HTMLElement;
  /** Whether `model` is this chart with other values: the same kind and the same series. */
  fits(model: ChartModel): boolean;
  draw(model: ChartModel, d: Drawing, locale?: string): void;
}

/** What a chart keeps between drawings: itself, and the x position the person picked. */
export class ChartPick {
  /** The picked position, from 0; null for none. */
  at: number | null = null;
  view: ChartView | null = null;

  /** `host` fires `desk-point` and names the values' unit and the position to light. */
  constructor(readonly host: HTMLElement) {}

  get unit(): string {
    return this.host.getAttribute("unit") ?? "";
  }

  /** The position the page names (`highlight`, from 0); null for none. */
  get named(): number | null {
    const at = this.host.getAttribute("highlight") ?? "";
    return /^\d+$/.test(at) ? Number(at) : null;
  }

  fire(detail: DeskUniversalPointDetail): void {
    this.host.dispatchEvent(
      new CustomEvent("desk-point", { bubbles: true, composed: true, detail }),
    );
  }
}

/** The chart's x positions in order: a category with each series' value, or a point. */
export function positionsOf(
  model: ChartModel,
  noGroup: string,
  unit: string,
  locale?: string,
): Position[] {
  const number = new Intl.NumberFormat(locale);
  const valued = (value: number, k: number, series?: string) => ({
    ...(series === undefined ? {} : { series }),
    value,
    text: number.format(value),
    k,
  });
  const worded = (label: string, values: Position["values"]): Position => {
    const said = values.map((v) => [v.series, v.text].filter(Boolean).join(" "));
    return { label, values, words: `${label}: ${said.join(", ")}${unit ? ` ${unit}` : ""}` };
  };
  if (model.series.length === 0)
    return model.points.map((p) => worded(p.key ? p.label : noGroup, [valued(p.value, 0)]));
  return model.categories.map((category, i) =>
    worded(
      category,
      model.series.flatMap((s, k) => {
        const value = s.values[i];
        return value === null || value === undefined ? [] : [valued(value, k + 1, s.name)];
      }),
    ),
  );
}

const detailOf = (index: number, position: Position): DeskUniversalPointDetail => ({
  index,
  label: position.label,
  values: position.values.map((v) => ({
    ...(v.series ? { series: v.series } : {}),
    value: v.value,
  })),
  words: position.words,
});

/** Where a position stands on the plot, as shares of it. */
export interface Spot {
  /** The middle of its marks. */
  x: number;
  /** Half as wide as its marks may be. */
  half: number;
  /** How high its one value stands; null for several, whose tag stands beside them at the top. */
  y: number | null;
}

/** The parts of a chart that light one position. */
export interface PointParts {
  root: HTMLElement;
  /** Holds a column per position. */
  hits: HTMLElement;
  /** The names under the plot, each with its position in `data-x`. */
  names: HTMLElement;
  tag: HTMLElement;
  /** The line through a line chart's lit position. */
  cross: HTMLElement | null;
}

export class Pointing {
  readonly #cols: HTMLElement[] = [];
  #positions: Position[] = [];
  #spot: (i: number) => Spot = () => ({ x: 0, half: 0, y: null });
  #pointed: number | null = null;
  #focused: number | null = null;

  constructor(
    readonly parts: PointParts,
    readonly pick: ChartPick,
  ) {}

  /** A column for each of `count` positions: the ones there are stay, new ones come at the end. */
  columns(count: number): readonly HTMLElement[] {
    for (const gone of this.#cols.splice(count)) gone.remove();
    while (this.#cols.length < count) this.#cols.push(this.#column(this.#cols.length));
    return this.#cols;
  }

  /** The positions as they are now. A pick they no longer hold is forgotten. */
  draw(positions: Position[], spot: (i: number) => Spot): void {
    this.#positions = positions;
    this.#spot = spot;
    const kept = (at: number | null) => (at !== null && at < positions.length ? at : null);
    this.pick.at = kept(this.pick.at);
    this.#pointed = kept(this.#pointed);
    this.#focused = kept(this.#focused);
    this.#stop(this.#focused ?? this.pick.at ?? 0);
    this.#show();
  }

  /** Light one position, and say its values in the tag over it. */
  #show(): void {
    const { root, names, tag, cross } = this.parts;
    const { at, named } = this.pick;
    const rest = named !== null && named < this.#positions.length ? named : null;
    const now = this.#pointed ?? this.#focused;
    const lit = now ?? at ?? rest;
    // The first tag waits for the marks to come in; one the person points for does not.
    if (now !== null) root.removeAttribute("data-new");
    for (const [i, col] of this.#cols.entries()) {
      col.setAttribute("aria-pressed", String(i === at));
      reflect(col, "aria-current", i === rest ? "true" : null);
      reflect(col, "data-lit", i === lit ? "" : null);
    }
    for (const name of names.children as Iterable<Element>)
      reflect(name, "data-lit", name.getAttribute("data-x") === String(lit) ? "" : null);
    reflect(root, "data-lit", lit === null ? null : "");
    const position = lit === null ? undefined : this.#positions[lit];
    if (cross) cross.hidden = !position;
    tag.hidden = true;
    if (lit === null || !position) return;
    const spot = this.#spot(lit);
    // At rest the tag of a few values would stand over the marks beside them: it waits for a person.
    tag.hidden = spot.y === null && now === null && at === null;
    tag.replaceChildren(...said(position, this.pick.unit, cross !== null));
    tag.setAttribute("style", `translate: ${tagAt(spot)}`);
    cross?.setAttribute("style", `translate: ${(spot.x * 100).toFixed(2)}cqw`);
  }

  /** The one column Tab stops at. */
  #stop(to: number): void {
    for (const [i, col] of this.#cols.entries())
      col.setAttribute("tabindex", i === to ? "0" : "-1");
  }

  #toggle(i: number): void {
    const { pick } = this;
    const position = this.#positions[i];
    pick.at = pick.at === i || !position ? null : i;
    this.#show();
    pick.fire(pick.at === null || !position ? { index: null } : detailOf(i, position));
  }

  #focus(i: number): void {
    const to = Math.max(0, Math.min(this.#cols.length - 1, i));
    this.#stop(to);
    this.#cols[to]?.focus();
  }

  #column(i: number): HTMLElement {
    const col = element("div", { class: "chart-col", role: "button" });
    const now = (change: () => void) => () => {
      change();
      this.#show();
    };
    col.addEventListener(
      "pointerenter",
      now(() => {
        this.#pointed = i;
      }),
    );
    col.addEventListener(
      "pointerleave",
      now(() => {
        this.#pointed = null;
      }),
    );
    col.addEventListener(
      "focus",
      now(() => {
        this.#focused = i;
      }),
    );
    col.addEventListener(
      "blur",
      now(() => {
        this.#focused = null;
      }),
    );
    col.addEventListener("click", () => {
      this.#toggle(i);
      // A second press lets go of the position whole, the focus the press left on it too.
      if (this.pick.at === null) this.#focused = null;
      this.#show();
    });
    col.addEventListener("keydown", (event) => this.#key(event as KeyboardEvent, i));
    this.parts.hits.append(col);
    return col;
  }

  #key(event: KeyboardEvent, i: number): void {
    const MOVES: Record<string, number> = {
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      Home: 0,
      End: this.#cols.length - 1,
    };
    const { key } = event;
    const move = Object.hasOwn(MOVES, key) ? MOVES[key] : undefined;
    if (move !== undefined) this.#focus(move);
    else if (key === "Enter" || key === " ") this.#toggle(i);
    else if (key === "Escape" && this.pick.at !== null) this.#toggle(this.pick.at);
    else return;
    // The chart's own keys stop here: around it the arrows page and Escape closes.
    event.preventDefault();
    event.stopPropagation();
  }
}

/**
 * Where the tag stands over its position, in the plot's own measures (`cqw`, `cqh`): right over one
 * value, beside several at the plot's top, and whole on the plot either way.
 */
function tagAt({ x, half, y }: Spot): string {
  const of = (share: number) => (share * 100).toFixed(2);
  const inside = (left: string) => `clamp(0px, ${left}, 100cqw - 100%)`;
  if (y !== null) return `${inside(`${of(x)}cqw - 50%`)} calc(${of(-y)}cqh - var(--desk-space-2))`;
  const away = `${of(half)}cqw + var(--desk-space-2)`;
  return `${inside(x < 0.5 ? `${of(x)}cqw + ${away}` : `${of(x)}cqw - 100% - (${away})`)} 0px`;
}

const words = (cls: string, text: string): HTMLElement => {
  const span = element("span", { class: cls });
  span.textContent = text;
  return span;
};

/** The tag's words: the position's name, then each value, by its series' key and name. */
function said(position: Position, unit: string, line: boolean): HTMLElement[] {
  const rows = position.values.map((v) => {
    const row = element("span", { class: "chart-tag-row" });
    if (v.series) row.append(keyMark(v.k, line), words("chart-tag-name", v.series));
    row.append(words("chart-tag-value", v.text));
    if (unit) row.append(words("chart-tag-unit", unit));
    return row;
  });
  return [words("chart-tag-x", position.label), ...rows];
}
