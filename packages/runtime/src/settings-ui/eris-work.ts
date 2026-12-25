/**
 * Settings › General › Eris in a folder (ADR 0892, ADR 0893): the person's rules for the command
 * lines she runs, one a line, and how many steps, how long and how many tokens one request may take
 * there. The page
 * says which lines are no rule, since the core leaves those out. The keys are the desk's own
 * (`work/settings.ts`); no agent changes them.
 */
import type { Language, MessageParams } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type WorkKey, workText } from "../work/copy";
import { RULES_EXAMPLE, tidy, wrongLines } from "../work/rules";
import {
  MINUTES_CHOICES,
  STEPS_CHOICES,
  TOKENS_CHOICES,
  WORK_MINUTES,
  WORK_RULES,
  WORK_SETTINGS,
  WORK_STEPS,
  WORK_TOKENS,
} from "../work/settings";

/** `minutes` in words: hours where they come out even. */
function lengthOf(lang: Language, minutes: number): string {
  return minutes >= 60 && minutes % 60 === 0
    ? workText(lang, "settings.hoursOf", { count: minutes / 60 })
    : workText(lang, "settings.minutesOf", { count: minutes });
}

/** `count` tokens in words, a round number in short: "1M tokens". */
function tokensOf(lang: Language, count: number): string {
  if (count === 0) return workText(lang, "settings.tokensNone");
  const notation = count % 100_000 === 0 ? "compact" : "standard";
  const format = new Intl.NumberFormat(lang, { notation, maximumFractionDigits: 1 });
  return workText(lang, "settings.tokensOf", { count, tokens: format.format(count) });
}

/** The group, and what stops it following changes made elsewhere. */
export function mountWorkSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  lang: Language,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: WorkKey, params?: MessageParams) => workText(lang, key, params);
  const row = (key: string, title: WorkKey, hint: WorkKey, ...controls: HTMLElement[]) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      ...controls,
    );

  const note = h("p", { class: "desk-field-error", role: "status", "data-role": "wrong" });
  const rules = h("textarea", {
    class: "input",
    rows: "4",
    spellcheck: "false",
    placeholder: RULES_EXAMPLE,
    "aria-label": tr("settings.rules"),
    "data-key": `setting-${WORK_RULES}`,
    onChange: () => {
      settings.set(WORK_RULES, tidy(rules.value));
      showRules();
    },
  });
  const showRules = () => {
    const kept = settings.get<unknown>(WORK_RULES);
    rules.value = typeof kept === "string" ? kept : "";
    const wrong = wrongLines(rules.value);
    note.textContent = wrong.length
      ? tr("settings.rulesWrong", { count: wrong.length, lines: wrong.join(", ") })
      : "";
    rules.setAttribute("aria-invalid", String(wrong.length > 0));
  };

  /** A number of the setting `key`, its choices and any other value it was given. */
  const number = (
    key: string,
    title: WorkKey,
    choices: readonly number[],
    said: (n: number) => string,
  ) => {
    const el = h("select", {
      class: "input desk-select",
      "aria-label": tr(title),
      "data-key": `setting-${key}`,
      onChange: () => settings.set(key, Number(el.value)),
    });
    const show = () => {
      const kept = Number(settings.get<unknown>(key) ?? WORK_SETTINGS[key]?.default);
      const offered = [...new Set([...choices, kept])].sort((a, b) => a - b);
      el.replaceChildren(...offered.map((n) => h("option", { value: String(n) }, said(n))));
      el.value = String(kept);
    };
    return { el, show };
  };
  const steps = number(WORK_STEPS, "settings.steps", STEPS_CHOICES, (n) =>
    tr("settings.stepsOf", { count: n }),
  );
  const minutes = number(WORK_MINUTES, "settings.minutes", MINUTES_CHOICES, (n) =>
    lengthOf(lang, n),
  );
  const tokens = number(WORK_TOKENS, "settings.tokens", TOKENS_CHOICES, (n) => tokensOf(lang, n));
  const shows: Record<string, () => void> = {
    [WORK_RULES]: showRules,
    [WORK_STEPS]: steps.show,
    [WORK_MINUTES]: minutes.show,
    [WORK_TOKENS]: tokens.show,
  };
  for (const show of Object.values(shows)) show();
  const off = settings.onChange((keys) => {
    for (const key of keys) shows[key]?.();
  });

  const written = row(WORK_RULES, "settings.rules", "settings.rulesHint", rules);
  written.classList.add("settings-work-rules");
  written.firstElementChild?.append(note);
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-work" },
    h("h3", {}, tr("settings.group")),
    h(
      "div",
      { class: "settings-group-rows" },
      written,
      row(WORK_STEPS, "settings.steps", "settings.stepsHint", steps.el),
      row(WORK_MINUTES, "settings.minutes", "settings.minutesHint", minutes.el),
      row(WORK_TOKENS, "settings.tokens", "settings.tokensHint", tokens.el),
    ),
  );
  return { el, dispose: off };
}
