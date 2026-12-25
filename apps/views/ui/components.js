// The components of an open view without a DOM: the layout tree as models, each bound component's
// query (its `$name` sources bound, its templates and an agenda's window filled from the clock), and
// the state it is in, from its answer, its sources' status and, unbound, what is installed. Pure.

import { bindQuery, instancesOf, reach } from "./resolve.js";
import { dayStart, fill, fillValue, rfc3339 } from "./template.js";

/**
 * @typedef {import("@endue-ai/bridge").ConnectorInfo} ConnectorInfo
 * @typedef {import("@endue-ai/bridge").ConnectorStatus} ConnectorStatus
 * @typedef {import("@endue-ai/bridge").DataReadPermission} DataReadPermission
 * @typedef {import("@endue-ai/bridge").Item} Item
 * @typedef {import("@endue-ai/bridge").ItemQuery} ItemQuery
 * @typedef {import("@endue-ai/bridge").ViewComponent} ViewComponent
 * @typedef {import("@endue-ai/bridge").ViewNode} ViewNode
 * @typedef {import("./resolve.js").Bound} Bound
 * @typedef {import("./template.js").Env} Env
 * @typedef {"loading" | "ready" | "empty" | "stale" | "error" | "denied" | "unbound" | "placeholder"} ComponentState
 * @typedef {{ kind: "component", path: string, type: string, title: string, state: ComponentState,
 *   message: string, reason?: string, say?: { id: string, params?: Record<string, string | number> }, items: Item[], more: boolean, node: ViewComponent, kinds?: string[], label?: string,
 *   instance?: Bound, scope?: DataReadPermission, connectable?: boolean, supplied?: string }} ComponentModel
 * `connectable` is false on an unbound component no installed connector can serve: no Connect.
 * `supplied` names the app whose view was refused (ADR 0948): no Ask for access, which asks for this app.
 * @typedef {{ kind: "container", path: string, type: string, title: string, columns?: number,
 *   direction?: string, children: NodeModel[] }} ContainerModel
 * @typedef {ComponentModel | ContainerModel} NodeModel
 * @typedef {{ model: ComponentModel, binding?: ItemQuery, answered: boolean, failed?: string,
 *   refused?: DataReadPermission, supplied?: string, asked: number, unsubscribe?: () => void }} Live
 */

/** Components the engine does not draw yet; each says so instead of drawing nothing. */
export const LATER = new Set(["calendar", "kanban", "detail"]);
const CONTAINERS = new Set(["grid", "split", "tabs", "stack"]);
const named = (/** @type {string} */ type) => type.charAt(0).toUpperCase() + type.slice(1);

/**
 * A component's state line: the English text for agents and tests, and the id and values the page
 * words in the person's language. A text the view or a source wrote has no id.
 * @param {ComponentModel} model
 * @param {string} message
 * @param {string} [id]
 * @param {Record<string, string | number>} [params]
 */
function say(model, message, id, params) {
  model.message = message;
  if (id) model.say = { id, ...(params ? { params } : {}) };
  else delete model.say;
}

/**
 * The layout tree as models, and the live components by path ("0", "0.1", ...).
 * @param {ViewNode} node
 * @param {Record<string, Bound>} bound
 * @param {Env} env
 * @param {string} [path]
 * @param {Map<string, Live>} [live]
 * @returns {{ root: NodeModel, live: Map<string, Live> }}
 */
export function build(node, bound, env, path = "0", live = new Map()) {
  const title = node.title === undefined ? "" : fill(node.title, {}, env);
  if (CONTAINERS.has(node.type)) {
    const container = /** @type {import("@endue-ai/bridge").ViewContainer} */ (node);
    const children = container.children.map(
      (child, i) => build(child, bound, env, `${path}.${i}`, live).root,
    );
    /** @type {ContainerModel} */
    const root = {
      kind: "container",
      path,
      type: node.type,
      title,
      children,
      ...(container.columns ? { columns: container.columns } : {}),
      ...(container.direction ? { direction: container.direction } : {}),
    };
    return { root, live };
  }
  const component = /** @type {ViewComponent} */ (node);
  /** @type {ComponentModel} */
  const model = {
    kind: "component",
    path,
    type: node.type,
    title,
    state: "loading",
    message: "",
    items: [],
    more: false,
    node: structuredClone(component),
  };
  /** @type {Live} */
  const entry = { model, answered: false, asked: 0 };
  if (LATER.has(node.type)) {
    model.state = "placeholder";
    say(model, `${named(node.type)} comes later`, `later.${node.type}`);
  } else if (component.binding) {
    const binding = bindQuery(component.binding, bound);
    if (binding) entry.binding = binding;
    else {
      model.state = "unbound";
      say(model, "No source is connected for this yet.", "state.unbound");
      model.kinds = [...(component.binding.kinds ?? [])];
    }
  } else {
    entry.answered = true;
  }
  live.set(path, entry);
  return { root: model, live };
}

