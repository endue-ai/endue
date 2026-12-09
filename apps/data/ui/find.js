// The find bar: search over keys and values (Mod+F, Mod+G, Enter), each match selected in the tree,
// and which one of how many it is. A masked value is never shown in it.

import { chainOf, search } from "./search.js";
import { isBranch, pathOf, previewOf } from "./tree.js";
import { MASK } from "./tree-view.js";
import { wording } from "./words.js";

/**
 * @typedef {import("./data.js").Shown} Shown
 * @typedef {import("./tree.js").DataNode} DataNode
 * @typedef {import("./search.js").Match} Match
 * @typedef {object} FindHooks
 * @property {() => Shown | null} model The file shown
 * @property {(chain: DataNode[]) => boolean} masked
 * @property {(path: number[]) => unknown} reveal Select the node at a path in the tree
 * @property {() => void} focus Give the tree the focus
 * @property {(action: () => unknown) => unknown} safely
 */

/**
 * @param {Document} doc
 * @param {FindHooks} hooks
 */
export function createFind(doc, hooks) {
  const input = /** @type {HTMLInputElement} */ (doc.getElementById("search"));
  const count = /** @type {HTMLElement} */ (doc.getElementById("search-count"));
  /** @type {{ query: string, matches: Match[], more: boolean, at: number }} */
  let found = { query: "", matches: [], more: false, at: -1 };
  /** @type {import("./said.js").Said} */
  let shown = {};

  const say = (/** @type {typeof shown} */ what) => {
    shown = what;
    count.textContent = wording(what);
  };
  const reset = () => {
    found = { query: "", matches: [], more: false, at: -1 };
    say({});
  };

  /** Go to the next (or previous) match, searching first when the query changed. */
  const nextMatch = async (/** @type {number} */ step) => {
    const model = hooks.model();
    const data = model?.opened.doc;
    const remote = model?.opened.remote;
    const query = input.value.trim();
    if (!data || query === "") return reset();
    if (query !== found.query) {
      const { matches, more } = remote
        ? await remote.request("search", { query })
        : search(data, query, hooks.masked);
      if (model !== hooks.model() || query !== input.value.trim()) return;
      found = { query, matches, more, at: -1 };
    }
    const total = found.matches.length;
    if (total === 0) return say({ id: "find.none", params: { query } });
    found.at = (found.at + step + total) % total;
    const match = /** @type {Match} */ (found.matches[found.at]);
    hooks.reveal(match.path);
    const node = remote
      ? await remote.request("node", { path: match.path })
      : nodeAt(chainOf(data, match.path));
    if (model !== hooks.model()) return;
    const params = {
      at: found.at + 1,
      total: `${total}${found.more ? "+" : ""}`,
      where: node.dotted || { id: "where.root" },
    };
    say(
      node.branch
        ? { id: "find.at", params }
        : { id: "find.value", params: { ...params, value: node.preview } },
    );
  };
  const nodeAt = (/** @type {DataNode[]} */ chain) => {
    const node = chain.at(-1);
    return {
      dotted: pathOf(chain),
      branch: !node || isBranch(node),
      preview: node && (hooks.masked(chain) ? MASK : previewOf(node)),
    };
  };
  const next = (step = 1) => hooks.safely(() => nextMatch(step));

  doc.getElementById("search-next")?.addEventListener("click", () => next());
  input.addEventListener("input", () => {
    if (input.value.trim() !== found.query) say({});
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      next(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape" && input.value !== "") {
      event.preventDefault();
      input.value = "";
      reset();
      hooks.focus();
    }
  });
  doc.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "f") {
      event.preventDefault();
      input.focus();
      input.select();
    } else if (key === "g") {
      event.preventDefault();
      next(event.shiftKey ? -1 : 1);
    }
  });

  return { reset, relang: () => say(shown) };
}
