// An endue agent in Studio, without a DOM: the cells of its card (the web's Studio agent card: a
// head that opens its identity, cells under Identity, Ability and Pairing, a Settings row at the
// foot) and what the inspector shows for each, read from studio.agents.facets. A facet endue AI did
// not answer for says so in its cell and its inspector instead of looking empty.

import { t } from "./say.js";
import { NAME_MAX, PROMPT_MAX, ROLE_MAX } from "./studio.js";

/**
 * @typedef {import("./studio.js").Facet} Facet
 * @typedef {import("./studio.js").Inspector} Inspector
 * @typedef {import("./studio.js").Entry} Entry
 * @typedef {import("./studio-api.js").EndueDetail} EndueDetail
 */

/** The facet's problem, when endue AI did not answer for it. */
const problemOf = (/** @type {EndueDetail | undefined} */ detail, /** @type {string} */ facet) =>
  detail?.problems.find((p) => p.facet === facet);

/** The short model id: anthropic/claude-sonnet-4.5 → claude-sonnet-4.5. */
export const shortModel = (/** @type {string | undefined} */ model) =>
  model ? (model.split("/").at(-1) ?? model) : "";

/**
 * The cells of an endue agent's card; counts show once the facets are read.
 * @param {EndueDetail | undefined} detail
 * @returns {Facet[]}
 */
export function endueFacets(detail) {
  const hint = (
    /** @type {string} */ facet,
    /** @type {string} */ known,
    /** @type {string} */ fallback,
  ) => (problemOf(detail, facet) ? t("hint.unreadable") : detail ? known || fallback : fallback);
  const on = detail?.traits.filter((trait) => trait.enabled).length;
  const counted = (/** @type {string} */ id, /** @type {number | undefined} */ n) =>
    n === undefined ? "" : t(id, { count: n });
  const settings = detail?.settings;
  return [
    { id: "identity", label: t("facet.profile"), hint: t("hint.identity"), place: "head" },
    {
      id: "prompt",
      label: t("facet.prompt"),
      hint: hint(
        "prompt",
        detail?.prompt ? t("hint.revision", { rev: detail.prompt.rev }) : "",
        t("hint.prompt"),
      ),
      place: "card",
      caption: t("facet.identity"),
    },
    {
      id: "traits",
      label: t("facet.traits"),
      hint: hint("traits", counted("hint.traitsOn", on), t("hint.traits")),
      place: "card",
      caption: t("facet.identity"),
    },
    {
      id: "skills",
      label: t("facet.skills"),
      hint: hint("skills", counted("hint.skills", detail?.skills.length), t("hint.skillsAll")),
      place: "card",
      caption: t("caption.ability"),
    },
    {
      id: "connectors",
      label: t("facet.connectors"),
      hint: hint(
        "connectors",
        counted("hint.connectors", detail?.connectors.length),
        t("hint.connectorsAll"),
      ),
      place: "card",
      caption: t("caption.ability"),
    },
    {
      id: "channels",
      label: t("facet.channels"),
      hint: t("hint.channels"),
      place: "card",
      caption: t("caption.pairing"),
    },
    {
      id: "status",
      label: t("facet.status"),
      hint: detail
        ? detail.agent.status === "active"
          ? t("status.active")
          : t("status.disabled")
        : t("hint.status"),
      place: "card",
      caption: t("caption.pairing"),
    },
    {
      id: "settings",
      label: t("facet.settings"),
      hint: hint(
        "settings",
        settings
          ? t("hint.settings", {
              visibility: t(`visibility.${settings.visibility}`),
              model: shortModel(settings.model.default) || t("hint.settingsModel"),
            })
          : "",
        t("hint.settingsAll"),
      ),
      place: "foot",
    },
  ];
}

/**
 * What the inspector shows for one of an endue agent's facets.
 * @param {EndueDetail} detail
 * @param {string} facet
 * @returns {Inspector}
 */
