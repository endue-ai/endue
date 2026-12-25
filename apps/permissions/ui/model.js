// What the view shows, built from bridge data: the grant list grouped by caller and the prompt in
// front. Plain data in, plain data out; the accessible names are part of the model so tests read them.
import { appReviewModel } from "./app-review.js";
import {
  broadWarning,
  describeCaller,
  describePermission,
  durationLabel,
  isAgent,
} from "./describe.js";

/**
 * @typedef {import("./words.js").Say} Say
 * @typedef {import("@endue-ai/bridge").CallerGrant} CallerGrant
 * @typedef {import("@endue-ai/bridge").PermPromptData} PermPromptData
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {import("./describe.js").Caller} Caller
 * @typedef {{ grantId: string, permission: string, scope: string, duration: string,
 *   warning: string | null, revokeLabel: string }} GrantItem
 * @typedef {{ caller: Caller, grants: GrantItem[] }} GrantGroup
 * @typedef {{ summary: string, groups: GrantGroup[], agents: GrantGroup[] }} GrantList
 * @typedef {{ scope: string, folder: string, label: string }} ParentOffer
 * @typedef {{ promptId: string, permission: string, scope: string, reason: string, on: boolean }} SheetRow
 * @typedef {{ promptId: string, title: string, caller: Caller, permission: string, permissionKind: string, scope: string,
 *   reason: string, warning: string | null, parent: ParentOffer | null,
 *   recommended: boolean, waiting: number, related?: { permission: string, scope: string }[],
 *   appReview?: import("./app-review.js").AppReviewModel,
 *   rows?: SheetRow[], allowLabel?: string, canAllow?: boolean }} PromptModel
 */

/**
 * Every grant, one group per caller, callers by name then id, grants in the core's order (oldest first);
 * agents (`agent:<id>`) apart from apps and the desk.
 * @param {CallerGrant[]} grants
 * @param {AppInfo[]} apps
 * @param {Say} t
 * @returns {GrantList}
 */
export function grantList(grants, apps, t) {
  /** @type {Map<string, GrantGroup>} */
  const groups = new Map();
  for (const { caller, grant } of grants) {
    let group = groups.get(caller);
    if (!group) {
      group = { caller: describeCaller(caller, apps, t), grants: [] };
      groups.set(caller, group);
    }
    const { label, scope } = describePermission(grant.permission, t);
    group.grants.push({
      grantId: grant.grantId,
      permission: label,
      scope,
      duration: durationLabel(grant.duration, t),
      warning: broadWarning(grant.permission, t),
      revokeLabel: t("grant.revokeLabel", {
        what: `${label}${scope ? ` (${scope})` : ""}`,
        name: group.caller.name,
      }),
    });
  }
  const sorted = [...groups.values()].sort(
    (a, b) => a.caller.name.localeCompare(b.caller.name) || a.caller.id.localeCompare(b.caller.id),
  );
  const summary =
    grants.length === 0
      ? t("summary.none")
      : sorted.length === 1
        ? t("summary.heldOne", { count: grants.length })
        : t("summary.held", { count: grants.length, callers: sorted.length });
  const agent = (/** @type {GrantGroup} */ g) => isAgent(g.caller.id);
  return { summary, groups: sorted.filter((g) => !agent(g)), agents: sorted.filter(agent) };
}

/**
 * The list narrowed to `text` (SH-13): a caller whose name or id holds it keeps every grant;
 * otherwise only the grants whose permission or scope holds it. Case is ignored.
 * @param {GrantList} list
 * @param {string} text
 * @returns {GrantList}
 */
export function filterList(list, text) {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return list;
  const has = (/** @type {string} */ value) => value.toLowerCase().includes(wanted);
  const narrow = (/** @type {GrantGroup[]} */ groups) =>
    groups.flatMap((group) => {
      if (has(group.caller.name) || has(group.caller.id)) return [group];
      const grants = group.grants.filter((g) => has(g.permission) || has(g.scope));
      return grants.length ? [{ ...group, grants }] : [];
    });
  return { ...list, groups: narrow(list.groups), agents: narrow(list.agents) };
}

/**
 * The parent folder the core offers with a prompt (a caller's third folder under it), with the words
 * on its button: allowed, it lasts like any Allow, until revoked. Null without an offer.
 * @param {PermPromptData} prompt
 * @param {Say} t
 * @returns {ParentOffer | null}
 */
