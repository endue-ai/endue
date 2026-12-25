/**
 * Whether a part of an answer still stands in it: on screen, or in an answer the person paged away
 * from, which keeps its element (`views.ts`). A part drawn again, or left by the tab shown now,
 * does not, and stops listening to the answer's sliders and steppers.
 */
export const standing = (part: Element): boolean =>
  part.isConnected || part.closest(".desk-answer") !== null;
