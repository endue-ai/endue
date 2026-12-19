/**
 * What was on screen (ADR 0834): its desk settings. `desk.eris.seen` is off until the person turns
 * it on in Settings › Eris voice; `desk.eris.seen-skip` lists the apps never kept, as
 * `desk.eris.context-skip` does for what she reads with a line. The core reads them as its own
 * `eris.seen` and `eris.seen-skip`, written to it by `mirrorEris` (policies/eris-approvals.ts).
 * Agents change neither (policies/settings-commands.ts): only the person turns it on.
 */
import type { SettingContribution } from "@endue-ai/bridge";

export const SEEN_SETTING = "desk.eris.seen";
export const SEEN_SKIP = "desk.eris.seen-skip";
/** The same settings in the core, which reads no value as off and no list as empty. */
export const CORE_SEEN = "eris.seen";
export const CORE_SEEN_SKIP = "eris.seen-skip";

export const SEEN_SETTINGS: Record<string, SettingContribution> = {
  [SEEN_SETTING]: {
    kind: "boolean",
    default: false,
    description:
      "Remember the screen (ADR 0834): while on, the desk keeps the words of the window in front (never pictures) with the app, the window and the time, on this computer only, for 7 days, so Eris can find what you saw and take you back to it. Password managers, banking apps, private browser windows, password fields and the apps in desk.eris.seen-skip are never kept. Off by default; only you turn it on.",
  },
  [SEEN_SKIP]: {
    kind: "string",
    default: "",
    description:
      "Apps whose windows are never kept while Remember the screen is on (ADR 0834): bundle ids or app names, comma separated.",
  },
};