export function parentOffer(prompt, t) {
  if (!prompt.parent) return null;
  const { scope } = describePermission(prompt.parent, t);
  const folder = scope.replace(/\/\*\*$/, "");
  return { scope, folder, label: t("prompt.allowParent", { folder }) };
}

/**
 * The prompt in front of the queue, with how many wait behind it.
 * @param {PermPromptData} prompt
 * @param {AppInfo[]} apps
 * @param {number} waiting
 * @param {Say} t
 * @param {{ reason: string, other: PermPromptData[] }} [review]
 * @returns {PromptModel}
 */
export function promptModel(prompt, apps, waiting, t, review) {
  const caller = describeCaller(prompt.caller, apps, t);
  const { label, scope } = describePermission(prompt.permission, t);
  const warning = broadWarning(prompt.permission, t);
  // The review of an app Eris made (ADR 0949): all it declares, and Allow is not nudged.
  const app = prompt.review ? appReviewModel(prompt.review, t) : undefined;
  return {
    promptId: prompt.promptId,
    title: app
      ? t("appReview.title", { name: caller.name })
      : t("prompt.title", { name: caller.name }),
    caller,
    permission: label,
    permissionKind: prompt.permission.permission,
    scope,
    reason: review?.reason ?? prompt.reason ?? "",
    warning,
    parent: parentOffer(prompt, t),
    // Allow is the recommended answer (ADR 0917), except for a broad request or a review.
    recommended: warning === null && !app,
    waiting,
    ...(review?.other.length
      ? {
          related: review.other.map(({ permission }) => {
            const { label, scope } = describePermission(permission, t);
            return { permission: label, scope };
          }),
        }
      : {}),
    ...(app ? { appReview: app } : {}),
  };
}

/**
 * Several requests of one caller on one sheet (together.js, ADR 0998): a row for each, with what it
 * is for and whether the person left it on, and the words of the one Allow: all of them, or the
 * ones still on. With every row off there is nothing to allow.
 * @param {PermPromptData[]} prompts the sheet's requests, the front card's first
 * @param {AppInfo[]} apps
 * @param {number} waiting
 * @param {(promptId: string) => boolean} on whether a row is on
 * @param {Say} t
 * @returns {PromptModel}
 */
export function sheetModel(prompts, apps, waiting, on, t) {
  const [front] = prompts;
  const caller = describeCaller(front?.caller ?? "", apps, t);
  const rows = prompts.map((prompt) => {
    const { label, scope } = describePermission(prompt.permission, t);
    return {
      promptId: prompt.promptId,
      permission: label,
      scope,
      reason: prompt.reason ?? "",
      on: on(prompt.promptId),
    };
  });
  const chosen = rows.filter((row) => row.on).length;
  return {
    promptId: front?.promptId ?? "",
    title: t("prompt.titleMany", { name: caller.name, count: rows.length }),
    caller,
    permission: "",
    permissionKind: "",
    scope: "",
    reason: "",
    warning: null,
    parent: null,
    // Nothing on the sheet is broad (together.js), so its Allow is the recommended answer.
    recommended: chosen > 0,
    waiting,
    rows,
    allowLabel:
      chosen === rows.length ? t("answer.allowAll") : t("answer.allowChosen", { count: chosen }),
    canAllow: chosen > 0,
  };
}

/** A prompt's Allow lasts until the person revokes it, whatever the caller asked for (ADR 0917). */
export const LASTING = /** @type {import("@endue-ai/bridge").GrantDuration} */ ("always");

/**
 * What an answer did, for the live region: a sheet by how many it allowed, a card by its name.
 * @param {string} name the caller's
 * @param {PermPromptData[]} prompts what was answered
 * @param {(prompt: PermPromptData) => boolean} allowed
 * @param {boolean} many whether it was a sheet
 * @param {string | undefined} folder the parent folder allowed instead, if any
 * @param {Say} t
 */
export function answerSaid(name, prompts, allowed, many, folder, t) {
  const count = prompts.filter(allowed).length;
  const left = prompts.length - count;
  if (many && count && left) return t("status.allowedSome", { name, count, left });
  if (many && count) return t("status.allowedMany", { name, count });
  if (many) return t("status.refusedMany", { name, count: left });
  const [first = "", second] = prompts.map(
    ({ permission }) => describePermission(permission, t).label,
  );
  const label = second === undefined ? first : t("prompt.and", { first, second });
  if (!count) return t("status.refused", { name, label });
  const what = folder ? t("prompt.inAllOf", { label, folder }) : label;
  return t("status.allowed", { name, what, duration: durationLabel(LASTING, t) });
}
