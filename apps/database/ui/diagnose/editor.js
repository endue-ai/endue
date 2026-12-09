// The SQL problems in the console editor (PG-30, ADR 0294), through the editor component's own lint
// extension: a pause after typing stops (and never while an IME composes) the text goes to the parse
// worker's check with what the controller says to check against (`problemsContext`), and what it
// finds is underlined, marked in the gutter and told on hover. F8 and Shift+F8 step to the next and
// previous problem and say it on the status line; Mod+. opens the list of them, a listbox a screen
// reader reads (Escape goes back to the text). Only PostgreSQL consoles are checked, never a
// read-only DDL view; typing sends nothing to the server. A run's answers win over the check.
// Warnings (ADR 0328) are drawn as warnings, their identifier under the message and their fix as
// its action; the fix command applies the one at the caret, only while its text is what was checked.

import { textOf } from "../editor/facade.js";
import { dialectFacet } from "../editor/lexing.js";
import { phrases } from "../editor/phrases.js";
import { sqlParser } from "../sql/parse/client.js";
import { languageOf, t } from "../strings/index.js";
import {
  forEachDiagnostic,
  keymap,
  linter,
  lintGutter,
  nextDiagnostic,
  openLintPanel,
  Prec,
  previousDiagnostic,
  StateEffect,
} from "../vendor/editor/editor-component.mjs";
import { createChecks } from "./requests.js";
import { sentence } from "./text.js";

/**
 * @typedef {(action: string, ...args: unknown[]) => unknown} Act
 * @typedef {import("../vendor/editor/editor-component.mjs").EditorView} View
 * @typedef {import("./requests.js").Context & { doc: string }} ProblemsContext
 * @typedef {"list" | "next" | "previous" | "fix"} Step
 * @typedef {{ message: string, severity: string, source?: string, actions?: Array<{ name: string,
 *   apply(view: View, from: number, to: number): void }> }} Drawn
 */

/** The pause after the last change before a check, in milliseconds. */
export const DELAY = 300;
/** Problems drawn at most; the list says the first ones. */
export const MAX_DRAWN = 1000;
const recheck = StateEffect.define();
/** Who found a problem, under its message. */
const SOURCES = {
  get syntax() {
    return t("diagnose.editor.postgresqlsParser");
  },
  get names() {
    return t("diagnose.editor.theCachedSchema");
  },
  get server() {
    return t("diagnose.editor.theServer");
  },
};

/** Resolves once an IME's composition ends. */
const composed = (/** @type {View} */ view) =>
  new Promise((resolve) => {
    const done = () => {
      view.contentDOM.removeEventListener("compositionend", done);
      resolve(undefined);
    };
    view.contentDOM.addEventListener("compositionend", done);
  });

const checked = (
  /** @type {import("../vendor/editor/editor-component.mjs").EditorState} */ state,
) => state.facet(dialectFacet) === "postgresql" && !state.readOnly;

/**
 * The problems extension and what the console's editor does with it.
 * @param {Act} act
 * @param {() => import("./requests.js").Checking | undefined} [parser]
 */
