/**
 * What stands under Eris's seat at the top centre of the desk (ADR 0841): the card of a proposal, her
 * task panel, a sweep's bar, her answers, her briefing and a notice's line. Each drops from the same
 * place, so they stand in one column in that order, and none lies on another: each is told how far
 * down it stands (`--seat-drop`), under those before it that show, and `edges.css` puts it there
 * while the edges are `eris`. A notice comes last, so what the person reads or presses never moves
 * for one. The panel of past notices is a popover over the column, which waits unseen behind it.
 *
 * Their heights are heard as they change, before the frame that draws them (`ResizeObserver`). A
 * size that came from `--seat-drop` would have the observer hear itself, so of them all only the
 * notice's may, and nothing asks how tall the notice stands.
 */

/** Who stands under the seat, from the top down. */
const COLUMN = ["proposal", "tasks", "sweep", "answers", "briefing", "notice"] as const;
export type Stand = (typeof COLUMN)[number];

/** The room between two of them in CSS pixels, as `edges.css` leaves under the seat. */
const GAP = 8;

interface Standing {
  place: number;
  /** How tall it stands: 0 while it does not show. */
  height: number;
  /** How far under the seat's own room it starts. */
  drop: number;
}
interface Column {
  all: Map<HTMLElement, Standing>;
  sizes: ResizeObserver;
}
const columns = new WeakMap<Document, Column>();

/** Tell each of `column` where it stands, from the top down. */
function lay({ all }: Column): void {
  let drop = 0;
  for (const [el, at] of [...all].sort(([, a], [, b]) => a.place - b.place)) {
    // Under the pointer it does not go up: a press on its way to it would land beside it. It goes
    // once the pointer leaves it.
    if (drop > at.drop || (drop < at.drop && !el.matches(":hover"))) {
      at.drop = drop;
      if (drop) el.style.setProperty("--seat-drop", `${drop}px`);
      else el.style.removeProperty("--seat-drop");
    }
    if (at.height) drop = at.drop + at.height + GAP;
  }
}

function columnOf(doc: Document): Column {
  const known = columns.get(doc);
  if (known) return known;
  const column: Column = {
    all: new Map(),
    sizes: new ResizeObserver((changed) => {
      for (const { target } of changed) {
        const at = column.all.get(target as HTMLElement);
        if (at) at.height = (target as HTMLElement).offsetHeight;
      }
      lay(column);
    }),
  };
  columns.set(doc, column);
  return column;
}

/** Stand `el` in the column under her seat; the returned function takes it out. */
export function underSeat(el: HTMLElement, stand: Stand): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  const column = columnOf(el.ownerDocument);
  const left = () => lay(column);
  column.all.set(el, { place: COLUMN.indexOf(stand), height: 0, drop: 0 });
  if (stand !== "notice") column.sizes.observe(el);
  el.addEventListener("pointerleave", left);
  lay(column);
  return () => {
    column.sizes.unobserve(el);
    column.all.delete(el);
    el.removeEventListener("pointerleave", left);
    el.style.removeProperty("--seat-drop");
    lay(column);
  };
}
