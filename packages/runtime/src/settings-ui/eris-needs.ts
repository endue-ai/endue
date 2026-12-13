/**
 * Settings › Eris voice › What Eris needs (#1317, ADR 0643): one row per permission this computer
 * has, with the features that use it and its state, read through the desk's `desk.eris.access`
 * (the core's system.access). A permission denied, restricted or unknown has Open, which opens its
 * page of the system's settings (`desk.eris.access-open`), and one never asked has Allow, which
 * shows the system's own prompt (ADR 0644); the list reads again when the window comes back to
 * the front, so a permission changed there shows here. Reading never asks the system for one.
 */
import type { SystemAccessNeed, SystemAccessState } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { ACCESS, ACCESS_OPEN, featuresOf } from "../eris/abilities";
import { erisText } from "../eris/copy";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

const STATES: Record<SystemAccessState, SettingsCopy> = {
  granted: "erisNeedGranted",
  denied: "erisNeedDenied",
  notAsked: "erisNeedNotAsked",
  restricted: "erisNeedRestricted",
  unknown: "erisNeedUnknown",
  unsupported: "erisNeedUnsupported",
};

/** Nothing to open: allowed already, or not on this computer. */
const SETTLED: ReadonlySet<SystemAccessState> = new Set(["granted", "unsupported"]);

/** The group, or null where the desk cannot read the needs; and what stops it reading. */
export function mountNeedsSettings(
  commands: Pick<Commands, "has" | "run">,
  language: SettingsLanguage,
): { el: HTMLElement | null; dispose(): void } {
  if (!commands.has(ACCESS)) return { el: null, dispose: () => {} };
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const list = (features: string[]) =>
    new Intl.ListFormat(language, { type: "conjunction" }).format(features);
  const rows = h("div", { class: "settings-group-rows" });

  const rowOf = ({ need, state }: SystemAccessNeed) => {
    const uses = list(featuresOf(need).map((f) => erisText(language, `feature.${f}`)));
    const open =
      SETTLED.has(state) || !commands.has(ACCESS_OPEN)
        ? null
        : h(
            "button",
            {
              class: "btn btn-xs btn-outline",
              type: "button",
              "data-key": `eris-need-open-${need}`,
              onClick: () => void commands.run(ACCESS_OPEN, { need }).catch(() => {}),
            },
            // Never asked: Allow shows the system's own prompt (ADR 0644).
            tr(state === "notAsked" ? "erisNeedAsk" : "erisNeedOpen"),
          );
    return h(
      "div",
      { class: "settings-row", "data-key": `eris-need-${need}`, "data-state": state },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, erisText(language, `need.${need}`)),
        h("p", {}, tr("erisNeedUses").replace("{features}", uses)),
      ),
      h(
        "div",
        { class: "settings-declared-control" },
        h("span", { class: "desk-badge" }, tr(STATES[state])),
        ...(open ? [open] : []),
      ),
    );
  };

  let reading = 0;
  const read = async () => {
    const turn = ++reading;
    try {
      const needs = (await commands.run(ACCESS)) as SystemAccessNeed[] | undefined;
      if (turn !== reading || !Array.isArray(needs)) return;
      rows.replaceChildren(...needs.map(rowOf));
    } catch {
      // The rows stay as they were; the next focus reads again.
    }
  };
  void read();
  const onFocus = () => void read();
  window.addEventListener("focus", onFocus);

  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-needs" },
    h("h3", {}, tr("erisNeeds")),
    rows,
  );
  return { el, dispose: () => window.removeEventListener("focus", onFocus) };
}
