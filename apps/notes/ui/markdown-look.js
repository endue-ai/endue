// How a Markdown note looks while it is typed: its headings, emphasis, links and code as what they are,
// with their marks still there, muted. `markdownMarks` of @endue-ai/ui says where they stand, in the
// grammar the preview draws, and only the lines on screen are read. The one thing a line needs from
// those above it is whether it stands inside fenced code: that is worked out from the last known place
// above it, kept every few hundred lines and forgotten below an edit.
import { markdownMarks } from "@endue-ai/ui";
import { Decoration, EditorExtension } from "./vendor/editor/editor-component.mjs";

/**
 * @typedef {import("./vendor/editor/editor-component.mjs").EditorView} View
 * @typedef {View["state"]["doc"]} Doc
 */

/** Lines between two places where the open code is known. */
const APART = 256;
/** A longer line is plain text: nobody reads its marks, and it is one line to lay out. */
const LONGEST = 20_000;

const words = (/** @type {string} */ kind) => Decoration.mark({ class: `md-${kind}` });
const MARKS = {
  mark: words("mark"),
  strong: words("strong"),
  em: words("em"),
  strike: words("strike"),
  code: words("code"),
  link: words("link"),
  address: words("address"),
};
const LINES = {
  heading: Decoration.line({ class: "md-heading" }),
  code: Decoration.line({ class: "md-fenced" }),
};

/** The code open before each line, by the marks that opened it; "" where none is. */
export function createFences() {
  /** Before line 1, 1 + APART, 1 + 2 * APART… @type {string[]} */
  const known = [""];
  const after = (/** @type {string} */ text, /** @type {string} */ fence) =>
    // Only a line with such marks opens or closes code, or a quote's end does.
    fence.startsWith(">") || text.includes("```") || text.includes("~~~")
      ? markdownMarks(text, fence).fence
      : fence;
  return {
    /** Forget what stands below `line`, which changed. */
    forget(/** @type {number} */ line) {
      known.length = Math.min(known.length, Math.floor((line - 1) / APART) + 1);
    },
    /** @param {Doc} doc @param {number} line */
    before(doc, line) {
      const place = Math.min(known.length - 1, Math.floor((line - 1) / APART));
      let fence = /** @type {string} */ (known[place]);
      let at = place * APART + 1;
      if (at === line) return fence;
      for (const text of doc.iterLines(at, line)) {
        fence = after(text, fence);
        at += 1;
        if ((at - 1) % APART === 0) known[(at - 1) / APART] = fence;
      }
      return fence;
    },
    after,
  };
}

/** The look of a Markdown note, for the editor that shows one. */
export const markdownLook = EditorExtension.fromClass(
  class {
    /** @param {View} view */
    constructor(view) {
      this.fences = createFences();
      this.waiting = false;
      this.decorations = this.draw(view);
    }

    /** @param {import("./vendor/editor/editor-component.mjs").ViewUpdate} update */
    update(update) {
      if (update.docChanged) {
        let first = update.state.doc.length;
        update.changes.iterChangedRanges((_fromA, _toA, from) => {
          first = Math.min(first, from);
        });
        this.fences.forget(update.state.doc.lineAt(first).number);
      }
      // Text being composed keeps the nodes it stands in: it takes its look once it stays.
      if (update.view.compositionStarted) {
        this.waiting ||= update.docChanged || update.viewportChanged;
        this.decorations = this.decorations.map(update.changes);
      } else if (update.docChanged || update.viewportChanged || this.waiting) {
        this.waiting = false;
        this.decorations = this.draw(update.view);
      }
    }

    /** @param {View} view */
    draw(view) {
      const { doc } = view.state;
      const ranges = [];
      let drawn = 0;
      for (const { from, to } of view.visibleRanges) {
        let line = doc.lineAt(from);
        let fence = this.fences.before(doc, line.number);
        for (;;) {
          if (line.length > LONGEST) fence = this.fences.after(line.text, fence);
          else {
            const look = markdownMarks(line.text, fence);
            fence = look.fence;
            // Two ranges may show parts of one line.
            if (line.number > drawn) {
              if (look.kind !== "text") ranges.push(LINES[look.kind].range(line.from));
              for (const mark of look.marks)
                ranges.push(MARKS[mark.kind].range(line.from + mark.from, line.from + mark.to));
            }
          }
          drawn = Math.max(drawn, line.number);
          if (line.to >= to || line.number === doc.lines) break;
          line = doc.line(line.number + 1);
        }
      }
      return Decoration.set(ranges, true);
    }
  },
  { decorations: (look) => look.decorations },
);
