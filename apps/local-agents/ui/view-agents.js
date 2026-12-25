// The Agents view in two sections: the programs installed on this computer, each a card (↵ or Chat
// opens a conversation), then the ones ready to install, a line each whose command Copy (or `c`)
// puts on the clipboard. A program still being looked for waits in neither.

import { agentCard, installRow } from "./agent-rows.js";
import { whereLooked } from "./detect.js";
import { button, el, fill } from "./dom.js";
import { t } from "./say.js";

/**
 * @typedef {import("./dom.js").Act} Act
 * @typedef {import("./detect.js").Status} Status
 * @typedef {import("./model.js").ViewModel} ViewModel
 */

/** How long Copy says "Copied". */
const COPIED_MS = 2000;

/** A section of the list: a heading with its count, and the rows under it. */
function section(/** @type {Document} */ doc, /** @type {string} */ id) {
  const count = el(doc, "span", { class: "desk-list-count" });
  const title = doc.createTextNode("");
  const body = el(doc, "div", { class: "agents-rows" });
  const node = el(
    doc,
    "section",
    { class: "desk-list", id, role: "group", "aria-labelledby": `${id}-title` },
    el(doc, "h2", { class: "desk-list-header", id: `${id}-title` }, title, count),
    body,
  );
  return { node, count, body, title };
}

/**
 * @param {Document} doc
 * @param {Act} act
 * @param {(said: import("@endue-ai/ui").Status) => void} say The status line.
 */
export function createAgentsView(doc, act, say) {
  const bar = /** @type {HTMLElement} */ (doc.getElementById("agents-bar"));
  const list = /** @type {HTMLElement} */ (doc.getElementById("agents-list"));
  const again = button(doc, "", act, "detect");
  const folderNote = el(doc, "p", { class: "note" });
  bar.append(folderNote, again);
  const installed = section(doc, "agents-installed");
  const missing = section(doc, "agents-missing");
  // Where the app looked for the programs it did not find, said once for them all, the whole list
  // in the title.
  const looked = el(doc, "p", { class: "looked" });
  missing.node.insertBefore(looked, missing.body);
  list.append(installed.node, missing.node);
  /** The selected program's id. */
  let cursor = "";
  /** Whether the person picked that row; until then the first row is the selected one. */
  let picked = false;
  /** The programs on screen, in order: the installed, then the ones to install. @type {Status[]} */
  let shown = [];
  /** The program whose command Copy has just put on the clipboard. */
  let copied = "";
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let copiedTimer;

  const relabel = () => {
    for (const node of list.querySelectorAll("[data-copy]"))
      node.textContent =
        /** @type {HTMLElement} */ (node).dataset.copy === copied ? t("act.copied") : t("act.copy");
  };

  const copy = async (/** @type {Status} */ agent) => {
    try {
      await navigator.clipboard.writeText(agent.install);
    } catch {
      say({ title: t("agents.copyFailed"), cause: el(doc, "code", {}, agent.install) });
      return;
    }
    copied = agent.id;
    relabel();
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copied = "";
      relabel();
    }, COPIED_MS);
  };

  /** Move the selection to a program's row, keeping the focus in the list. */
  const select = (/** @type {string} */ id) => {
    cursor = id;
    picked = true;
    for (const node of list.querySelectorAll("[role=option]")) {
      const on = /** @type {HTMLElement} */ (node).dataset.agent === id;
      node.setAttribute("aria-selected", String(on));
      node.setAttribute("tabindex", on ? "0" : "-1");
      if (on) /** @type {HTMLElement} */ (node).focus();
    }
  };

  /** @param {ViewModel} model */
  const render = (model) => {
    const checking = model.agents.some((a) => a.state === "checking");
    const have = model.agents.filter((a) => a.state !== "missing" && a.state !== "checking");
    const want = model.agents.filter((a) => a.state === "missing");
    shown = [...have, ...want];
    // Rows arrive as each program answers: the first row stays selected until one is picked.
    if (!picked || !shown.some((a) => a.id === cursor)) cursor = shown[0]?.id ?? "";
    const focused = list.contains(doc.activeElement);
    const pick = (/** @type {HTMLElement} */ row, /** @type {string} */ id) => {
      row.addEventListener("click", () => select(id));
      return row;
    };

    folderNote.textContent = t("agents.folder");
    again.textContent = t("act.lookAgain");
    installed.title.data = t("agents.installed");
    missing.title.data = t("agents.missing");
    const empty = have.length === 0;
    again.hidden = empty && !checking;
    installed.count.textContent = String(have.length);
    fill(
      installed.body,
      ...have.map((a) => pick(agentCard(doc, act, a, model.access, a.id === cursor), a.id)),
      empty
        ? el(
            doc,
            "div",
            { class: "agents-empty" },
            el(doc, "p", { class: "note" }, checking ? t("found.checking") : t("agents.none")),
            checking ? undefined : button(doc, t("act.lookAgain"), act, "detect"),
          )
        : undefined,
    );
    installed.body.classList.toggle("agents-cards", !empty);

    missing.node.hidden = want.length === 0;
    missing.count.textContent = String(want.length);
    const where = want.find((a) => a.looked.length > 0);
    looked.hidden = !where;
    looked.title = where ? where.looked.join("\n") : "";
    looked.textContent = where
      ? t("agents.lookedList", { where: whereLooked(where), folders: where.looked.join(", ") })
      : "";
    fill(
      missing.body,
      ...want.map((a) => pick(installRow(doc, a, a.id === cursor, a.id === copied, copy), a.id)),
    );
    if (focused)
      /** @type {HTMLElement | null} */ (list.querySelector('[aria-selected="true"]'))?.focus();
  };

  return {
    render,
    focus: () => list.focus(),
    /** The selected program, if any. */
    selected: () => shown.find((a) => a.id === cursor),
    /** @param {string} action @param {unknown[]} args */
    key(action, args) {
      const at = shown.findIndex((a) => a.id === cursor);
      if (action === "move") {
        const by = { next: 1, previous: -1, first: -shown.length, last: shown.length }[
          /** @type {string} */ (args[0])
        ];
        if (by === undefined || shown.length === 0) return true;
        select(shown[Math.max(0, Math.min(shown.length - 1, at + by))]?.id ?? "");
        return true;
      }
      const agent = shown[at];
      if (action === "useSelected") {
        if (agent?.state === "ready") void act("useAgent", agent.id);
        return true;
      }
      if (action === "copySelected") {
        if (agent?.state === "missing") void copy(agent);
        return true;
      }
      return false;
    },
  };
}
