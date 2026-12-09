// What the view shows of each section: tables of text, one or more groups, with a summary. Plain
// data in, plain data out. The filter keeps the rows with a cell (or a group title) that contains
// the query, ignoring case; the export never sees it.

/**
 * @typedef {import("./sections.js").Section} Section
 * @typedef {import("./words.js").Say} Say
 * @typedef {{ title: string, columns: string[], rows: string[][] }} Group
 * @typedef {{ summary: string, groups: Group[], total: number, match: string }} Table
 * @typedef {{ tag: string, id?: string, class?: string, role?: string, box?: number[],
 *   text?: string, children?: TreeNode[], [field: string]: unknown }} TreeNode
 */

/** Rows past this many are left out of the page (the export keeps them all). */
export const LIMIT = 2000;

/** The ids of the words of each settings layer; init.yaml is a file name. */
const LAYERS = /** @type {Record<string, string>} */ ({
  default: "layer.default",
  profile: "layer.profile",
  session: "layer.session",
});
const json = (/** @type {unknown} */ value) => {
  const text = JSON.stringify(value) ?? "";
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
};

/**
 * @param {Section} section
 * @param {any} data
 * @param {Say} t
 * @returns {Table}
 */
export function tableOf(section, data, t) {
  switch (section) {
    case "tree":
      return tree(data, t);
    case "surfaces":
      return surfaces(data, t);
    case "commands":
      return commands(data, t);
    case "grants":
      return grants(data, t);
    case "settings":
      return settings(data, t);
    case "apps":
      return apps(data, t);
    case "calls":
      return calls(data, t);
  }
}

/**
 * @param {TreeNode} root
 * @param {Say} t
 */
function tree(root, t) {
  /** @type {string[][]} */
  const rows = [];
  const walk = (/** @type {TreeNode} */ node, /** @type {number} */ depth) => {
    const classes = node.class ? `.${node.class.trim().split(/\s+/).join(".")}` : "";
    const marks = ["data-surface", "role"]
      .filter((name) => typeof node[name] === "string")
      .map((name) => ` [${name}="${node[name]}"]`)
      .join("");
    const label = `${"  ".repeat(depth)}${node.tag}${node.id ? `#${node.id}` : ""}${classes}${marks}`;
    const [x, y, w, h] = node.box ?? [];
    rows.push([label, `${x} ${y} ${w}×${h}`, node.text ?? ""]);
    for (const child of node.children ?? []) walk(child, depth + 1);
  };
  if (root) walk(root, 0);
  const columns = [t("col.element"), t("col.box"), t("col.text")];
  const summary = t("summary.elements", { count: rows.length });
  return {
    summary,
    groups: [{ title: "#desk", columns, rows }],
    total: rows.length,
    match: "match.elements",
  };
}

/**
 * The live frames (ADR 0134): loaded ones, and of the windows those out of sight against the budget
 * and those asleep.
 * @typedef {{ live: number, hidden: number, asleep: number, budget: number }} Frames
 */

/**
 * @param {{ surfaces: any[], views: any[], buffers: any[], frames?: Frames }} data
 * @param {Say} t
 */
