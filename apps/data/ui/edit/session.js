// One open file's edits (ADR 0071), without a DOM, so the page and the worker run the same code.
// The edit tier comes from the format and the file: JSON and JSONC are lossless (an edit rewrites
// one token of the syntax model, cst.js), YAML and TOML are text (an edit is spliced into the text
// and kept only when every other value reads the same, verify.js), the rest read-only. After each
// edit the file opens again from its new bytes, so the tree, raw text and search follow it.

import { openFile } from "../formats.js";
import { said } from "../said.js";
import { chainOf } from "../search.js";
import { isBranch } from "../tree.js";
import { parseCst, serialize } from "./cst.js";
import { jsonLiteral, jsonStringToken, noDates, refused, tomlToken, yamlToken } from "./scalars.js";
import { sameExcept } from "./verify.js";

/**
 * @typedef {import("../formats.js").Opened} Opened
 * @typedef {import("../tree.js").DataNode} DataNode
 * @typedef {"lossless" | "text" | "read-only"} EditTier
 * @typedef {"format" | "parse" | "encoding" | "size"} Why a file is read-only
 * @typedef {{ tier: EditTier, why?: Why }} Tiered
 */

/** The largest file edited and saved: 64 MiB. */
export const MAX_EDIT = 64 * 1024 * 1024;
const LOSSLESS = new Set(["json", "jsonc"]);
const TEXT = new Set(["yaml", "toml"]);
const SCALARS = new Set(["string", "number", "boolean", "null"]);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The edit tier of an opened file, and why it is read-only when it is.
 * @param {Opened} opened
 * @param {Uint8Array} bytes The file's bytes, for its byte order mark
 * @param {number} [size]
 * @returns {Tiered}
 */
export function tierOf(opened, bytes, size = bytes.length) {
  const readOnly = (/** @type {Why} */ why) => ({
    tier: /** @type {EditTier} */ ("read-only"),
    why,
  });
  const lossless = LOSSLESS.has(opened.format);
  if (!lossless && !TEXT.has(opened.format)) return readOnly("format");
  if (opened.reason !== undefined || !opened.doc || opened.doc.errors.length > 0)
    return readOnly("parse");
  const wide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (opened.note !== undefined || wide) return readOnly("encoding");
  if (size > MAX_EDIT) return readOnly("size");
  return { tier: lossless ? "lossless" : "text" };
}

const READ_ONLY = {
  format: said("readOnly.format", "{name} opens read-only: {format} files are not edited here."),
  parse: said("readOnly.parse", "{name} opens read-only: the file does not parse."),
  encoding: said("readOnly.encoding", "{name} opens read-only: the file is not UTF-8."),
  size: said("readOnly.size", "{name} opens read-only: the file is larger than 64 MiB."),
};

/**
 * What an edit of a read-only file is told.
 * @param {{ name: string, opened: Opened, why?: Why }} file
 */
export function readOnly({ name, opened, why = "format" }) {
  const { id, message } = READ_ONLY[why];
  return refused(said(id, message, { name, format: opened.label }));
}

/** UTF-8 bytes of text[from, to). */
function utf8Length(
  /** @type {string} */ text,
  /** @type {number} */ from,
  /** @type {number} */ to,
) {
  let n = 0;
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < to) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** `bytes` with [start, end) replaced by `piece`. */
function splice(
  /** @type {Uint8Array} */ bytes,
  /** @type {number} */ start,
  /** @type {number} */ end,
  /** @type {Uint8Array} */ piece,
) {
  const out = new Uint8Array(bytes.length - (end - start) + piece.length);
  out.set(bytes.subarray(0, start));
  out.set(piece, start);
  out.set(bytes.subarray(end), start + piece.length);
  return out;
}

const gone = () => refused(said("edit.gone", "That value is no longer in the file."));

/**
 * @param {string} name
 * @param {Uint8Array} original
 * @param {Opened} [first] The file opened from `original`, when the caller has it
 */
