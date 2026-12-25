// Find and replace in a note: the bar over the text (its markup is index.html's template), its keys and
// what it says. The component finds and marks. The bar keeps what is looked for from one note to the
// next, counts the matches (matches.js), and goes to the first of them while the words are typed.
import { findMatches, firstFrom, wholeCharacters } from "./matches.js";
import {
  closeSearchPanel,
  EditorView,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceNext,
  runScopeHandlers,
  SearchQuery,
  search,
  setSearchQuery,
} from "./vendor/editor/editor-component.mjs";
import { label } from "./words.js";

/**
 * @typedef {import("./vendor/editor/editor-component.mjs").EditorView} View
 * @typedef {InstanceType<typeof SearchQuery>} Query
 */

/** How long after a key or an edit the matches are counted, in ms. */
const PAUSE = 100;
/** A longer selection is text to work in, not words to find. */
const LONGEST = 200;
/** What stays in sight over and under a match: a line or two, in px. */
const AROUND = 48;

/** @type {(words: string, replace?: string, caseSensitive?: boolean, wholeWord?: boolean) => Query} */
const queryOf = (words, replace = "", caseSensitive = false, wholeWord = false) =>
  new SearchQuery({
    search: words,
    replace,
    caseSensitive,
    wholeWord,
    literal: true,
    test: wholeCharacters(words, wholeWord),
  });

/** Put the replacement in place of every match, as one step to undo. Answers how many there were. */
function replaceEvery(/** @type {View} */ view, /** @type {Query} */ query) {
  if (!query.valid) return 0;
  const changes = [];
  const cursor = query.getCursor(view.state);
  for (let next = cursor.next(); !next.done; next = cursor.next())
    changes.push({ from: next.value.from, to: next.value.to, insert: query.replace });
  if (changes.length > 0) view.dispatch({ changes, userEvent: "input.replace.all" });
  return changes.length;
}