function surfaces({ surfaces = [], views = [], buffers = [], frames }, t) {
  const state = (/** @type {any} */ s) =>
    [
      s.visible ? t("state.visible") : t("state.hidden"),
      s.focused ? t("state.focused") : "",
      s.asleep ? t("state.asleep") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const groups = [
    {
      title: t("group.surfaces"),
      columns: [t("col.surface"), t("col.app"), t("col.placement"), t("col.state")],
      rows: surfaces.map((s) => [s.id, s.app ?? "", s.placement, state(s)]),
    },
    {
      title: t("group.views"),
      columns: [t("col.view"), t("col.title"), t("col.state")],
      rows: views.map((v) => [v.id, v.title, v.focused ? t("state.focused") : ""]),
    },
    {
      title: t("group.buffers"),
      columns: [t("col.buffer"), t("col.app"), t("col.file"), t("col.state")],
      rows: buffers.map((b) => [
        b.name,
        b.app,
        b.path ?? "",
        b.modified ? t("state.modified") : "",
      ]),
    },
  ];
  const parts = [
    t("summary.surfaces", { count: surfaces.length }),
    ...(frames ? [t("summary.frames", { count: frames.live, ...frames })] : []),
    t("summary.views", { count: views.length }),
    t("summary.buffers", { count: buffers.length }),
  ];
  const total = surfaces.length + views.length + buffers.length;
  return { summary: parts.join(t("sep")), groups, total, match: "match.entries" };
}

/**
 * @param {import("@endue-ai/bridge").CommandInvocation[]} invocations
 * @param {Say} t
 */
function commands(invocations = [], t) {
  const rows = [...invocations]
    .reverse()
    .map((i) => [
      new Date(i.at).toISOString().slice(11, 23),
      i.id,
      i.caller,
      i.provider,
      i.durationMs === undefined ? "" : `${i.durationMs} ms`,
      i.ok === undefined
        ? t("state.waiting")
        : i.ok
          ? t("state.ok")
          : (i.error ?? t("state.failed")),
    ]);
  const columns = [
    t("col.time"),
    t("col.command"),
    t("col.caller"),
    t("col.provider"),
    t("col.duration"),
    t("col.outcome"),
  ];
  return {
    summary: t("summary.invocations", { count: rows.length }),
    groups: [{ title: t("group.invocations"), columns, rows }],
    total: rows.length,
    match: "match.invocations",
  };
}

/**
 * @param {import("@endue-ai/bridge").CallerGrant[]} held
 * @param {Say} t
 */
function grants(held = [], t) {
  /** @type {Map<string, string[][]>} */
  const byCaller = new Map();
  for (const { caller, grant } of held) {
    const { permission, ...scope } = grant.permission;
    const words = Object.entries(scope)
      .map(([field, v]) => `${field}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
      .join("; ");
    const rows = byCaller.get(caller) ?? [];
    rows.push([grant.grantId, permission, words, grant.duration]);
    byCaller.set(caller, rows);
  }
  const columns = [t("col.grant"), t("col.permission"), t("col.scope"), t("col.duration")];
  const groups = [...byCaller.keys()]
    .sort()
    .map((caller) => ({ title: caller, columns, rows: byCaller.get(caller) ?? [] }));
  const summary =
    groups.length === 1
      ? t("summary.grantsOne", { count: held.length })
      : t("summary.grants", { count: held.length, callers: groups.length });
  return { summary, groups, total: held.length, match: "match.grants" };
}

/**
 * @param {Array<{ key: string, value: unknown, layer: string, owner?: string,
 *   skipped?: Array<{ layer: string, value: unknown }> }>} all
 * @param {Say} t
 */
function settings(all = [], t) {
  const layerOf = (/** @type {string} */ layer) =>
    LAYERS[layer] ? t(LAYERS[layer]) : layer === "init" ? "init.yaml" : layer;
  const rows = all.map((s) => {
    const skipped = (s.skipped ?? []).map((k) => `${layerOf(k.layer)} ${json(k.value)}`);
    const layer = layerOf(s.layer);
    return [
      s.key,
      json(s.value),
      skipped.length > 0 ? t("layer.skipped", { layer, skipped: skipped.join(", ") }) : layer,
      s.owner ?? "",
    ];
  });
  const columns = [t("col.setting"), t("col.value"), t("col.layer"), t("col.app")];
  const groups = [{ title: t("group.settings"), columns, rows }];
  return {
    summary: t("summary.settings", { count: rows.length }),
    groups,
    total: rows.length,
    match: "match.settings",
  };
}

/**
 * @param {Array<ReturnType<typeof import("./sections.js").appState>>} all
 * @param {Say} t
 */
function apps(all = [], t) {
  const rows = all.map((p) => {
    const state = [
      p.state === "on" ? t("state.on") : t("state.off"),
      p.autoload ? t("state.autoload") : "",
      p.quarantined === true ? t("state.quarantined") : "",
      p.notResponding === true ? t("state.notResponding") : "",
    ];
    const status =
      p.status === "failed" && p.error ? t("apps.failed", { error: p.error }) : p.status;
    return [p.id, p.name ?? "", p.kind ?? "", state.filter(Boolean).join(" · "), status];
  });
  const on = all.filter((p) => p.state === "on").length;
  const columns = [t("col.app"), t("col.name"), t("col.kind"), t("col.state"), t("col.status")];
  return {
    summary: t("summary.apps", { count: all.length, on }),
    groups: [{ title: t("group.apps"), columns, rows }],
    total: all.length,
    match: "match.apps",
  };
}

/**
 * @param {import("@endue-ai/bridge").AppStatsResult} stats
 * @param {Say} t
 */
function calls(stats, t) {
  const callers = stats?.callers ?? [];
  const rows = callers.map((c) => [c.caller, String(c.calls), String(c.failed)]);
  return {
    summary: t("summary.calls", { seconds: stats?.windowSeconds ?? 60 }),
    groups: [
      {
        title: t("group.callers"),
        columns: [t("col.caller"), t("col.calls"), t("col.failed")],
        rows,
      },
    ],
    total: rows.length,
    match: "match.callers",
  };
}

/**
 * The rows that match `query` (a group whose title matches keeps every row), at most LIMIT.
 * @param {Table} table
 * @param {string} query
 * @param {Say} t
 * @returns {Table}
 */
export function filtered(table, query, t) {
  const q = query.trim().toLowerCase();
  const matches = (/** @type {string} */ cell) => cell.toLowerCase().includes(q);
  let left = LIMIT;
  const groups = table.groups
    .map((group) => {
      const rows =
        !q || matches(group.title) ? group.rows : group.rows.filter((r) => r.some(matches));
      const kept = rows.slice(0, Math.max(0, left));
      left -= kept.length;
      return { ...group, rows: kept, matched: rows.length };
    })
    .filter((group) => !q || group.matched > 0);
  const shown = groups.reduce((n, g) => n + g.matched, 0);
  let summary = q
    ? t(table.match, { shown, total: table.total, query: query.trim() })
    : table.summary;
  if (left < 0 || shown > LIMIT) summary = t("summary.limited", { summary, limit: LIMIT });
  return {
    ...table,
    summary,
    groups: groups.map(({ matched: _matched, ...group }) => group),
  };
}
