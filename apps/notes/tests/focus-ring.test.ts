import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// The text's box draws the focus ring. The editable text inside it is the element that has the
// focus, and drew the page's own ring again just within the box: two lines around everything
// written. The inner one is taken off, and the box's stays for people who move by keys.

const css = readFileSync(join(import.meta.dirname, "../ui/editor.css"), "utf8");
/** The declarations of the rule whose selector is exactly `selector`. */
const rule = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? undefined : css.slice(at, css.indexOf("}", at));
};

it("draws one focus ring around the text: the box's, in the desk's ring", () => {
  const box = rule(".note-viewport.cm-focused");
  expect(box).toContain("outline: var(--desk-focus-width) solid var(--desk-ring)");
  expect(box).toContain("outline-offset: var(--desk-focus-offset)");
  const inner = rule(".note-viewport .cm-content:focus-visible");
  expect(inner).toContain("outline: none");
});

it("takes the ring off nothing else in the editor", () => {
  const offs = [...css.matchAll(/([^{}]+)\{[^}]*outline:\s*(none|0)\b[^}]*\}/g)].map((m) =>
    (m[1] ?? "").trim().split("\n").at(-1),
  );
  expect(offs).toEqual([".note-viewport .cm-content:focus-visible"]);
});
