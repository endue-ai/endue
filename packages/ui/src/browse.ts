/** Browsing (ADR 0957): what browse.css cannot do by itself. */

/**
 * The pages to offer of `count` while page `at` shows, from 1: the first, the last and those beside the
 * one that shows, with `null` for what is left out. One page alone is never left out: its number takes
 * no more room than the gap.
 */
export function pageNumbers(at: number, count: number): (number | null)[] {
  const here = Math.min(Math.max(1, Math.trunc(at) || 1), Math.max(1, count));
  const shown = [...new Set([1, here - 1, here, here + 1, count])]
    .filter((page) => page >= 1 && page <= count)
    .sort((a, b) => a - b);
  return shown.flatMap((page, i) => {
    const left = page - (shown[i - 1] ?? 0) - 1;
    return left === 0 ? [page] : left === 1 ? [page - 1, page] : [null, page];
  });
}

/** Letters typed within this belong to one word. */
const TYPING_MS = 700;

/**
 * The keys of a tree of rows (`.desk-tree`, `role="tree"`) that the page draws and that answer a press.
 * Tab goes to one row of it, the chosen one if there is. The arrows go to the row over and under; Right
 * opens a row and then goes into it, Left closes it and then goes to the row it is under; Home and End
 * go to the ends, letters to the next row that begins with them, and Enter and Space press the row. A
 * page may draw its rows again whenever it likes: the focus goes back to the row that stands where the
 * last one stood.
 */
export function treeKeys(tree: HTMLElement): void {
  const rows = () => [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')];
  const level = (row?: HTMLElement) => Number(row?.getAttribute("aria-level")) || 1;
  let at = 0;
  let within = false;
  let typed = "";
  let typedAt = 0;

  const settle = (all = rows()) => {
    // Tab comes to the chosen row, and to the one the focus left where none is.
    const chosen = within
      ? -1
      : all.findIndex((row) => row.getAttribute("aria-selected") === "true");
    at = chosen >= 0 ? chosen : Math.max(0, Math.min(at, all.length - 1));
    all.forEach((row, i) => {
      row.tabIndex = i === at ? 0 : -1;
    });
    // The rows were drawn again under the focus, which fell to the page.
    const { activeElement, body } = tree.ownerDocument;
    if (within && (!activeElement || activeElement === body)) all[at]?.focus();
  };
  const go = (to: number) => {
    const all = rows();
    if (to < 0 || to >= all.length) return;
    at = to;
    settle(all);
    all[at]?.focus();
  };
  const find = (letter: string) => {
    const now = Date.now();
    typed = now - typedAt > TYPING_MS ? letter : typed + letter;
    typedAt = now;
    const all = rows();
    const names = all.map((row) =>
      (row.querySelector(".desk-tree-name") ?? row).textContent.trim().toLowerCase(),
    );
    // The first letter leaves the row it is on; the next ones may stay with it.
    const from = typed.length > 1 ? at : at + 1;
    const next = names
      .map((_, i) => (from + i) % all.length)
      .find((i) => names[i]?.startsWith(typed));
    if (next !== undefined) go(next);
  };

  tree.addEventListener("focusin", (event) => {
    within = true;
    const row = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    const to = row ? rows().indexOf(row) : -1;
    if (to >= 0 && to !== at) {
      at = to;
      settle();
    }
  });
  tree.addEventListener("focusout", (event) => {
    const left = event.target as HTMLElement;
    if (event.relatedTarget) within = tree.contains(event.relatedTarget as Node);
    // To nowhere: the window lost the focus, or the row was taken away under it, which is no leaving.
    else
      queueMicrotask(() => {
        if (left.isConnected) within = false;
      });
  });
  tree.addEventListener("keydown", (event) => {
    const all = rows();
    const row = all[at];
    // A field or a button in a row keeps its own keys.
    if (!row || event.target !== row || event.metaKey || event.ctrlKey || event.altKey) return;
    const open = row.getAttribute("aria-expanded");
    const under = level(all[at + 1]) > level(row);
    const over = all.findLastIndex((other, i) => i < at && level(other) < level(row));
    const steps: Record<string, () => void> = {
      ArrowDown: () => go(at + 1),
      ArrowUp: () => go(at - 1),
      ArrowRight: () => (open === "false" ? row.click() : under && go(at + 1)),
      ArrowLeft: () => (open === "true" ? row.click() : go(over)),
      Home: () => go(0),
      End: () => go(all.length - 1),
      Enter: () => row.click(),
      " ": () => row.click(),
    };
    const step = steps[event.key];
    if (!step && (event.key.length > 1 || event.isComposing)) return;
    event.preventDefault();
    if (step) step();
    else find(event.key.toLowerCase());
  });
  new MutationObserver(() => settle()).observe(tree, { childList: true, subtree: true });
  settle();
}
