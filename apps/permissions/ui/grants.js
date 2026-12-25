// Revoke a grant from the list, with Undo, and take a refusal back: the list's two acts, apart
// from the cards in front so the controller stays one concern.
import { codeOf } from "./cards.js";
import { describeCaller, describePermission, durationLabel } from "./describe.js";

const MANAGE = { permission: "perm:manage" };
/** Allow in the list lasts like a prompt's, until the person revokes it. */
const ALWAYS = /** @type {import("@endue-ai/bridge").GrantDuration} */ ("always");

/**
 * @typedef {import("@endue-ai/bridge").CallerGrant} CallerGrant
 * @typedef {import("@endue-ai/bridge").AppInfo} AppInfo
 * @typedef {{ bridge: Pick<import("@endue-ai/app-sdk").AppBridge, "call">,
 *   t: import("./words.js").Say, view: { status(text: string, act?: { label: string, run(): void }): void },
 *   grants(): CallerGrant[] | null, apps(): AppInfo[], refresh(): Promise<void>, keep(): void,
 *   refusals: ReturnType<typeof import("./refusals.js").createRefusals> }} GrantDeps
 */

/** @param {GrantDeps} deps */
export function createGrantActions({ bridge, t, view, refresh, keep, refusals, ...read }) {
  /** @param {string} grantId */
  const revoke = async (grantId) => {
    const held = read.grants()?.find((g) => g.grant.grantId === grantId);
    if (!held) return;
    const { label } = describePermission(held.grant.permission, t);
    const { name } = describeCaller(held.caller, read.apps(), t);
    try {
      await bridge.call("perm.revoke", { grantId, scope: MANAGE });
    } catch (error) {
      view.status(t("status.revokeFailed", { label, name, code: codeOf(error) }));
      return;
    }
    // Undo grants the same permission again, for as long as it was held (SH-13).
    const undo = async () => {
      try {
        await bridge.call("perm.grant", {
          caller: held.caller,
          permission: held.grant.permission,
          duration: held.grant.duration,
          reason: "The person undid revoking it in Permissions",
          scope: MANAGE,
        });
      } catch (error) {
        view.status(t("status.undoFailed", { label, name, code: codeOf(error) }));
        return;
      }
      view.status(t("status.undone", { label, name }));
      await refresh();
    };
    view.status(t("status.revoked", { label, name }), {
      label: t("status.undo"),
      run: () => void undo(),
    });
    await refresh();
  };

  /**
   * Take a refusal back: grant what was asked until the person revokes it, as a prompt's Allow does
   * (ADR 0917). The core forgets the refusal with the grant, so the caller's next try works without
   * a question.
   * @param {string} key
   */
  const allow = async (key) => {
    const refusal = refusals.find(key);
    if (!refusal) return;
    const { label } = describePermission(refusal.permission, t);
    const { name } = describeCaller(refusal.caller, read.apps(), t);
    try {
      await bridge.call("perm.grant", {
        caller: refusal.caller,
        permission: refusal.permission,
        duration: ALWAYS,
        reason: "The person allowed it in Permissions after refusing it",
        scope: MANAGE,
      });
    } catch (error) {
      view.status(t("status.allowFailed", { name, label, code: codeOf(error) }));
      return;
    }
    refusals.remove(key);
    keep();
    view.status(
      t("status.allowed", {
        name,
        what: label,
        duration: durationLabel(ALWAYS, t),
      }),
    );
    await refresh();
  };
  return { revoke, allow };
}