/**
 * The query a live component asks now: its binding with every template filled from the clock, and an
 * agenda narrowed to its range (a day unless it says a week or a month).
 * @param {Live} entry
 * @param {Env} env
 * @returns {ItemQuery}
 */
export function queryOf(entry, env) {
  const query = fillValue(/** @type {ItemQuery} */ (entry.binding), {}, env);
  if (entry.model.type !== "agenda") return query;
  const range = entry.model.node.range ?? "day";
  const shift = range === "week" ? { days: 7 } : range === "month" ? { months: 1 } : { days: 1 };
  const from = rfc3339(dayStart(env.now, env.zone), env.zone);
  const to = rfc3339(dayStart(env.now, env.zone, shift), env.zone);
  /** @type {import("@endue-ai/bridge").ItemCondition[]} */
  const window = [
    { field: "start", op: "lt", value: to },
    { field: "end", op: "gt", value: from },
  ];
  return { ...query, where: [...(query.where ?? []), ...window] };
}

/** How bad a status is, for a component reading several instances. */
const WORST = ["connected", "syncing", "paused", "stale", "error"];

/**
 * The status of the instances a component reads: the worst, with its instance.
 * @param {Live} entry
 * @param {ConnectorInfo[]} connectors
 * @returns {{ status?: ConnectorStatus, instance?: Bound }}
 */
function statusOf(entry, connectors) {
  /** @type {{ status?: ConnectorStatus, instance?: Bound }} */
  let worst = {};
  for (const key of instancesOf(entry.binding ?? {})) {
    const [connector = "", instance = ""] = key.split("/");
    const found = connectors
      .find((c) => c.id === connector)
      ?.instances.find((i) => i.instance === instance);
    const rank = WORST.indexOf(found?.status.state ?? "connected");
    if (!worst.status || rank > WORST.indexOf(worst.status.state))
      worst = {
        status: found?.status ?? { state: "connected" },
        instance: { connector, instance },
      };
  }
  return worst;
}

/**
 * Set a live component's state and message from what it knows: never blank.
 * @param {Live} entry
 * @param {ConnectorInfo[]} connectors
 * @param {Env} env
 * @param {(ms: number) => string} ago  a relative time ("1 hour ago")
 */
export function settle(entry, connectors, env, ago) {
  const { model } = entry;
  if (model.state === "placeholder" || model.state === "unbound") return;
  const { status, instance } = statusOf(entry, connectors);
  if (instance) model.instance = instance;
  else delete model.instance;
  delete model.scope;
  delete model.reason;
  delete model.supplied;
  if (entry.refused && entry.supplied) {
    model.state = "denied";
    model.supplied = entry.supplied;
    const app = entry.supplied;
    say(model, `${app}, which this view comes from, may not read these items.`, "state.supplied", {
      app,
    });
  } else if (entry.refused) {
    model.state = "denied";
    model.scope = entry.refused;
    say(model, "endue may not read these items yet.", "state.denied");
  } else if (entry.failed) {
    model.state = "error";
    model.reason = entry.failed;
    say(model, `The items could not be read: ${entry.failed}`, "state.itemsFailed", {
      reason: entry.failed,
    });
  } else if (!entry.answered) {
    model.state = "loading";
    say(model, "Loading…", "state.loading");
  } else if (status?.state === "error") {
    model.state = "error";
    if (status.error?.message) say(model, status.error.message);
    else say(model, "The source stopped answering.", "state.stopped");
  } else if (status?.state === "stale" || status?.state === "paused") {
    model.state = "stale";
    const last = status.lastSyncAt ? Date.parse(status.lastSyncAt) : Number.NaN;
    if (Number.isNaN(last)) say(model, "Not synced yet", "state.notSynced");
    else {
      const when = ago(last - env.now);
      say(model, `Last synced ${when}`, "state.synced", { ago: when });
    }
  } else if (model.items.length === 0 && !shows(model)) {
    model.state = "empty";
    if (model.node.empty !== undefined) say(model, model.node.empty);
    else say(model, "Nothing here", "state.nothing");
  } else {
    model.state = "ready";
    say(model, "");
  }
}

