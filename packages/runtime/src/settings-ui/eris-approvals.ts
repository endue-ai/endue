/**
 * Settings › Eris › Work's first group: how often her changes wait for the person (ADR 0464) and
 * how long her own send counts down instead of asking for the number (ADR 0786). Agents cannot
 * change either. It stood in General until Eris's settings became one section (ADR 0945).
 */
import type { Settings } from "../settings";
import type { SettingsLanguage } from "./copy";
import { rowParts } from "./rows";

export function erisApprovals(
  settings: Pick<Settings, "get" | "set">,
  language: SettingsLanguage,
): HTMLElement {
  const { group, row, select } = rowParts(settings, language);
  return group(
    "erisApprovals",
    row(
      "erisApprovalsLevel",
      "erisApprovalsHint",
      select("desk.eris.approvals", "erisApprovalsLevel", [
        ["important", "erisApprovalsImportant"],
        ["every", "erisApprovalsEvery"],
        ["never", "erisApprovalsNever"],
      ]),
    ),
    row(
      "erisSendPause",
      "erisSendPauseHint",
      select(
        "desk.eris.send-pause",
        "erisSendPause",
        [
          ["0", "erisSendPauseOff"],
          ["3", "erisSendPause3"],
          ["5", "erisSendPause5"],
          ["10", "erisSendPause10"],
        ],
        Number,
      ),
    ),
  );
}
