// The rows of the containers and their Compose projects, with live resource use. In the
// Containers list a project of two or more containers is a heading that folds and says in words
// how many of them run; a project of one is that container's row, named by its project; the
// containers no project started come last, under "Other containers". The metric cells are patched
// in place as stats come; until then, and in any cell with nothing to say, a dash shows. Cells say
// their values in words (cell-words.js).

import { composeWords, filesWords, NONE, statusWords } from "./cell-words.js";
import { caret, el, empty, heading, row, span, stateDot } from "./dom.js";
import { portText } from "./parse-list.js";
import { portUrl } from "./ports.js";
import { viewContainers } from "./query.js";
import { drawn, noMatch } from "./view-list-head.js";

/**
 * @typedef {import("./view-list-head.js").Spec} Spec
 * @typedef {import("./view-list-head.js").Drawn} Drawn
 * @typedef {import("./parse-list.js").Container} Container
 * @typedef {import("./query.js").Prefs} Prefs
 */

/** How many of a group's containers run: "2 of 3 running", "none of 2", "all 3", one "running". */
export function groupWords(/** @type {number} */ running, /** @type {number} */ total) {
  if (total === 1) return running === 1 ? "running" : "not running";
  if (running === 0) return `none of ${total} running`;
  if (running === total) return `all ${total} running`;
  return `${running} of ${total} running`;
}

/** The ports a container publishes, each a link when it opens in the browser. */
function ports(/** @type {Document} */ doc, /** @type {Container} */ c) {
  const shown = c.ports.filter((p) => p.host !== "");
  if (shown.length === 0) return span(doc, "ports muted", NONE);
  return el(
    doc,
    "span",
    { class: "ports" },
    ...shown.map((p) => {
      const url = portUrl(p);
      return url
        ? el(
            doc,
            "a",
            {
              class: "port",
              href: url,
              "data-container": c.id,
              "data-port": p.host,
              title: `Open ${url}`,
              tabindex: "-1",
            },
            portText(p),
          )
        : span(doc, "port muted", portText(p));
    }),
  );
}

/** A metric cell: a sparkline and its value, filled by the stats stream; a dash until then. */
const metric = (/** @type {Document} */ doc, /** @type {string} */ kind) =>
  el(doc, "span", { class: `metric ${kind}` }, span(doc, "value", NONE));

/**
 * The name cell: under a project's heading the service; a project's only container its project,
 * then its own name muted; any other the container's name.
 */
function nameCell(
  /** @type {Document} */ doc,
  /** @type {Container} */ c,
  /** @type {number} */ level,
) {
  const attrs = { class: "name", title: c.name };
  if (level > 1 && c.service) return el(doc, "span", attrs, c.service);
  if (level === 1 && c.project)
    return el(doc, "span", attrs, span(doc, "project", c.project), " ", span(doc, "muted", c.name));
  return el(doc, "span", attrs, c.name);
}

/**
 * One container row with its metric cells. Under a Compose project (`inProject`) the row keeps the
 * project's columns: the dot, the service and its status under theirs, then the image, ports and
 * resource use together in the last column.
 */
export function containerRow(
  /** @type {Document} */ doc,
  /** @type {Container} */ c,
  /** @type {number} */ level,
  inProject = false,
) {
  const cells = {
    id: c.id,
    cpu: metric(doc, "cpu"),
    mem: metric(doc, "mem"),
    net: metric(doc, "net"),
  };
  const running = c.state === "running";
  const dot = stateDot(doc, c.state, c.health);
  const name = nameCell(doc, c, level);
  const status = el(doc, "span", { class: "status", title: c.status }, statusWords(c.status));
  const use = [
    el(doc, "span", { class: "image muted", title: c.image }, c.image),
    ports(doc, c),
    running ? cells.cpu : metric(doc, "cpu none"),
    running ? cells.mem : metric(doc, "mem none"),
    running ? cells.net : metric(doc, "net none"),
  ];
  const spec = row(
    doc,
    `container state-${c.state}`,
    { kind: "container", id: c.id, name: c.name, state: c.state, project: c.project },
    level,
    inProject
      ? [
          el(doc, "span", { "aria-hidden": "true" }),
          dot,
          name,
          status,
          el(doc, "span", { class: "use" }, ...use),
        ]
      : [dot, name, ...use, status],
    undefined,
    { key: `container:${c.id}`, markable: true },
  );
  return /** @type {Spec} */ ({ ...spec, ...(running ? { metrics: cells } : {}) });
}

