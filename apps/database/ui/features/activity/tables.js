// The activity panel's sections (panel.js holds the toolbar and draws these on each new state): who
// waits for whom as a tree, the sessions as a table whose columns sort, the selected session's
// statement with Cancel and End, and the locks. A row and a tree item carry the session's process
// id (`data-pid`), a column's button its sort key (`data-sort`), a button its control
// (`data-ctl`); panel.js listens for them. Colours are activity.css's tokens.

import { el } from "../../dom.js";
import { oneLine } from "../../execute.js";
import { number, t } from "../../strings/index.js";
import { durationOf, waitText } from "./model.js";
import { nothingToCancel, refusal, roleOn } from "./signal.js";
import { blockingTree } from "./tree.js";

/**
 * @typedef {import("./model.js").Session} Session
 * @typedef {import("./model.js").Read} Read
 * @typedef {import("./model.js").SortKey} SortKey
 * @typedef {import("./tree.js").TreeNode} TreeNode
 * @typedef {import("./controller.js").ActivityState} ActivityState
 */

/** The sessions' columns: the heading's message, sort key. */
const COLUMNS = /** @type {const} */ ([
  ["features.activity.tables.pid", "pid"],
  ["features.activity.tables.user", "user"],
  ["features.activity.panel.database", "database"],
  ["features.activity.tables.application", "application"],
  ["features.activity.tables.client", "client"],
  ["features.activity.tables.state", "state"],
  ["features.activity.tables.inState", "stateMs"],
  ["features.activity.tables.transaction", "xactMs"],
  ["features.activity.tables.query", "queryMs"],
  ["features.activity.tables.waitsForColumn", "wait"],
]);
/** The locks' columns, by their headings' messages. */
const LOCK_COLUMNS = [
  "features.activity.tables.pid",
  "features.activity.tables.type",
  "features.activity.tables.on",
  "features.activity.tables.mode",
  "features.activity.tables.held",
  "features.activity.tables.waitingFor",
];
/** At most this many locks are drawn; the rest are counted. */
const LOCKS_DRAWN = 200;
/** What marks the view's own session and the app's others on this desk: its message. */
const MARKS = {
  view: "features.activity.tables.thisView",
  desk: "features.activity.tables.thisApp",
};

const who = (/** @type {Session | undefined} */ s) =>
  s
    ? [s.user ?? t("features.activity.signal.anotherRole"), s.application]
        .filter(Boolean)
        .join(" · ")
    : "";
const section = (
  /** @type {Document} */ doc,
  /** @type {string} */ part,
  /** @type {string} */ title,
) => el(doc, "section", { "data-part": part, class: "activity-section" }, el(doc, "h2", {}, title));

/**
 * Who waits for whom, in the database the filter keeps; empty when nobody waits.
 * @param {Document} doc
 * @param {ActivityState} state
 */
export function treeSection(doc, state) {
  const read = state.read;
  const db = state.filters.database;
  const roots = read
    ? blockingTree(read.sessions, read.locks).filter((n) => !db || n.session?.database === db)
    : [];
  const waiting = read?.sessions.filter((s) => s.blockedBy.length).length ?? 0;
  const box = section(doc, "tree", t("features.activity.tables.waitingCount", { count: waiting }));
  box.hidden = roots.length === 0;
  const item = (/** @type {TreeNode} */ node) => {
    const s = node.session;
    const name =
      node.pid === 0 ? t("features.activity.tables.aPreparedTransaction") : `${node.pid} ${who(s)}`;
    const line = node.lock
      ? t(
          node.held ? "features.activity.tables.waitsForHeld" : "features.activity.tables.waitsFor",
          {
            name,
            time: durationOf(node.waitMs),
            lock: t("features.activity.tables.lockOn", {
              mode: node.lock.mode,
              target: node.lock.target,
            }),
            held: node.held?.mode,
          },
        )
      : [
          name,
          s?.state,
          s?.xactMs
            ? t("features.activity.tables.inATransactionFor", { time: durationOf(s.xactMs) })
            : "",
        ]
          .filter(Boolean)
          .join(" · ");
    const li = el(
      doc,
      "li",
      {
        role: "treeitem",
        "data-pid": String(node.pid),
        "aria-expanded": node.children.length ? "true" : undefined,
      },
      el(
        doc,
        "span",
        { class: "activity-node" },
        node.again
          ? t("features.activity.tables.againTheyWaitInACircle", { line: String(line) })
          : line,
      ),
    );
    if (node.children.length)
      li.append(el(doc, "ul", { role: "group" }, ...node.children.map(item)));
    return li;
  };
  box.append(
    el(
      doc,
      "ul",
      {
        role: "tree",
        class: "activity-tree",
        "aria-label": t("features.activity.tables.whoWaitsForWhom"),
      },
      ...roots.map(item),
    ),
  );
  return box;
}