/** @param {import("@endue-ai/app-sdk").AppMessages} messages */
export function createFinder(messages) {
  const { t } = messages;
  /** What is looked for, in this note and the next one opened. */
  let asked = queryOf("");
  /** The bar on screen. @type {ReturnType<typeof createBar> | undefined} */
  let bar;
  messages.onChange(() => bar?.show());

  function createBar(/** @type {View} */ view) {
    const doc = view.dom.ownerDocument;
    const template = /** @type {HTMLTemplateElement} */ (doc.getElementById("find-bar"));
    const part = doc.importNode(template.content, true);
    label(part, t);
    const dom = /** @type {HTMLElement} */ (part.firstElementChild);
    const named = (/** @type {string} */ name) =>
      /** @type {HTMLInputElement} */ (dom.querySelector(`[name="${name}"]`));
    const field = named("search");
    const replacement = named("replace");
    const caseBox = named("case");
    const wordBox = named("word");
    const count = /** @type {HTMLElement} */ (dom.querySelector(".count"));

    /** The matches in the text as it is, once counted. @type {import("./matches.js").Found | undefined} */
    let found;
    /** How many matches the last command replaced, until something else happens. */
    let replaced = 0;
    /** Where the person is in the text: words being typed are looked for from there on. */
    let anchor = view.state.selection.main.from;
    /** Words were typed that nothing has looked for yet. */
    let typed = false;
    let stop = () => {};

    const words = () => {
      const number = new Intl.NumberFormat(messages.language());
      if (replaced > 0) return t("find.replaced", { count: number.format(replaced) });
      if (!found || !asked.valid) return "";
      const { matches, more } = found;
      if (matches.length === 0) return t("find.none");
      const total = `${number.format(matches.length)}${more ? "+" : ""}`;
      const { from, to } = view.state.selection.main;
      const at = firstFrom(matches, from);
      const here = matches[at];
      return here?.from === from && here?.to === to
        ? t("find.at", { at: number.format(at + 1), count: total })
        : t("find.matches", { count: total });
    };
    const show = () => {
      count.textContent = words();
    };

    /** Go to the first match from where the person was, or to the first of all past the last. */
    const go = (/** @type {import("./matches.js").Found} */ { matches, more }) => {
      const near = matches[firstFrom(matches, anchor)];
      // More of them than were counted: the nearest may be one that was not.
      const beyond = near || !more ? undefined : asked.getCursor(view.state, anchor).next();
      const match = near ?? (beyond && !beyond.done ? beyond.value : matches[0]);
      if (!match) return;
      const start = anchor;
      view.dispatch({
        selection: { anchor: match.from, head: match.to },
        effects: EditorView.scrollIntoView(match.from, { yMargin: AROUND }),
        userEvent: "select.search",
      });
      anchor = start;
    };
    /** Count the matches again, a moment after the last change. */
    const look = () => {
      stop();
      found = undefined;
      if (!asked.valid) return show();
      const timer = setTimeout(() => {
        stop = findMatches(view.state, asked, (all) => {
          found = all;
          if (typed) go(all);
          typed = false;
          show();
        });
      }, PAUSE);
      stop = () => clearTimeout(timer);
    };

    /** Look for what the fields say now. Answers whether they say anything new. */
    const commit = () => {
      const query = queryOf(field.value, replacement.value, caseBox.checked, wordBox.checked);
      if (query.eq(asked)) return false;
      view.dispatch({ effects: setSearchQuery.of(query) });
      return true;
    };
    const run = (/** @type {(view: View) => unknown} */ command) => {
      // Found from where the person is, not from what half the words had found.
      if (typed) view.dispatch({ selection: { anchor } });
      replaced = 0;
      command(view);
      if (found) show();
    };
    const replaceAll = () =>
      run(() => {
        const many = replaceEvery(view, asked);
        replaced = many;
        show();
      });

    for (const input of [field, caseBox, wordBox])
      input.addEventListener("input", () => {
        // An input method says the same words again when it is done with them.
        if (commit()) typed = asked.valid;
      });
    replacement.addEventListener("input", commit);
    named("previous").addEventListener("click", () => run(findPrevious));
    named("next").addEventListener("click", () => run(findNext));
    named("one").addEventListener("click", () => run(replaceNext));
    named("all").addEventListener("click", replaceAll);
    named("close").addEventListener("click", () => closeSearchPanel(view));
    dom.addEventListener("keydown", (event) => {
      // The key that ends a syllable is the input method's.
      if (event.isComposing) return;
      const enter = event.key === "Enter" ? event.target : undefined;
      if (enter === field) run(event.shiftKey ? findPrevious : findNext);
      else if (enter === replacement && (event.metaKey || event.ctrlKey)) replaceAll();
      else if (enter === replacement) run(replaceNext);
      else if (!runScopeHandlers(view, event, "search-panel")) return;
      event.preventDefault();
    });

    /** Write what is looked for in the fields, where they do not say it already. */
    const take = () => {
      if (field.value !== asked.search) field.value = asked.search;
      if (replacement.value !== asked.replace) replacement.value = asked.replace;
      caseBox.checked = asked.caseSensitive;
      wordBox.checked = asked.wholeWord;
    };
    take();
    look();

    return {
      dom,
      top: true,
      show,
      focus() {
        field.focus();
        field.select();
      },
      holdsFocus: () => dom.contains(doc.activeElement),
      update(/** @type {import("./vendor/editor/editor-component.mjs").ViewUpdate} */ update) {
        const before = asked;
        for (const { effects } of update.transactions)
          for (const effect of effects) if (effect.is(setSearchQuery)) asked = effect.value;
        if (!asked.eq(before)) take();
        if (update.docChanged) anchor = update.changes.mapPos(anchor);
        if (update.selectionSet) anchor = update.state.selection.main.from;
        // The person is in the text again: nothing moves them there.
        if (update.docChanged || update.selectionSet) typed = false;
        const other = asked.search !== before.search || asked.test !== before.test;
        if (update.docChanged || other || asked.caseSensitive !== before.caseSensitive) {
          replaced = 0;
          look();
        } else if (update.selectionSet && found) {
          replaced = 0;
          show();
        }
      },
      destroy() {
        stop();
        bar = undefined;
      },
    };
  }

  /** Show the bar with the words selected in the text, or the last ones looked for, and type there. */
  function open(/** @type {View} */ view) {
    if (!bar?.holdsFocus()) {
      const { from, to } = view.state.selection.main;
      const words = to - from > LONGEST ? "" : view.state.sliceDoc(from, to);
      const query =
        words && !words.includes("\n")
          ? queryOf(words, asked.replace, asked.caseSensitive, asked.wholeWord)
          : asked;
      openSearchPanel(view);
      view.dispatch({ effects: setSearchQuery.of(query) });
    }
    bar?.focus();
    return true;
  }
  /** Find what was looked for last, in this note too; with nothing to find, ask for it. */
  const again = (/** @type {(view: View) => boolean} */ command) => (/** @type {View} */ view) => {
    if (!asked.valid) return open(view);
    if (!asked.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(asked) });
    return command(view);
  };

  const anywhere = { scope: "editor search-panel", preventDefault: true };
  return {
    open,
    extension: search({
      top: true,
      literal: true,
      createPanel(view) {
        bar = createBar(view);
        return bar;
      },
      scrollToMatch: (range) => EditorView.scrollIntoView(range, { yMargin: AROUND }),
    }),
    /** `Mod+Shift+G` is the desk's (Git), so the match before is Shift+F3. */
    keys: [
      { key: "Mod-f", run: open, ...anywhere },
      { key: "F3", run: again(findNext), shift: again(findPrevious), ...anywhere },
      { key: "Mod-g", run: again(findNext), ...anywhere },
      { key: "Escape", run: closeSearchPanel, scope: "editor search-panel" },
    ],
  };
}
