// Edits to one CSV or TSV file (ADR 0071): what the grid shows after them, and what a save writes.
// Only the file's own fields are edited, so its rows stay as ragged as they were. Each edited field
// is written as the file writes it (csv-syntax.js fieldBytes); a field set back to its text on disk
// is no longer an edit. A save becomes the file the next edits are measured against.
import { cellOfText, numberOf } from "./csv.js";
import {
  fieldBytes,
  fieldIndex,
  fieldText,
  isQuoted,
  parseSyntax,
  rowOf,
  serialize,
} from "./csv-syntax.js";

/**
 * @typedef {import("./csv-syntax.js").CsvSyntax} CsvSyntax
 * @typedef {import("./model.js").Sheet} Sheet
 * @typedef {ReturnType<typeof createCsvDoc>} CsvDoc
 */

/** @param {CsvSyntax} file the file as it was read */
export function createCsvDoc(file) {
  let syntax = file;
  /** The text of every cell edited since the file was read, by field: what the grid shows. */
  /** @type {Map<number, string>} */
  const texts = new Map();
  /** The bytes of each field that differs from the file on disk, by field: what a save writes. */
  /** @type {Map<number, Uint8Array>} */
  const pending = new Map();
  const field = (/** @type {number} */ r, /** @type {number} */ c) => fieldIndex(syntax, r, c);
  /** Each step the person can take back: the cells it changed, with their text before and after. */
  /** @typedef {Array<{ r: number, c: number, before: string, after: string }>} Step */
  /** @type {Step[]} */
  const undone = [];
  /** @type {Step[]} */
  const done = [];
  /** A cell's text as the grid shows it now. */
  const shown = (/** @type {number} */ f) => texts.get(f) ?? fieldText(syntax, f);
  /** Write a cell without keeping a step. */
  const put = (/** @type {number} */ f, /** @type {string} */ text) => {
    texts.set(f, text);
    if (text === fieldText(syntax, f)) pending.delete(f);
    else pending.set(f, fieldBytes(text, isQuoted(syntax, f), syntax.delimiter));
  };
  /** Take one step back or forward (CT-03): the cells it changed, or null when there is none. */
  const walk = (
    /** @type {Step[]} */ from,
    /** @type {Step[]} */ to,
    /** @type {boolean} */ back,
  ) => {
    const step = from.pop();
    if (!step) return null;
    for (const cell of back ? [...step].reverse() : step)
      put(field(cell.r, cell.c), back ? cell.before : cell.after);
    to.push(step);
    return step.map(({ r, c }) => ({ r, c }));
  };

  return {
    get syntax() {
      return syntax;
    },
    /** Whether a save would change the file on disk. */
    get modified() {
      return pending.size > 0;
    },
    /** Whether the file has a field at row r, column c. */
    editable: (/** @type {number} */ r, /** @type {number} */ c) => field(r, c) >= 0,
    /** The text a cell was edited to, or undefined when it was not. */
    text(/** @type {number} */ r, /** @type {number} */ c) {
      const f = field(r, c);
      return f < 0 ? undefined : texts.get(f);
    },
    /**
     * Every cell whose text differs from the file on disk, as [row, column, text] in the file's
     * order: what a save would write, and what a sleep keeps (keep.js).
     * @returns {Array<[number, number, string]>}
     */
    edits() {
      return [...pending.keys()]
        .sort((a, b) => a - b)
        .map((f) => {
          const r = rowOf(syntax, f);
          return [r, f - (syntax.rowStarts[r] ?? 0), texts.get(f) ?? fieldText(syntax, f)];
        });
    },
    /**
     * Set a cell's text: "changed", "same" when it already shows that text, or "outside" when the
     * file has no field there.
     * @param {number} r
     * @param {number} c
     * @param {string} text
     * @returns {"changed" | "same" | "outside"}
     */
    set(r, c, text, keep = true) {
      const f = field(r, c);
      if (f < 0) return "outside";
      const before = shown(f);
      if (text === before) return "same";
      put(f, text);
      if (keep) {
        done.push([{ r, c, before, after: text }]);
        undone.length = 0;
      }
      return "changed";
    },
    /**
     * Set several cells as one step, which one Undo takes back (an agent's range). Every cell must
     * be in the file; the caller checks.
     * @param {Array<{ r: number, c: number, text: string }>} cells
     */
    setMany(cells) {
      /** @type {Step} */
      const step = [];
      for (const { r, c, text } of cells) {
        const f = field(r, c);
        if (f < 0) continue;
        const before = shown(f);
        if (text === before) continue;
        put(f, text);
        step.push({ r, c, before, after: text });
      }
      if (step.length) {
        done.push(step);
        undone.length = 0;
      }
    },
    /** Take the last step back; the cells it changed, or null when there is nothing to undo. */
    undo: () => walk(done, undone, true),
    /** Take the last undone step again; null when there is nothing to redo. */
    redo: () => walk(undone, done, false),
    /** Whether there is a step to take back, and one to take again. */
    history: () => ({ undo: done.length > 0, redo: undone.length > 0 }),
    /**
     * The bytes to write; `commit()` once they are written makes them the file. Edits made in
     * between stay unsaved.
     */
    save() {
      const written = new Map(pending);
      const bytes = serialize(syntax, written);
      return {
        bytes,
        commit() {
          syntax = parseSyntax(bytes, String.fromCharCode(syntax.delimiter));
          // Edits, undos and redos made while it was written are measured against the new file.
          pending.clear();
          for (const [f, text] of texts)
            if (text !== fieldText(syntax, f))
              pending.set(f, fieldBytes(text, isQuoted(syntax, f), syntax.delimiter));
        },
      };
    },
  };
}

/**
 * The grid's sheet with a document's edits over it. The formula bar shows each field's text as the
 * file writes it ("1,200.50", not 1200.5), which is what an edit starts from.
 * @param {Sheet} sheet
 * @param {CsvDoc} doc
 * @returns {Sheet}
 */
export function editableSheet(sheet, doc) {
  return {
    ...sheet,
    cell: (r, c) => {
      const text = doc.text(r, c);
      return text === undefined ? sheet.cell(r, c) : cellOfText(text);
    },
    filled: (r, c) => {
      const text = doc.text(r, c);
      return text === undefined ? sheet.filled(r, c) : text !== "";
    },
    number: (r, c) => {
      const text = doc.text(r, c);
      return text === undefined ? sheet.number(r, c) : numberOf(text);
    },
    text: (r, c) => doc.text(r, c) ?? sheet.text(r, c),
    input: (r, c) => doc.text(r, c) ?? sheet.cell(r, c)?.w ?? "",
  };
}
