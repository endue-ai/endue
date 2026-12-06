// The DOM of the Local agents surface: the tab row (tabs for the five views, then one sentence:
// how many agents were found, read-only or not, how many runs are going), each view's own
// renderer, the keys, the key line (the keys that act on the selected row, as buttons), the card
// with every key `?` or All keys opens and a status live region. Chords with Mod are never
// prevented, so the desk's keymap gets them.

import { el } from "./dom.js";
import { keyGroups, lineOf } from "./key-help.js";
import { createKeyLine } from "./key-line.js";
import { actionFor, VIEW_KEYS } from "./keys.js";
import { createActivityView } from "./view-activity.js";
import { createAgentsView } from "./view-agents.js";
import { createBoardView } from "./view-board.js";
import { createChatView, createCompareView } from "./view-chat.js";

/**
 * @typedef {import("./agents.js").View} View
 * @typedef {import("./agents.js").ViewName} ViewName
 * @typedef {import("./model.js").ViewModel} ViewModel
 * @typedef {import("./dom.js").Act} Act
 * @typedef {{ render(model: ViewModel): void, key?(action: string, args: unknown[]): boolean,
 *   focus(): void, selected?(): unknown }} Section
 * @typedef {{ key: string, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean }} Key
 */

const TITLES = {
  agents: "Agents",
  chat: "Chat",
  compare: "Compare",
  board: "Board",
  activity: "Activity",
};

/**
 * @param {Document} doc
 * @param {Act} act Runs one of the controller's actions by name.
 * @returns {View & { current(): ViewName }}
 */
export function createView(doc, act) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const tabs = byId("tabs");
  const foundEl = byId("found");
  const accessEl = byId("access");
  const busyEl = byId("busy");
  const keysEl = byId("keys");
  const keysBtn = byId("keys-btn");
  const statusEl = byId("status");
  const lockedEl = byId("locked");
  /** The views that cannot open now: their tabs and keys do nothing. @type {ViewName[]} */
  let locked = [];
  const say = (/** @type {string} */ text) => {
    statusEl.textContent = text;
  };

  /** @type {Record<ViewName, Section>} */
  const sections = {
    agents: createAgentsView(doc, act, say),
    chat: createChatView(doc, act),
    compare: createCompareView(doc, act),
    board: createBoardView(doc, act),
    activity: createActivityView(doc, act),
  };
  /** @type {ViewName} */
  let current = "agents";
  let first = true;
  /** The model drawn last, which the key line reads between renders. @type {ViewModel | undefined} */
  let drawn;
  const keyLine = createKeyLine(doc, byId("hints"), (key) => press({ key }));
  /** Draw the key line for the row selected now. */
  const redraw = () => {
    if (drawn) keyLine.draw(lineOf(current, drawn, sections[current].selected?.()));
  };
  // A row picked with the pointer changes what the line acts on.
  doc.querySelector("main")?.addEventListener("click", redraw);
  keysBtn.addEventListener("click", () => showKeys(keysEl.hidden));

  /** A tab's hover title: its name, then the key that opens it. @type {Record<string, string>} */
  const named = {};
  // A tab reads as its name; the digit that opens it is its shortcut, in its title too.
  for (const [key, name] of Object.entries(VIEW_KEYS)) {
    const tab = doc.createElement("button");
    tab.type = "button";
    tab.className = "desk-tab";
    tab.id = `tab-${name}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `view-${name}`);
    tab.setAttribute("aria-keyshortcuts", key);
    named[name] = `${TITLES[name]} (${key})`;
    tab.title = named[name];
    tab.textContent = TITLES[name];
    tab.addEventListener("click", () => {
      if (!locked.includes(name)) void act("show", name);
    });
    tabs.append(tab);
  }

  /** Show every key of the view in words, under headings, or hide the card. */
  function showKeys(/** @type {boolean} */ on) {
    keysEl.hidden = !on;
    keysBtn.setAttribute("aria-expanded", String(on));
    if (!on) return keysEl.replaceChildren();
    keysEl.replaceChildren(
      el(doc, "h2", {}, `Keys in ${TITLES[current]}`),
      ...keyGroups(current).flatMap(([title, keys]) => [
        el(doc, "h3", {}, title),
        el(
          doc,
          "dl",
          {},
          ...keys.flatMap(([cap, word]) => [
            el(doc, "dt", {}, el(doc, "kbd", { class: "desk-kbd" }, cap)),
            el(doc, "dd", {}, word),
          ]),
        ),
      ]),
    );
  }

  /** Do what a key does in the view shown; false when it does nothing here. */
  function press(/** @type {Key} */ key) {
    const pressed = actionFor(current, key);
    if (!pressed) return false;
    const args = pressed.args ?? [];
    if (pressed.action === "show" && locked.includes(/** @type {ViewName} */ (args[0])))
      return true;
    if (pressed.action === "help") {
      showKeys(keysEl.hidden);
      return true;
    }
    if (!sections[current].key?.(pressed.action, args)) void act(pressed.action, ...args);
    redraw();
    return true;
  }

  /** @param {ViewModel} model */
  const render = (model) => {
    const changed = model.view !== current || first;
    current = model.view;
    first = false;
    locked = model.locked;
    lockedEl.hidden = locked.length === 0;
    for (const name of /** @type {ViewName[]} */ (Object.keys(sections))) {
      const on = name === current;
      byId(`view-${name}`).hidden = !on;
      const tab = byId(`tab-${name}`);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      // A locked tab's key does nothing, so its title says why instead of naming the key.
      if (locked.includes(name)) {
        tab.setAttribute("aria-disabled", "true");
        tab.title = "Install an agent to open this view.";
      } else {
        tab.removeAttribute("aria-disabled");
        tab.title = named[name] ?? "";
      }
    }
    // One sentence at the end of the tab row: "2 of 8 installed · read-only · 1 running".
    const checking = model.agents.some((a) => a.state === "checking");
    foundEl.textContent = checking
      ? "Looking for agent programs…"
      : `${model.found} of ${model.agents.length} installed`;
    accessEl.textContent = model.access === "read-only" ? " · read-only" : " · own permissions";
    accessEl.className = model.access === "read-only" ? "safe" : "open";
    busyEl.hidden = model.busy === 0;
    busyEl.textContent = model.busy === 0 ? "" : ` · ${model.busy} running`;
    sections[current].render(model);
    if (changed && !keysEl.hidden) showKeys(true);
    drawn = model;
    redraw();
  };

  doc.addEventListener("keydown", (event) => {
    const target = /** @type {HTMLElement | null} */ (event.composedPath()[0] ?? event.target);
    const tag = target?.tagName ?? "";
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") {
      if (event.key === "Escape" && target) target.blur();
      return;
    }
    // Enter and Space on a button press that button, not the selected row.
    if ((tag === "BUTTON" || tag === "A") && (event.key === "Enter" || event.key === " ")) return;
    if (event.key === "Escape" && !keysEl.hidden) {
      event.preventDefault();
      showKeys(false);
      return;
    }
    if (press(event)) event.preventDefault();
  });

  return {
    render,
    say,
    current: () => current,
  };
}