/**
 * Containers: a project of one as its row, a larger one under its heading, then the ones Compose
 * did not start.
 * @param {Document} doc
 * @param {import("./lists.js").ContainersModel} model
 * @param {Prefs} prefs
 * @param {Set<string>} folded
 * @param {Map<string, import("./parse-engine.js").Stats>} [stats]
 * @returns {Drawn}
 */
export function renderContainers(doc, model, prefs, folded, stats) {
  if (model.containers.length === 0)
    return drawn(doc, "containers", prefs, [
      empty(
        doc,
        model.all
          ? "No containers yet. Run one from an image: 4, then R."
          : "No running containers. a shows the stopped ones too.",
      ),
    ]);
  const shown = viewContainers(model.containers, prefs.query, prefs.sort, stats);
  if (shown.length === 0) return drawn(doc, "containers", prefs, [noMatch(doc, prefs)]);
  /** @type {Map<string, Container[]>} */
  const groups = new Map();
  for (const c of shown) groups.set(c.project, [...(groups.get(c.project) ?? []), c]);
  const keys = [...groups.keys()].sort((a, b) =>
    a === "" ? 1 : b === "" ? -1 : a.localeCompare(b),
  );
  /** @type {Spec[]} */
  const rows = [];
  for (const key of keys) {
    const list = groups.get(key) ?? [];
    const [only] = list;
    if (key && list.length === 1 && only) {
      rows.push(containerRow(doc, only, 1));
      continue;
    }
    const fold = key ? `project:${key}` : "standalone";
    const running = list.filter((c) => c.state === "running").length;
    rows.push(
      heading(
        doc,
        fold,
        key || "Other containers",
        folded,
        groupWords(running, list.length),
        list.map((c) => `container:${c.id}`),
        "tally",
      ),
    );
    if (folded.has(fold)) continue;
    for (const c of list) rows.push(containerRow(doc, c, 2));
  }
  return drawn(doc, "containers", prefs, rows);
}

/**
 * Compose projects in three columns (Name, Status, Files), each with its services' containers
 * under it.
 * @param {Document} doc
 * @param {import("./lists.js").ComposeModel} model
 * @param {Prefs} prefs
 * @param {Set<string>} folded
 * @returns {Drawn}
 */
export function renderCompose(doc, model, prefs, folded) {
  if (model.projects.length === 0)
    return drawn(doc, "compose", prefs, [
      empty(doc, "No Compose projects. Docker: Compose up with a compose file starts one."),
    ]);
  const words = prefs.query.trim().toLowerCase();
  const projects = [...model.projects]
    .filter((p) => words === "" || `${p.name} ${p.files.join(" ")}`.toLowerCase().includes(words))
    .sort((a, b) => (prefs.sort.desc ? -1 : 1) * a.name.localeCompare(b.name));
  if (projects.length === 0) return drawn(doc, "compose", prefs, [noMatch(doc, prefs)]);
  /** @type {Spec[]} */
  const rows = [];
  for (const p of projects) {
    const fold = `compose:${p.name}`;
    const state = p.running === 0 ? "exited" : p.running < p.total ? "partial" : "running";
    const services = model.containers.filter((c) => c.project === p.name);
    const status = composeWords(p.status);
    const files = filesWords(p.files);
    rows.push(
      row(
        doc,
        `project state-${state}`,
        { kind: "project", name: p.name, files: p.files },
        1,
        [
          caret(doc, !folded.has(fold)),
          stateDot(doc, state, null, status),
          span(doc, "name", p.name),
          span(doc, "status", status),
          el(doc, "span", { class: "files muted", title: files.title || undefined }, files.text),
        ],
        fold,
        { key: fold, group: services.map((c) => `container:${c.id}`), state },
      ),
    );
    if (folded.has(fold)) continue;
    for (const c of services.sort((a, b) => a.service.localeCompare(b.service)))
      rows.push(containerRow(doc, c, 2, true));
  }
  return drawn(doc, "compose", prefs, rows);
}