export function endueInspector(detail, facet) {
  const { agent, identity, settings } = detail;
  const problem = problemOf(detail, facet === "prompt" ? "prompt" : facet);
  const note = problem
    ? { problem: t("problem.unanswered", { message: problem.message }), failure: problem }
    : {};
  const list = (
    /** @type {string} */ title,
    /** @type {string} */ intro,
    /** @type {Entry[]} */ entries,
    /** @type {string} */ empty,
  ) => ({ facet, title, intro, fields: [], entries, empty, ...note });
  const onOff = (/** @type {boolean} */ enabled) => (enabled ? t("state.on") : t("state.off"));
  switch (facet) {
    case "identity":
      return {
        facet,
        title: t("facet.profile"),
        intro: t("identity.intro"),
        fields: [
          {
            id: "name",
            label: t("field.displayName"),
            kind: "text",
            value: identity?.name ?? agent.name,
            max: NAME_MAX,
          },
          {
            id: "handle",
            label: t("field.handle"),
            kind: "readonly",
            value: agent.slug ? `@${agent.slug}` : "",
          },
          {
            id: "role",
            label: t("field.role"),
            kind: "textarea",
            value: identity?.role ?? "",
            max: ROLE_MAX,
          },
          {
            id: "description",
            label: t("field.description"),
            kind: "textarea",
            value: identity?.description ?? "",
            max: ROLE_MAX,
          },
          {
            id: "languages",
            label: t("field.languages"),
            kind: "text",
            value: (identity?.languages ?? []).join(", "),
            max: 100,
            help: t("field.languagesHelp"),
          },
          { id: "id", label: t("field.agentId"), kind: "readonly", value: agent.id },
        ],
        save: t("action.save"),
        ...note,
      };
    case "prompt":
      return {
        facet,
        title: t("facet.prompt"),
        intro: t("prompt.intro"),
        fields: [
          {
            id: "prompt",
            label: t("field.instructions"),
            kind: "textarea",
            value: detail.prompt?.content ?? "",
            max: PROMPT_MAX,
          },
        ],
        entries: detail.revisions.map((r) => ({
          id: String(r.rev),
          title:
            r.source === "restore" && r.restoredFromRev
              ? t("revision.restored", { rev: r.rev, from: r.restoredFromRev })
              : t("hint.revision", { rev: r.rev }),
          detail: r.preview,
          state: r.active ? t("revision.inForce") : "",
          ...(r.active ? {} : { action: t("action.restore") }),
        })),
        empty: t("prompt.empty"),
        save: t("action.savePrompt"),
        ...note,
      };
    case "traits":
      return list(
        t("facet.traits"),
        t("traits.intro"),
        detail.traits.map((trait) => ({
          id: trait.key,
          title: trait.key.replaceAll("_", " "),
          detail: "",
          state: onOff(trait.enabled),
        })),
        t("traits.empty"),
      );
    case "skills":
      return list(
        t("facet.skills"),
        t("skills.intro"),
        detail.skills.map((s) => ({
          id: s.id,
          title: s.name ?? s.slug ?? s.skillId,
          detail: s.slug ?? "",
          state: onOff(s.enabled),
        })),
        t("skills.empty"),
      );
    case "connectors":
      return list(
        t("facet.connectors"),
        t("connectors.intro"),
        detail.connectors.map((c) => ({
          id: c.id,
          title: c.name ?? c.type ?? c.connectionId,
          detail: [c.type, c.status].filter(Boolean).join(" · "),
          state: onOff(c.enabled),
        })),
        t("connectors.empty"),
      );
    case "channels":
      return {
        facet,
        title: t("facet.channels"),
        intro: t("channels.intro"),
        fields: [],
        actions: [],
      };
    case "status":
      return {
        facet,
        title: t("facet.status"),
        intro: agent.status === "active" ? t("status.introActive") : t("status.introDisabled"),
        fields: [],
        actions: [
          agent.status === "active"
            ? { id: "disable", label: t("action.disable") }
            : { id: "enable", label: t("action.enable"), variant: "primary" },
        ],
      };
    default:
      return {
        facet: "settings",
        title: t("facet.settings"),
        intro: t("settings.intro"),
        fields: settings
          ? [
              {
                id: "visibility",
                label: t("field.visibility"),
                kind: "choice",
                value: settings.visibility,
                choices: [
                  { value: "private", label: t("visibility.privateWho") },
                  { value: "unlisted", label: t("visibility.unlistedWho") },
                  { value: "public", label: t("visibility.publicWho") },
                ],
              },
              {
                id: "model",
                label: t("field.chatModel"),
                kind: "text",
                value: settings.model.default ?? "",
                max: 200,
                help: t("settings.modelHelp"),
              },
              {
                id: "retention",
                label: t("field.retention"),
                kind: "readonly",
                value: settings.chatHistoryRetention
                  ? t("retention.days", { count: settings.chatHistoryRetention })
                  : t("retention.default"),
              },
            ]
          : [],
        ...(settings ? { save: t("action.save") } : {}),
        actions: [{ id: "delete", label: t("action.deleteAgent"), variant: "danger" }],
        ...note,
      };
  }
}
