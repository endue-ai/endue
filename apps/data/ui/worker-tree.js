// Tree layout stays beside the parsed document in the worker. Only requested rows cross the port.
import { chainOf } from "./search.js";
import { childrenOf, countOf, isBranch } from "./tree.js";
import { groupKeys } from "./tree-view.js";

const GROUP = 100;
const LIMIT = 20_000;
const bucketOf = (n) => {
  let bucket = GROUP;
  while (bucket * GROUP < n) bucket *= GROUP;
  return bucket;
};

/** `kept`: the open nodes and the selection of the tree this one replaces (after an edit). */
export function workerTree(data, snapshot, kept) {
  const expanded =
    kept?.expanded ??
    new Set((data?.roots.length ?? 0) <= 20 ? data?.roots.map((_, i) => String(i)) : []);
  let selected = kept?.selected ?? "0";
  let rows = [];
  let opening = false;
  // Kept, not made again as rows open and close: JSON Lines has one for every line of the file.
  const roots = (data?.roots ?? []).map((root, i, all) => ({
    key: String(i),
    label:
      all.length === 1
        ? "root"
        : data.rootLabel === "Line"
          ? `Line ${root.line}`
          : `Document ${i + 1}`,
    level: 1,
    chain: [root],
    setsize: all.length,
    posinset: i + 1,
  }));
  /** The selected row's index. */
  let position = 0;
  const open = (key) => {
    if (opening && rows.length < LIMIT) expanded.add(key);
    return expanded.has(key);
  };
  const addChildren = (chain, nodeKey, at, level, from, to) => {
    const node = chain.at(-1);
    const n = to - from;
    if (n > GROUP) {
      const bucket = bucketOf(n);
      for (let start = from, pos = 1; start < to; start += bucket, pos++) {
        const end = Math.min(start + bucket, to);
        const key = `${at}/[${start}-${end}]`;
        rows.push({
          key,
          label: `[${start} … ${end - 1}]`,
          level,
          chain,
          group: { from: start, to: end },
          setsize: Math.ceil(n / bucket),
          posinset: pos,
        });
        if (open(key)) addChildren(chain, nodeKey, key, level + 1, start, end);
      }
    } else {
      const children = childrenOf(node);
      for (let i = from; i < to; i++) {
        const child = children[i];
        if (child)
          addRow({
            key: `${nodeKey}/${i}`,
            label: node.kind === "array" ? String(i) : String(child.key ?? i),
            level,
            chain: [...chain, child],
            setsize: n,
            posinset: i - from + 1,
          });
      }
    }
  };
  const addRow = (row) => {
    rows.push(row);
    const { chain, key, level } = row;
    const node = chain.at(-1);
    if (isBranch(node) && open(key)) addChildren(chain, key, key, level + 1, 0, countOf(node));
  };
  const build = () => {
    rows = [];
    for (const root of roots) addRow(root);
    if (rows[position]?.key !== selected) select(rows.findIndex((row) => row.key === selected));
  };
  const safe = (row) => {
    if (!row) return undefined;
    const node = snapshot(row.chain, row.key);
    const { chain: _chain, ...rest } = row;
    return {
      ...node,
      ...rest,
      label: row.label.slice(0, 300),
      expanded: expanded.has(row.key),
      branch: !!row.group || node.branch,
      preview: row.group ? `${row.group.to - row.group.from} items` : node.preview,
    };
  };
  const summary = () => ({ count: rows.length, index: position, selected: safe(rows[position]) });
  const select = (i) => {
    position = Math.max(0, Math.min(rows.length - 1, i));
    selected = rows[position]?.key;
  };
  const toggle = (row, value = !expanded.has(row?.key)) => {
    if (!row || (!row.group && !isBranch(row.chain.at(-1)))) return;
    if (value) expanded.add(row.key);
    else expanded.delete(row.key);
    build();
  };
  build();
  return {
    state: () => ({ expanded, selected }),
    rows(from, count) {
      return { count: rows.length, items: rows.slice(from, from + count).map(safe) };
    },
    summary,
    act({ action, key, path, page = 20 }) {
      if (key !== undefined && key !== selected) {
        const found = rows.findIndex((row) => row.key === key);
        if (found >= 0) select(found);
      }
      const i = position;
      const row = rows[i];
      if (action === "toggle" || action === "Enter" || action === " ") toggle(row);
      else if (action === "ArrowDown") select(i + 1);
      else if (action === "ArrowUp") select(i - 1);
      else if (action === "Home") select(0);
      else if (action === "End") select(rows.length - 1);
      else if (action === "PageDown") select(i + page);
      else if (action === "PageUp") select(i - page);
      else if (action === "ArrowRight" && row) {
        if (!expanded.has(row.key)) toggle(row, true);
        else if (rows[i + 1]?.level === row.level + 1) select(i + 1);
      } else if (action === "ArrowLeft" && row) {
        if (expanded.has(row.key)) toggle(row, false);
        else
          for (let up = i - 1; up >= 0; up--)
            if (rows[up].level < row.level) {
              select(up);
              break;
            }
      } else if (action === "expand") {
        opening = true;
        build();
        opening = false;
      } else if (action === "collapse") {
        expanded.clear();
        selected = selected?.split("/")[0];
        build();
      } else if (action === "reveal" && path?.length) {
        const chain = chainOf(data, path);
        let at = String(path[0]);
        for (let part = 1; part < chain.length; part++) {
          expanded.add(at);
          for (const group of groupKeys(at, countOf(chain[part - 1]), path[part]))
            expanded.add(group);
          at += `/${path[part]}`;
        }
        selected = at;
        build();
      }
      return summary();
    },
  };
}