/** The plural a sentence names a kind by: tasks, people. */
const plural = (/** @type {string} */ kind) =>
  kind === "person" ? "people" : kind === "entry" ? "entries" : `${kind}s`;
/** "en" lists "A, B or C" the way these sentences always did. */
const LISTS = /** @type {Record<string, string>} */ ({ en: "en-GB" });
/**
 * Words as a sentence lists them: "A", "A or B", "A, B or C" (and in the person's language).
 * @param {string[]} words
 * @param {"conjunction" | "disjunction"} type
 * @param {string} locale
 */
const listed = (words, type, locale) =>
  new Intl.ListFormat(LISTS[locale] ?? locale, { style: "long", type }).format(words);

/**
 * Settle every component of a view just built. With the view and its bindings (once connector.list
 * answered), an unbound one says what connecting would take: the installed connectors to connect,
 * with Connect a source, or plainly that none brings it, and then it offers no Connect.
 * @param {Map<string, Live>} live
 * @param {ConnectorInfo[]} connectors
 * @param {Env} env
 * @param {(ms: number) => string} ago
 * @param {{ view: import("@endue-ai/bridge").View, bound: Record<string, Bound> }} [opened]
 * @param {import("./words.js").Say} [t] the person's language, for the sentence's values
 */
export function settleAll(live, connectors, env, ago, opened, t = (id) => id) {
  /** A kind in the person's language, plural; an unknown kind keeps its English plural. */
  const kindName = (/** @type {string} */ kind) => {
    const words = t(`kinds.${kind}`);
    return words === `kinds.${kind}` ? plural(kind) : words;
  };
  for (const entry of live.values()) {
    const { model } = entry;
    if (opened && model.state === "unbound" && model.node.binding) {
      const need = reach(opened.view, model.node.binding, opened.bound, connectors);
      const kinds = listed(need.kinds.map(plural), "conjunction", "en");
      const mine = listed(need.kinds.map(kindName), "conjunction", env.locale);
      const names = [...new Set(need.connectors.map((c) => c.title ?? c.id))];
      if (need.missing?.connector)
        say(model, `${need.missing.connector} is not installed.`, "state.notInstalled", {
          name: need.missing.connector,
        });
      else if (need.missing)
        say(model, `No installed connector brings ${kinds} yet.`, "state.noConnector", {
          kinds: mine,
        });
      else if (names.length)
        say(
          model,
          `Connect ${listed(names, "disjunction", "en")} to show ${kinds} here.`,
          "state.connectTo",
          { names: listed(names, "disjunction", env.locale), kinds: mine },
        );
      if (need.missing) model.connectable = false;
    }
    settle(entry, connectors, env, ago);
  }
}

/** Whether a component has something to show without items: a count, or its own text. */
const shows = (/** @type {ComponentModel} */ model) =>
  (model.type === "stat" && model.node.empty === undefined) ||
  (model.type === "markdown" && model.node.text !== undefined) ||
  !model.node.binding;

/**
 * The narrowest data:read scope a bound query reads under (as ctx.data.query asks), for a refusal
 * that does not name one.
 * @param {ItemQuery} query
 * @returns {DataReadPermission}
 */
export function scopeOf(query) {
  const connectors = query.sources?.map((source) => source.split("/")[0] ?? source);
  return {
    permission: "data:read",
    ...(query.kinds ? { kinds: [...query.kinds] } : {}),
    ...(connectors ? { sources: [...new Set(connectors)] } : {}),
  };
}
