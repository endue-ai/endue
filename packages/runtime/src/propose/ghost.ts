/**
 * A proposed profile as a ghost: each desktop it lays out drawn small in the shell's 1440x900 frame
 * with its windows as outlines, then the apps it turns on and off and the settings it changes.
 * Nothing here is live; the card shows it before the profile is kept.
 */

import { type ProposeWords, proposeWords } from "./copy";

/** One window a profile places, in the 1440x900 frame. */
export interface GhostWindow {
  id: string;
  app: string;
  /** The app's name. */
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ProfileModel {
  id: string;
  name: string;
  description?: string;
  /** The desktops it lays out, in order. */
  desktops: Array<{ desktop: number; windows: GhostWindow[] }>;
  /** Apps the switch turns on, and off. */
  on: Array<{ id: string; name: string }>;
  off: Array<{ id: string; name: string }>;
  /** How many installed apps stay as they are. */
  same: number;
  /** Settings whose value in force changes. */
  settings: Array<{ name: string; from: unknown; to: unknown }>;
}

export const FRAME = { width: 1440, height: 900 } as const;

type Make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) => HTMLElementTagNameMap[K];

const percent = (value: number, of: number) =>
  `${Math.round((Math.min(Math.max(value, 0), of) / of) * 1000) / 10}%`;

/** A setting's value as people read it: on and off, numbers and words as they are, the rest as JSON. */
function valueText(value: unknown, say: ProposeWords): string {
  if (value === true) return say("on");
  if (value === false) return say("off");
  if (value === undefined || value === null) return say("notSet");
  if (typeof value === "string" || typeof value === "number") return String(value);
  const json = JSON.stringify(value);
  return json.length > 40 ? `${json.slice(0, 39)}…` : json;
}

export function drawProfile(
  doc: Document,
  model: ProfileModel,
  say: ProposeWords = proposeWords(),
): HTMLElement {
  const make: Make = (tag, className, text) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const body = make("div", "ghost");
  if (model.description) body.append(make("p", "ghost-description", model.description));

  const desktops = make("div", "ghost-desktops");
  for (const { desktop, windows } of model.desktops) {
    const figure = make("figure", "ghost-desktop");
    figure.dataset.desktop = String(desktop);
    const names = windows.map((w) => w.title).join(", ");
    figure.setAttribute("aria-label", say("desktopHolds", { n: desktop, names }));
    const frame = make("div", "ghost-frame");
    for (const w of windows) {
      const el = make("div", "ghost-window", w.title);
      el.dataset.app = w.app;
      el.style.left = percent(w.x, FRAME.width);
      el.style.top = percent(w.y, FRAME.height);
      el.style.width = percent(w.w, FRAME.width);
      el.style.height = percent(w.h, FRAME.height);
      frame.append(el);
    }
    figure.append(frame, make("figcaption", "ghost-caption", say("desktop", { n: desktop })));
    desktops.append(figure);
  }
  if (model.desktops.length === 0) desktops.append(make("p", "ghost-empty", say("noWindows")));
  body.append(desktops);

  const apps = make("div", "ghost-apps");
  for (const [change, label, list] of [
    ["on", say("turnsOn"), model.on],
    ["off", say("turnsOff"), model.off],
  ] as const) {
    if (list.length === 0) continue;
    const group = make("div", "ghost-group");
    group.dataset.change = change;
    group.append(make("h3", "ghost-label", label));
    const items = make("ul", "ghost-chips");
    for (const app of list) {
      const li = make("li", "ghost-chip", app.name);
      li.title = app.id;
      items.append(li);
    }
    group.append(items);
    apps.append(group);
  }
  const stay = model.on.length + model.off.length ? "othersStay" : "appsStay";
  apps.append(make("p", "ghost-same", say(stay, { count: model.same })));
  body.append(apps);

  if (model.settings.length) {
    const table = make("table", "ghost-settings");
    const head = make("tr");
    for (const title of ["setting", "now", "then"] as const)
      head.append(make("th", "", say(title)));
    table.append(make("thead"), make("tbody"));
    table.tHead?.append(head);
    for (const { name, from, to } of model.settings) {
      const row = make("tr");
      row.append(
        make("td", "", name),
        make("td", "", valueText(from, say)),
        make("td", "", valueText(to, say)),
      );
      table.tBodies[0]?.append(row);
    }
    body.append(table);
  }
  return body;
}
