// The problems panel: parse errors and warnings with their line and column, and the JSON Schema's
// state (where the schema came from, or why there is none) with its errors. Every error is a
// button: a parse error scrolls the raw view to its line, a schema error selects its node.

import { showError } from "@endue-ai/ui";
import { Problem } from "./said.js";
import { CHECKED, nameOf } from "./schemas.js";
import { statusOf } from "./telling.js";
import { wording } from "./words.js";

/**
 * @typedef {import("./formats.js").Opened} Opened
 * @typedef {import("./schema-check.js").SchemaState} SchemaState
 * @typedef {import("./schema.js").SchemaError} SchemaError
 * @typedef {import("./said.js").Said} Said
 * @typedef {{ line(line: number, col: number): void, node(error: SchemaError): void }} PanelHooks
 */

const MAX_LISTED = 200;
const FROM = {
  picked: "from.picked",
  $schema: "from.schema",
  comment: "from.comment",
  sibling: "from.sibling",
};

/**
 * @param {Document} doc
 * @param {HTMLElement} el
 * @param {PanelHooks} hooks
 */
export function createPanel(doc, el, hooks) {
  /** @type {Opened | null} */
  let opened = null;
  /** @type {SchemaState | null} */
  let schema = null;
  /** What writes the panel's texts, which a change of language writes again in place. */
  /** @type {Array<() => void>} */
  let texts = [];

  const draw = (/** @type {() => void} */ text) => {
    texts.push(text);
    text();
  };
  const write = (/** @type {HTMLElement} */ el, /** @type {Said} */ what) =>
    draw(() => {
      el.textContent = wording(what);
    });

  const list = (
    /** @type {Said} */ title,
    /** @type {Array<{ text: Said, go(): void }>} */ items,
  ) => {
    const section = doc.createElement("section");
    const heading = doc.createElement("h2");
    write(heading, title);
    const ul = doc.createElement("ul");
    for (const item of items.slice(0, MAX_LISTED)) {
      const li = doc.createElement("li");
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "desk-row";
      write(button, item.text);
      button.addEventListener("click", item.go);
      li.append(button);
      ul.append(li);
    }
    if (items.length > MAX_LISTED) {
      const li = doc.createElement("li");
      write(li, { id: "panel.more", params: { count: items.length - MAX_LISTED } });
      ul.append(li);
    }
    section.append(heading, ul);
    return section;
  };

  /** @returns {Said} */
  const schemaText = (/** @type {SchemaState} */ s) => {
    const name = s.source ? nameOf(s.source) : "";
    const from = s.how ? { id: FROM[s.how] } : "";
    switch (s.state) {
      case "none":
        return { id: "panel.none" };
      case "loading":
        return { id: "panel.loading", params: { name } };
      case "valid":
        return { id: "panel.valid", params: { name, from } };
      case "invalid":
        return { id: "panel.invalid", params: { count: s.errors.length, name, from } };
      default:
        return s.note ?? {};
    }
  };

  /** Why the check failed, in the kit's panel. @returns {HTMLElement} */
  const failed = (/** @type {SchemaState} */ { note = {}, error }) => {
    const host = doc.createElement("div");
    host.className = "schema-state";
    draw(() => {
      const why = statusOf(new Problem(note, error));
      showError(host, {
        look: "compact",
        .../** @type {import("@endue-ai/ui").ErrorPanel} */ (why),
      });
    });
    return host;
  };

  const stateLine = (/** @type {SchemaState} */ state) => {
    if (state.state === "failed") return failed(state);
    const line = doc.createElement("p");
    line.className = `schema-state ${state.state}`;
    write(line, schemaText(state));
    return line;
  };

  const render = () => {
    texts = [];
    const parts = [];
    const docErrors = opened?.doc?.errors ?? [];
    const warnings = opened?.doc?.warnings ?? [];
    const at = (/** @type {import("./tree.js").ParseError} */ e) => ({
      text: { id: "panel.at", params: { line: e.line, column: e.col, error: e } },
      go: () => hooks.line(e.line, e.col),
    });
    if (docErrors.length > 0)
      parts.push(
        list({ id: "panel.errors", params: { count: docErrors.length } }, docErrors.map(at)),
      );
    if (warnings.length > 0) parts.push(list({ id: "panel.warnings" }, warnings.map(at)));
    if (opened?.doc && CHECKED.has(opened.format) && schema) {
      const errors = schema.errors.map((e) => ({
        text: {
          id: "panel.error",
          params: { pointer: e.pointer || { id: "where.none" }, error: e, line: e.line },
        },
        go: () => hooks.node(e),
      }));
      const section = list({ message: "JSON Schema" }, errors);
      section.querySelector("h2")?.after(stateLine(schema));
      parts.push(section);
    }
    el.replaceChildren(...parts);
    el.hidden = parts.length === 0;
    // Nothing to act on (no error, no warning, no schema or one the file matches): a small window
    // gives the panel's room to the file.
    const quiet =
      docErrors.length === 0 &&
      warnings.length === 0 &&
      (!schema || schema.state === "none" || schema.state === "valid");
    el.toggleAttribute("data-quiet", quiet);
  };

  return {
    /** @param {Opened | null} next @param {SchemaState | null} state */
    show(next, state) {
      opened = next;
      schema = state;
      render();
    },
    /** @param {SchemaState} state */
    schema(state) {
      schema = state;
      render();
    },
    relang() {
      for (const text of texts) text();
    },
  };
}
