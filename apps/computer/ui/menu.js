// An app's menus by the words on them (ADR 0900): any app that has a menu bar can be told what it
// has no verb for. Without a path the menu bar's names; with one, each item down to the last, which
// is pressed as itself, so nothing has to be opened on the screen. A name that is not there answers
// what is.
import { done } from "./done.js";
import { nameOf } from "./outline.js";

/** @typedef {import("./acting.js").Act} Act */
/** @typedef {import("./where.js").See} See */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */

/** The most items of one menu told. */
const TOLD = 80;

const is = (/** @type {any} */ element, /** @type {string} */ role) =>
  element.role.replace(/^AX/, "").toLowerCase() === role;

/** A menu's name as a person says it: without the dots that say a dialog follows. */
const said = (/** @type {unknown} */ name) =>
  String(name ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s*(…|\.{3})$/, "")
    .toLowerCase();

/**
 * @param {Act} act
 * @param {See} see
 * @param {{ running(): Promise<any[]>, named(wanted: unknown): Promise<any> }} apps
 */
export function menuTools(act, see, { running, named }) {
  /** What is right below an element, a menu between them left out. */
  const below = async (/** @type {number} */ pid, /** @type {any} */ element) => {
    const root = { pid, path: element.path };
    const { nodes } = await see("computer.ax.tree", { root, depth: 2, nodes: 1000 });
    const depth = element.path.length;
    const menu = nodes.find((/** @type {any} */ e) => e.path.length === depth + 1 && is(e, "menu"));
    const above = menu ? menu.path : element.path;
    return nodes.filter(
      (/** @type {any} */ e) =>
        e.path.length === above.length + 1 &&
        above.every((/** @type {number} */ i, /** @type {number} */ at) => e.path[at] === i) &&
        nameOf(e),
    );
  };

  const told = (/** @type {any[]} */ items) =>
    items.slice(0, TOLD).map((e) => (e.enabled ? nameOf(e) : `${nameOf(e)} (greyed out)`));

  /** The one of `items` called `name`: by its whole name, else the only one that holds the words. */
  const pick = (/** @type {any[]} */ items, /** @type {string} */ name) => {
    const whole = items.find((e) => said(nameOf(e)) === said(name));
    if (whole) return whole;
    const parts = said(name) ? items.filter((e) => said(nameOf(e)).includes(said(name))) : [];
    return parts.length === 1 ? parts[0] : undefined;
  };

  return {
    async menu(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const app =
        args.app === undefined ? (await running()).find((a) => a.active) : await named(args.app);
      if (!app) throw new Error("No app is in front. Say which app.");
      const root = { pid: app.pid, path: [] };
      const { nodes } = await see("computer.ax.tree", { root, depth: 1, nodes: 200 });
      const bar = nodes.find((/** @type {any} */ e) => is(e, "menubar"));
      if (!bar) throw new Error(`${app.name} has no menu bar the desk can read.`);
      const path = (Array.isArray(args.path) ? args.path : []).map(String);
      let items = await below(app.pid, bar);
      let item;
      for (const [at, name] of path.entries()) {
        item = pick(items, name);
        if (!item) {
          const under = path.slice(0, at).join(" > ") || "the menu bar";
          return { done: false, missing: name, under, items: told(items) };
        }
        if (at < path.length - 1) items = await below(app.pid, item);
      }
      if (!item) return { app: app.name, items: told(items) };
      if (!item.enabled)
        return { done: false, missing: nameOf(item), why: "It is greyed out now." };
      // A menu, not an item: what it holds is the answer.
      const inside = await below(app.pid, item);
      if (inside.length) return { done: false, under: path.join(" > "), items: told(inside) };
      const element = { pid: app.pid, path: item.path, role: item.role, title: nameOf(item) };
      const result = await act("computer.ax.perform", { element, action: "press" }, invocation);
      return { done: true, ...done(result) };
    },
  };
}