/**
 * The sessions the filters leave, in the order asked, and the selected one's details.
 * @param {Document} doc
 * @param {ActivityState} state
 * @param {Session[]} shown
 */
export function sessionsSection(doc, state, shown) {
  const total = state.read?.sessions.length ?? 0;
  const box = section(
    doc,
    "sessions",
    t("features.activity.tables.sessionsOf", { shown: shown.length, total }),
  );
  const { key, desc } = state.sort;
  const head = el(
    doc,
    "tr",
    {},
    ...COLUMNS.map(([message, sort]) =>
      el(
        doc,
        "th",
        {
          scope: "col",
          "aria-sort": sort === key ? (desc ? "descending" : "ascending") : undefined,
        },
        el(
          doc,
          "button",
          { type: "button", class: "desk-btn desk-btn-quiet", "data-sort": sort },
          t(message),
          sort === key ? ` ${desc ? "↓" : "↑"}` : "",
        ),
      ),
    ),
    el(doc, "th", { scope: "col" }, t("features.activity.tables.statement")),
  );
  const focusable = shown.some((s) => s.pid === state.selected) ? state.selected : shown[0]?.pid;
  const rows = shown.map((s) =>
    el(
      doc,
      "tr",
      {
        "data-pid": String(s.pid),
        "aria-selected": String(s.pid === state.selected),
        tabindex: s.pid === focusable ? "0" : "-1",
      },
      el(
        doc,
        "td",
        {},
        String(s.pid),
        s.own ? el(doc, "span", { class: "desk-badge" }, t(MARKS[s.own])) : undefined,
      ),
      ...[s.user, s.database, s.application, s.client, s.state].map((v) =>
        el(doc, "td", {}, v ?? ""),
      ),
      ...[s.stateMs, s.xactMs, s.queryMs].map((ms) =>
        el(doc, "td", { class: "activity-age" }, durationOf(ms)),
      ),
      el(
        doc,
        "td",
        {},
        [
          waitText(s) ?? "",
          s.blockedBy.length
            ? t("features.activity.tables.by", { pids: s.blockedBy.join(", ") })
            : "",
        ].join(s.blockedBy.length ? " · " : ""),
      ),
      el(
        doc,
        "td",
        { class: "activity-sql" },
        s.hidden ? t("features.activity.tables.hidden") : oneLine(s.query ?? ""),
      ),
    ),
  );
  const table = el(
    doc,
    "table",
    { class: "desk-table activity-table", "aria-label": t("features.activity.tables.sessions") },
    el(doc, "thead", {}, head),
    el(doc, "tbody", {}, ...rows),
  );
  box.append(el(doc, "div", { class: "activity-scroll" }, table));
  const picked = state.read?.sessions.find((s) => s.pid === state.selected);
  if (picked) box.append(details(doc, state, picked));
  else if (shown.length === 0)
    box.append(
      el(doc, "p", { class: "desk-muted" }, t("features.activity.tables.noSessionIsLeftByThe")),
    );
  return box;
}

