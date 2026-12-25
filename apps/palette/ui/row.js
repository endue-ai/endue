// One row of the palette: at its start what it is (the mark of the app it is or is of, an icon for
// what is no app's), then its name and where it is from, and at its end the keys that do it without
// the palette. And the foot under the list, which says what the keys do with the row that is lit.
import { appFace, appMark } from "@endue-ai/ui";
import { element } from "./dom.js";
import { keyHint } from "./keys.js";

/** @typedef {{ id: string, name?: string, icon?: string }} AppName */

/** What each app is called and its icon, by id: desk.apps.names's answer; anything else is none. */
export function appsOf(/** @type {any} */ said) {
  const listed = Array.isArray(said?.apps) ? said.apps : [];
  return new Map(
    listed
      .filter((/** @type {any} */ app) => typeof app?.id === "string")
      .map((/** @type {AppName} */ app) => [app.id, app]),
  );
}

/** What stands at the start of a row that is no app's. @type {Record<string, string>} */
const ICONS = {
  file: "file",
  application: "box",
  event: "calendar",
  message: "chat",
  task: "tasks",
  command: "terminal",
};

/** The app a command is of: its provider, else the one whose id its own begins with. */
function appOf(
  /** @type {Map<string, AppName>} */ apps,
  /** @type {string | undefined} */ provider,
  /** @type {string} */ command,
) {
  if (provider && apps.has(provider)) return apps.get(provider);
  return [...apps.values()].find(({ id }) => command.startsWith(`${id}.`));
}

/** The app a row is or is of, if it is one's. */
function appOfRow(/** @type {any} */ row, /** @type {Map<string, AppName>} */ apps) {
  if (row.type === "result") return appOf(apps, undefined, row.provider);
  const { hit, id, provider } = row.entry;
  if (hit) return hit.app ? (apps.get(hit.app) ?? { id: hit.app }) : undefined;
  return appOf(apps, provider, id);
}

function mark(/** @type {any} */ row, /** @type {Map<string, AppName>} */ apps) {
  const lead = element("span", { class: "desk-finder-mark", "aria-hidden": "true" });
  const app = appOfRow(row, apps);
  // The items of every connector come through the palette's own provider: what each is says more.
  if (app && app.id !== "desk.palette") lead.append(appMark(appFace(app), "sm"));
  else {
    const kind = row.type === "result" ? row.result.kind : (row.entry.hit?.kind ?? "command");
    lead.append(element("desk-icon", { name: ICONS[kind] ?? "note", size: "16" }));
  }
  return lead;
}

/**
 * One row as an option. A row of a question (`asked`) is one of its answers: it has no mark.
 * @param {any} row
 * @param {{ index: number, selected: boolean, asked: boolean, apps: Map<string, AppName> }} at
 */
export function drawRow(row, { index, selected, asked, apps }) {
  const item = element("li", {
    class: "desk-finder-row",
    id: `option-${index}`,
    role: "option",
    "aria-selected": String(selected),
  });
  const result = row.type === "result" ? row.result : null;
  const shown = result ?? row.entry;
  item.dataset.id = shown.id;
  if (result) {
    item.dataset.provider = row.provider;
    if (result.kind) item.dataset.kind = result.kind;
  }
  if (!asked) item.append(mark(row, apps));
  item.append(element("span", { class: "desk-finder-name" }, result ? result.title : shown.label));
  if (shown.detail) item.append(element("span", { class: "desk-finder-note" }, shown.detail));
  // A sequence shows chord by chord: ⌘K ⌘S.
  const keys = keyHint(row.entry?.keys ?? [], element);
  if (keys.length) {
    const side = element("span", { class: "desk-finder-keys" });
    side.append(...keys);
    item.append(side);
  }
  return item;
}

/** What the keys do with the row that is lit, as `[key, what it does]`: a provider's result only. */
export function drawActions(
  /** @type {HTMLElement} */ foot,
  /** @type {any} */ row,
  /** @type {string[]} */ keys,
) {
  const actions = row?.type === "result" ? row.result.actions : [];
  foot.hidden = actions.length === 0;
  foot.replaceChildren(
    ...actions.map((/** @type {{ title: string }} */ action, /** @type {number} */ i) => {
      const span = element("span", { class: "action" });
      if (keys[i]) span.append(element("kbd", { class: "desk-kbd" }, keys[i]), " ");
      span.append(action.title);
      return span;
    }),
  );
}
