/**
 * A studio's gallery grid (the theme studio's and the design studio's): a click applies a card,
 * hovering previews it and leaving goes back to the selected one, arrows move the selection, Space
 * applies it and Enter applies and closes.
 */

import { moveIn } from "./model";

/** How many cards a studio's gallery row holds. */
export const COLUMNS = 3;

/** What a gallery grid works with: its cards' data attribute and the studio's own steps. */
export interface GalleryGrid {
  /** The data attribute that names a card's id: `theme` reads `data-theme`. */
  attribute: string;
  selected(): string;
  shown(): readonly { id: string }[];
  previewing(): string | undefined;
  preview(id: string): void;
  apply(id: string): void;
  select(id: string): void;
  close(): void;
}

/** Wire a gallery's pointer and keys to the studio's steps. */
export function wireGallery(grid: HTMLElement, g: GalleryGrid): void {
  const cardAt = (target: EventTarget | null) =>
    (target as Element | null)?.closest<HTMLElement>(`[data-${g.attribute}]`)?.dataset[g.attribute];
  grid.addEventListener("click", (event) => {
    const id = cardAt(event.target);
    if (id !== undefined) g.apply(id);
  });
  grid.addEventListener("pointerover", (event) => {
    const id = cardAt(event.target);
    if (id !== undefined && id !== g.previewing()) g.preview(id);
  });
  grid.addEventListener("pointerleave", () => g.preview(g.selected()));
  grid.addEventListener("keydown", (event) => {
    const list = g.shown();
    const at = list.findIndex((c) => c.id === g.selected());
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      g.apply(g.selected());
      if (event.key === "Enter") g.close();
      return;
    }
    const next = moveIn(at, event.key, list.length, COLUMNS);
    const card = list[next];
    if (next !== at && card) {
      event.preventDefault();
      g.select(card.id);
    }
  });
}