/** The selected session: who, its statement (cut, whole on request), Cancel and End. */
function details(
  /** @type {Document} */ doc,
  /** @type {ActivityState} */ state,
  /** @type {Session} */ s,
) {
  const query = s.hidden
    ? t("features.activity.tables.hiddenThePgReadAllStats")
    : (s.query ?? t("features.activity.tables.noStatementYet"));
  const long = query.length > 400;
  const where = [
    roleOn(s),
    s.application,
    s.client,
    s.state
      ? t("features.activity.signal.stateFor", { state: s.state, time: durationOf(s.stateMs) })
      : "",
  ];
  const refused = refusal(/** @type {never} */ (state.conn));
  const box = el(
    doc,
    "div",
    {
      class: "activity-details",
      "aria-label": t("features.activity.tables.session", { pid: String(s.pid) }),
    },
    el(doc, "p", { class: "activity-who" }, `${s.pid} · ${where.filter(Boolean).join(" · ")}`),
    el(
      doc,
      "pre",
      { class: "activity-query desk-code is-wrap" },
      long && !state.whole ? `${query.slice(0, 399)}…` : query,
    ),
    el(
      doc,
      "div",
      { class: "activity-actions" },
      long
        ? el(
            doc,
            "button",
            { type: "button", class: "desk-btn desk-btn-quiet", "data-ctl": "whole" },
            state.whole
              ? t("features.activity.tables.shorter")
              : t("features.activity.tables.wholeStatement"),
          )
        : undefined,
      el(
        doc,
        "button",
        {
          type: "button",
          class: "desk-btn",
          "data-ctl": "cancel",
          disabled: Boolean(refused || nothingToCancel(s)),
          title: nothingToCancel(s) || t("features.activity.tables.cancelItsStatementC"),
        },
        t("features.activity.tables.cancelStatement"),
      ),
      el(
        doc,
        "button",
        {
          type: "button",
          class: "desk-btn desk-btn-danger",
          "data-ctl": "end",
          disabled: Boolean(refused) || s.own === "view",
          title: t("features.activity.tables.endTheSessionE"),
        },
        t("features.activity.tables.endSession"),
      ),
    ),
  );
  if (refused) box.append(el(doc, "p", { class: "desk-muted" }, refused));
  return box;
}

/**
 * The locks in the database the filter keeps (without the view's reads'), waiting ones first.
 * @param {Document} doc
 * @param {ActivityState} state
 */
export function locksSection(doc, state) {
  const read = /** @type {Read} */ (state.read);
  const { database, own } = state.filters;
  const reads = new Set(read.sessions.filter((s) => s.reads).map((s) => s.pid)).add(read.own);
  const locks = read.locks.filter(
    (l) =>
      (!database || l.database === null || l.database === database) && !(own && reads.has(l.pid)),
  );
  const box = section(
    doc,
    "locks",
    t("features.activity.tables.locksCount", {
      count: `${number(locks.length)}${read.more ? "+" : ""}`,
    }),
  );
  const rows = locks
    .slice(0, LOCKS_DRAWN)
    .map((l) =>
      el(
        doc,
        "tr",
        { "data-pid": String(l.pid) },
        ...[
          String(l.pid),
          l.type,
          l.target,
          l.mode,
          l.granted
            ? t("features.activity.tables.isHeld")
            : t("features.activity.tables.isWaiting"),
          durationOf(l.waitMs),
        ].map((v) => el(doc, "td", {}, v)),
      ),
    );
  const table = el(
    doc,
    "table",
    { class: "desk-table activity-table", "aria-label": t("features.activity.tables.locks") },
    el(
      doc,
      "thead",
      {},
      el(doc, "tr", {}, ...LOCK_COLUMNS.map((h) => el(doc, "th", { scope: "col" }, t(h)))),
    ),
    el(doc, "tbody", {}, ...rows),
  );
  box.append(el(doc, "div", { class: "activity-scroll" }, table));
  if (locks.length > LOCKS_DRAWN)
    box.append(
      el(
        doc,
        "p",
        { class: "desk-muted" },
        t("features.activity.tables.theFirstOfLocksTheWaiting", {
          LOCKS_DRAWN,
          length: locks.length,
        }),
      ),
    );
  return box;
}
