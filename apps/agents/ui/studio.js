// Studio, without a DOM: one agent's card with its facet cells, following the web's Studio agent
// card (a head that opens the identity, captioned cells, a row at the foot), and what the inspector
// beside the card shows for each facet. This file has the shapes, a local agent's facets (program,
// version, model, working folder, sessions and its chat) and the delete check, which asks for the
// agent's name typed exactly; studio-endue.js has an endue agent's.

import { t } from "./say.js";

/**
 * @typedef {import("./cards.js").Card} Card
 * @typedef {import("./local-api.js").LocalAgent} LocalAgent
 * @typedef {import("./local-api.js").LocalAgentSession} LocalAgentSession
 * @typedef {object} Facet
 * @property {string} id
 * @property {string} label
 * @property {string} hint      what the cell says under its label
 * @property {"head" | "card" | "foot"} place
 * @property {string} [caption] the group a card cell sits under
 * @typedef {object} Field
 * @property {string} id
 * @property {string} label
 * @property {"text" | "textarea" | "choice" | "readonly"} kind
 * @property {string} value
 * @property {number} [max]
 * @property {{ value: string, label: string }[]} [choices]
 * @property {string} [help]
 * @typedef {{ id: string, title: string, detail: string, state?: string, action?: string }} Entry
 * @typedef {object} Inspector
 * @property {string} facet
 * @property {string} title
 * @property {string} intro
 * @property {Field[]} fields
 * @property {Entry[]} [entries]   a list to read: skills, connectors, sessions …
 * @property {string} [empty]      what the list says when it is empty
 * @property {string} [save]       the save button's label; none: nothing to save here
 * @property {{ id: string, label: string, variant?: "primary" | "danger" }[]} [actions]
 * @property {string} [problem]    why part of it could not be read
 * @property {unknown} [failure]   that problem as the core told it
 */

export const NAME_MAX = 100;
/** A role's and a description's longest, as studio.* takes them. */
export const ROLE_MAX = 2000;
export const PROMPT_MAX = 20000;
/** What Version says before a session has recorded one: the desk never starts a program to ask. */
const noVersion = () => t("hint.noVersion");

/**
 * The cells of a local agent's card.
 * @param {LocalAgent} agent
 * @param {{ model?: string, folder?: string, total?: number }} [chat] the chat's model and folder, the sessions counted
 * @returns {Facet[]}
 */
export function localFacets(agent, chat = {}) {
  const total = chat.total ?? agent.sessions;
  return [
    { id: "identity", label: t("facet.identity"), hint: agent.vendor, place: "head" },
    {
      id: "program",
      label: t("facet.program"),
      hint: agent.program ? t("hint.found") : t("hint.notFoundSessions"),
      place: "card",
      caption: t("facet.program"),
    },
    {
      id: "version",
      label: t("facet.version"),
      hint: agent.version ?? noVersion(),
      place: "card",
      caption: t("facet.program"),
    },
    {
      id: "model",
      label: t("facet.model"),
      hint: chat.model || t("hint.programDefault"),
      place: "card",
      caption: t("caption.work"),
    },
    {
      id: "folder",
      label: t("facet.folder"),
      hint: chat.folder || "~",
      place: "card",
      caption: t("caption.work"),
    },
    {
      id: "sessions",
      label: t("facet.sessions"),
      hint: agent.archived
        ? t("hint.sessionsArchived", { count: total, archived: agent.archived })
        : t("hint.sessions", { count: total }),
      place: "card",
      caption: t("caption.history"),
    },
    {
      id: "chat",
      label: t("facet.chat"),
      hint: agent.program ? t("hint.chatSend") : t("hint.chatRead"),
      place: "foot",
    },
  ];
}

/**
 * What the inspector shows for one of a local agent's facets.
 * @param {LocalAgent} agent
 * @param {string} facet
 * @param {{ model?: string, folder?: string, sessions?: LocalAgentSession[], total?: number }} [chat]
 * @returns {Inspector}
 */
export function localInspector(agent, facet, chat = {}) {
  const readonly = (
    /** @type {string} */ id,
    /** @type {string} */ label,
    /** @type {string} */ value,
  ) => /** @type {Field} */ ({ id, label, kind: "readonly", value });
  switch (facet) {
    case "program":
      return {
        facet,
        title: t("facet.program"),
        intro: agent.program ? t("program.intro") : t("program.introMissing"),
        fields: [
          readonly("program", t("field.runsFrom"), agent.program ?? t("field.notFound")),
          readonly("home", t("field.dataFolder"), agent.home ?? ""),
          readonly("vendor", t("field.madeBy"), agent.vendor),
        ],
      };
    case "version":
      return {
        facet,
        title: t("facet.version"),
        intro: t("version.intro"),
        fields: [readonly("version", t("facet.version"), agent.version ?? noVersion())],
      };
    case "model":
      return {
        facet,
        title: t("facet.model"),
        intro: t("model.intro"),
        fields: [
          {
            id: "model",
            label: t("facet.model"),
            kind: "text",
            value: chat.model ?? "",
            max: 128,
            help: t("model.help"),
          },
        ],
        save: t("action.use"),
      };
    case "folder":
      return {
        facet,
        title: t("facet.folder"),
        intro: t("folder.intro"),
        fields: [
          {
            id: "folder",
            label: t("field.folder"),
            kind: "text",
            value: chat.folder ?? "~",
            max: 1024,
            help: t("folder.help"),
          },
        ],
        save: t("action.use"),
      };
    case "sessions":
      return {
        facet,
        title: t("facet.sessions"),
        intro: t("sessions.intro"),
        fields: [],
        entries: (chat.sessions ?? []).map((s) => ({
          id: s.id,
          title: s.title || t("session.untitled"),
          detail: [s.cwd, s.branch].filter(Boolean).join(" · "),
          state: s.updatedAt,
          action: t("action.open"),
        })),
        empty: t("sessions.empty"),
        actions: [{ id: "new-session", label: t("session.new") }],
      };
    default:
      return {
        facet: "identity",
        title: t("facet.identity"),
        intro: t("identity.introLocal"),
        fields: [
          readonly("name", t("field.name"), agent.name),
          readonly("vendor", t("field.madeBy"), agent.vendor),
          readonly("id", t("field.agentId"), agent.id),
        ],
      };
  }
}

/** Whether `typed` is the agent's name exactly, which Delete waits for. */
export function deleteConfirmed(/** @type {string} */ typed, /** @type {string} */ name) {
  return name.length > 0 && typed.trim() === name.trim();
}

/** The one Card a key names, or undefined. */
export function cardFor(/** @type {Card[]} */ cards, /** @type {string | undefined} */ key) {
  return key ? cards.find((card) => card.key === key) : undefined;
}
