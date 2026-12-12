// What the view shows, built from bridge data: the grant list grouped by caller and the prompt in
// front. Plain data in, plain data out; the accessible names are part of the model so tests read them.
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
 * @typedef {{ promptId: string, title: string, caller: Caller, permission: string, permissionKind: string, scope: string,
 *   reason: string, duration: string, warning: string | null, parent: ParentOffer | null,
 *   recommended: boolean, waiting: number, related?: { permission: string, scope: string }[] }} PromptModel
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
 * on its button: the grant would last as long as the one asked for. Null without an offer.
 * @param {PermPromptData} prompt
 * @param {Say} t
 * @returns {ParentOffer | null}
 */
export function parentOffer(prompt, t) {
  if (!prompt.parent) return null;
  const { scope } = describePermission(prompt.parent, t);
  const folder = scope.replace(/\/\*\*$/, "");
  const duration = durationLabel(prompt.duration, t);
  return { scope, folder, label: t("prompt.allowParent", { folder, duration }) };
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
  return {
    promptId: prompt.promptId,
    title: t("prompt.title", { name: caller.name }),
    caller,
    permission: label,
    permissionKind: prompt.permission.permission,
    scope,
    reason: review?.reason ?? prompt.reason ?? "",
    duration: durationLabel(prompt.duration, t),
    warning,
    parent: parentOffer(prompt, t),
    // Always allow is the recommended answer (ADR 0636), except for a broad request.
    recommended: warning === null,
    waiting,
    ...(review?.other.length
      ? {
          related: review.other.map(({ permission }) => {
            const { label, scope } = describePermission(permission, t);
            return { permission: label, scope };
          }),
        }
      : {}),
  };
}
