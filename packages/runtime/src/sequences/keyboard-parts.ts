/**
 * Settings › Keyboard's parts for key sequences (ADR 0118): the question before a new key replaces
 * or shadows others, and the prefix timeout. The conflicts themselves are worded for a person in
 * `settings-ui/key-conflicts.ts`.
 */
import type { RebindCheck } from "../rebind";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import type { Platform } from "./chord";
import type { Resolved } from "./conflicts";
import { type SequenceLanguage, sequenceText, TIMEOUTS, timeoutText } from "./copy";
import { formatChords, formatSequence } from "./parse";
import { sourceText } from "./report";
import type { Reserved } from "./reserved";

export interface PartsOptions {
  platform: Platform;
  language: SequenceLanguage;
  /** A command's title. */
  name(command: string): string;
  /** Who set a binding, in words; its source line when absent. */
  where?(binding: Resolved): string;
  /** Why a chord of the system's or the desk's own does not run a command. */
  reserved(chord: Reserved): string;
}

/** A key as <kbd>s, one per chord. */
export const keyNodes = (combo: string, platform: Platform) =>
  formatChords(combo, platform).map((chord) => h("kbd", {}, chord));

/** The question before binding: what the key would replace or shadow, or why it cannot be bound.
 * Returns null when there is nothing to ask. */
export function askBeforeBinding(
  check: RebindCheck,
  options: PartsOptions & { conflict: string; replace: string; cancel: string },
  answer: { cancel(): void; bind(): void },
): HTMLElement[] | null {
  const tr = (key: Parameters<typeof sequenceText>[1]) => sequenceText(options.language, key);
  const shown = formatSequence(check.sequence, options.platform);
  const button = (label: string, primary: boolean, click: () => void) =>
    h(
      "button",
      {
        class: `btn btn-xs ${primary ? "btn-primary" : "btn-outline"}`,
        type: "button",
        onClick: click,
      },
      label,
    );
  if (check.refused)
    return [
      h("p", {}, `${shown} — ${options.reserved(check.refused)}`),
      button(options.cancel, false, answer.cancel),
    ];
  if (!check.replaces && !check.shadows.length && !check.reserved) return null;
  const line = (b: Resolved) =>
    h(
      "li",
      {},
      ...keyNodes(b.combo, options.platform),
      ` ${options.name(b.command)} (${options.where?.(b) ?? sourceText(b)})`,
    );
  const parts: HTMLElement[] = [];
  if (check.replaces)
    parts.push(
      h("p", {}, `${shown} — ${options.conflict} ${options.name(check.replaces.command)}`),
    );
  if (check.shadows.length)
    parts.push(
      h("p", {}, `${shown} — ${tr("shadowAsk")}`),
      h("ul", { class: "keys-shadowed" }, check.shadows.map(line)),
    );
  if (check.reserved) parts.push(h("p", {}, `${shown} — ${options.reserved(check.reserved)}`));
  const only = !check.replaces && !check.shadows.length;
  return [
    ...parts,
    button(options.cancel, false, answer.cancel),
    button(only ? tr("bindAnyway") : options.replace, true, answer.bind),
  ];
}

/** How long a prefix waits for the next key (desk.keys.sequence-timeout). */
export function timeoutRow(
  settings: Settings,
  key: string,
  language: SequenceLanguage,
): HTMLElement {
  const tr = (k: Parameters<typeof sequenceText>[1]) => sequenceText(language, k);
  const now = settings.get<number>(key, 0);
  const values: number[] = TIMEOUTS.includes(now as (typeof TIMEOUTS)[number])
    ? [...TIMEOUTS]
    : [...TIMEOUTS, now].sort((a, b) => a - b);
  const select = h(
    "select",
    {
      class: "input desk-select keys-timeout",
      "aria-label": tr("timeoutLabel"),
      "data-key": key,
      onChange: () => settings.set(key, Number(select.value)),
    },
    values.map((ms) => h("option", { value: String(ms) }, timeoutText(language, ms))),
  );
  select.value = String(now);
  return h(
    "div",
    { class: "settings-row keys-timeout-row" },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, tr("timeoutLabel")),
      h("p", {}, tr("timeoutHint")),
    ),
    select,
  );
}