export function sqlProblems(act, parser = sqlParser) {
  const checks = createChecks(parser);
  const models = new WeakMap();
  let nextModel = 0;
  /** What the last check was made against, so a recheck only checks when it changed. */
  let against = "";
  const keyOf = (/** @type {ProblemsContext | undefined} */ c) => {
    if (!c) return "";
    if (c.model && !models.has(c.model)) models.set(c.model, ++nextModel);
    const warned = c.warnings ? (c.off ?? []).join(",") : "-";
    return `${languageOf()}|${c.doc}|${c.syntax}|${c.names}|${warned}|${c.model ? models.get(c.model) : 0}`;
  };

  /** @param {View} view */
  const source = async (view) => {
    const state = view.state;
    if (!checked(state)) return [];
    if (view.compositionStarted) await composed(view);
    const context = /** @type {ProblemsContext | undefined} */ (await act("problemsContext"));
    against = keyOf(context);
    if (!context || (!context.syntax && !context.names && !context.warnings)) return [];
    const sql = textOf(state.doc);
    const done = await checks.check(context.doc, sql, context);
    return (done?.problems ?? []).slice(0, MAX_DRAWN).map((p) => {
      const from = Math.min(p.from, sql.length);
      const to = Math.min(Math.max(p.to, p.from), sql.length);
      if (p.kind !== "warning")
        return {
          from,
          to,
          severity: /** @type {const} */ ("error"),
          message: p.message,
          source: SOURCES[p.kind],
        };
      const fix = p.fix;
      const old = sql.slice(from, to);
      return {
        from,
        to,
        severity: /** @type {const} */ ("warning"),
        message: p.message,
        source: t("diagnose.editor.warning", { rule: p.rule ?? "" }),
        ...(fix
          ? {
              actions: [
                {
                  name: fix.title,
                  apply: (
                    /** @type {View} */ v,
                    /** @type {number} */ a,
                    /** @type {number} */ b,
                  ) => applyFix(v, a, b, old, fix),
                },
              ],
            }
          : {}),
      };
    });
  };

  /** Replaces a warning's text with its fix, unless the text changed since it was checked. */
  const applyFix = (
    /** @type {View} */ view,
    /** @type {number} */ from,
    /** @type {number} */ to,
    /** @type {string} */ old,
    /** @type {{ title: string, text: string }} */ fix,
  ) => {
    if (view.state.sliceDoc(from, to) !== old) {
      act("say", t("diagnose.editor.notFixedTheStatementChangedSince"));
      return false;
    }
    view.dispatch({ changes: { from, to, insert: fix.text }, userEvent: "input.fix" });
    act("say", t("diagnose.editor.fixed", { title: String(fix.title) }));
    return true;
  };

  /** The fix of the warning at the caret, or says there is none. */
  const fixAt = (/** @type {View} */ view) => {
    const head = view.state.selection.main.head;
    /** @type {{ d: Drawn, from: number, to: number } | undefined} */
    let found;
    forEachDiagnostic(view.state, (/** @type {Drawn} */ d, from, to) => {
      if (!found && d.actions?.length && from <= head && head <= to) found = { d, from, to };
    });
    const action = found?.d.actions?.[0];
    if (!found || !action) act("say", t("diagnose.editor.noFixForASqlWarning"));
    else action.apply(view, found.from, found.to);
    return true;
  };

  /** Move to a problem and say it, or open the list; false when this editor is not checked. */
  const step = (/** @type {View} */ view, /** @type {Step} */ what) => {
    if (!checked(view.state)) return false;
    if (what === "list") return openLintPanel(view);
    if (what === "fix") return fixAt(view);
    /** @type {Array<{ d: Drawn, from: number, to: number }>} */
    const found = [];
    forEachDiagnostic(view.state, (/** @type {Drawn} */ d, from, to) =>
      found.push({ d, from, to }),
    );
    if (found.length === 0) {
      act("say", t("diagnose.editor.noProblemsInThisScript"));
      return true;
    }
    (what === "next" ? nextDiagnostic : previousDiagnostic)(view);
    const { from, to } = view.state.selection.main;
    const at = Math.max(
      0,
      found.findIndex((p) => p.from === from && p.to === to),
    );
    const { d } = /** @type {{ d: Drawn }} */ (found[at]);
    const said = { at: at + 1, total: found.length, message: sentence(d.message) };
    act(
      "say",
      d.severity === "warning"
        ? t("diagnose.editor.problemOfAsAWarning", { ...said, source: d.source ?? "" })
        : t("diagnose.editor.problemOf", said),
    );
    return true;
  };

  return {
    extension: [
      phrases,
      linter(source, {
        delay: DELAY,
        needsRefresh: (update) =>
          update.transactions.some((tr) => tr.effects.some((e) => e.is(recheck))),
      }),
      lintGutter(),
      Prec.high(
        keymap.of([
          {
            key: "F8",
            run: (view) => step(view, "next"),
            shift: (view) => step(view, "previous"),
            preventDefault: true,
          },
          { key: "Mod-.", run: (view) => step(view, "list"), preventDefault: true },
        ]),
      ),
    ],
    step,
    /** Check again when what the check is made against changed (the schema cache, a setting). */
    async recheck(/** @type {View} */ view) {
      if (!checked(view.state)) return;
      const next = keyOf(/** @type {ProblemsContext | undefined} */ (await act("problemsContext")));
      if (next !== against) view.dispatch({ effects: recheck.of(null) });
    },
    /** The console `doc` closed. */
    closed: (/** @type {string} */ doc) => checks.forget(doc),
    /** A run of the console `doc`: what the server said wins over the check. */
    ran(
      /** @type {View} */ view,
      /** @type {string} */ doc,
      /** @type {import("../execute.js").Execution} */ execution,
    ) {
      if (checks.remember(doc, execution) && checked(view.state))
        view.dispatch({ effects: recheck.of(null) });
    },
  };
}