export function createSession(name, original, first = openFile(name, original)) {
  const { tier, why } = tierOf(first, original);
  // A read-only file's bytes are not kept: nothing is edited or written from them.
  let bytes = tier === "read-only" ? new Uint8Array() : original;
  let opened = first;
  /** @type {import("./cst.js").Cst | undefined} */
  let cst;

  /** The scalar at `path`, or a refusal saying why it is not edited. */
  const scalarAt = (/** @type {number[]} */ path) => {
    if (tier === "read-only") throw readOnly({ name, opened, why });
    const chain = opened.doc ? chainOf(opened.doc, path) : [];
    const node = chain.length === path.length ? chain.at(-1) : undefined;
    if (!node) throw gone();
    if (node.alias)
      throw refused(
        said("edit.alias", "This value is the alias *{name}: edit the value anchored as &{name}.", {
          name: node.alias,
        }),
      );
    if (isBranch(node))
      throw refused(
        said(
          "edit.branch",
          "Only strings, numbers, true, false and null are edited here, not objects or arrays.",
        ),
      );
    if (node.kind === "date") throw noDates();
    if (!SCALARS.has(node.kind))
      throw refused(said("edit.binary", "binary values are not edited here."));
    // YAML's `key:` holds a null with no text of its own: there is no place to write to yet.
    if (tier === "text" && (node.to ?? 0) <= (node.from ?? 0))
      throw refused(
        said("edit.empty", "This value is empty in the file, so it is not edited here yet."),
      );
    return node;
  };
  /** A scalar as written, for the editor of anything but a string. */
  const writtenOf = (/** @type {DataNode} */ node) =>
    (opened.text ?? "").slice(node.from ?? 0, node.to ?? 0).trim();

  /** @param {Array<{ path: number[], node: DataNode, text: string }>} edits */
  const editJson = (edits) => {
    cst ??= parseCst(bytes, opened.format === "jsonc" ? "jsonc" : "json");
    const model = cst;
    /** @type {Array<[number[], Uint8Array]>} */
    const before = [];
    try {
      const wanted = edits.map(({ path, node, text }) => {
        const value = model.valueAt(path);
        if (!value || value.ref !== undefined) throw gone();
        const raw = decoder.decode(model.rawOf(value));
        const { token, expected } =
          node.kind === "string"
            ? { token: jsonStringToken(text, raw), expected: { kind: "string", value: text } }
            : jsonLiteral(text);
        before.push([path, model.setValue(path, encoder.encode(token))]);
        return { path, expected };
      });
      const next = serialize(model);
      const reopened = openFile(name, next);
      const kept = wanted.every(({ path, expected }) => {
        const chain = reopened.doc ? chainOf(reopened.doc, path) : [];
        const after = chain.length === path.length ? chain.at(-1) : undefined;
        if (after?.kind !== expected.kind) return false;
        return after.kind !== "string" || after.value === expected.value;
      });
      if (reopened.doc?.errors.length || !kept)
        throw refused(
          said(
            "edit.rest",
            "That value cannot be written here without changing the rest of the file.",
          ),
        );
      return { next, reopened };
    } catch (error) {
      for (const [path, raw] of before.reverse()) model.setValue(path, raw.slice());
      throw error;
    }
  };

  /** @param {number[]} path @param {DataNode} node @param {string} text */
  const editText = (path, node, text) => {
    const source = opened.text ?? "";
    const from = node.from ?? 0;
    let to = node.to ?? from;
    // A plain scalar's span can take the blanks before a comment, a block scalar's its line break.
    while (to > from && " \t\r\n".includes(source[to - 1] ?? "")) to--;
    const raw = source.slice(from, to);
    const write = opened.format === "yaml" ? yamlToken : tomlToken;
    const { token, expected } = write(node, raw, text);
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    const start = bom + utf8Length(source, 0, from);
    const next = splice(bytes, start, start + utf8Length(source, from, to), encoder.encode(token));
    const reopened = openFile(name, next);
    if (!opened.doc || !reopened.doc || !sameExcept(opened.doc, reopened.doc, path, expected))
      throw refused(
        said(
          "edit.others",
          "Changing this value here would change other values too, so it was not changed.",
        ),
      );
    return { next, reopened };
  };

  const set = (/** @type {import("../keep.js").Value[]} */ values) => {
    const edits = values
      .map(([path, text]) => ({ path, node: scalarAt(path), text }))
      .filter(({ node, text }) =>
        node.kind === "string" ? text !== node.value : text.trim() !== writtenOf(node),
      );
    const [first] = edits;
    if (!first) return { changed: false };
    const { next, reopened } =
      tier === "lossless" ? editJson(edits) : editText(first.path, first.node, first.text);
    bytes = next;
    opened = reopened;
    return { changed: true };
  };

  return {
    tier,
    why,
    /** The file as edited so far. */
    get bytes() {
      return bytes;
    },
    get opened() {
      return opened;
    },
    /**
     * What the editor of the value at `path` starts with: a string's value, anything else as written.
     * @param {number[]} path
     */
    valueOf(path) {
      const node = scalarAt(path);
      return { text: node.kind === "string" ? String(node.value) : writtenOf(node) };
    },
    /**
     * Set the value at `path` from the editor's text. Throws an EditRefused error that says why
     * when it cannot; the file is unchanged then.
     * @param {number[]} path
     * @param {string} text
     */
    edit(path, text) {
      return set([[path, text]]);
    },
    /**
     * Set several values. JSON opens again once for all of them and is unchanged when one cannot be
     * set; a YAML or TOML file opens after each, so the ones before it stay set.
     * @param {import("../keep.js").Value[]} values
     */
    editAll(values) {
      if (tier === "lossless") return set(values);
      return { changed: values.filter((value) => set([value]).changed).length > 0 };
    },
  };
}
