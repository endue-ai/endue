/**
 * Settings › Eris voice › How Eris is doing (ADR 0666): each measure over the last 7 and 30 days,
 * its target and a sentence saying whether the last 7 days met it, read from
 * `desk.eris.metrics.read`; the switch that turns counting on and off (`desk.eris.metrics`); and
 * Erase counts, which asks once more before it runs `desk.eris.metrics.erase`. Only the person
 * changes these.
 */
import type { Language } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { type MetricsKey, metricsText } from "../metrics/copy";
import { countingOn, METRICS_SETTING } from "../metrics/count";
import { ERASE, type MetricsRead, READ } from "../metrics/mount";
import type { Reading, ReportRow } from "../metrics/report";
import type { Settings } from "../settings";
import { h } from "../shell/dom";

/** A measure's value as people read it. */
export function valueText(lang: Language, kind: ReportRow["kind"], value: number | undefined) {
  if (value === undefined) return metricsText(lang, "empty");
  const n = (v: number, digits: number) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v);
  if (kind === "share") return metricsText(lang, "share", { n: n(value * 100, 0) });
  if (kind === "percentile") return metricsText(lang, "seconds", { n: n(value / 1000, 1) });
  return metricsText(lang, kind === "perWeek" ? "perWeek" : "perDay", { n: n(value, 1) });
}

const targetText = (lang: Language, row: ReportRow): string => {
  const at = row.most ?? row.least;
  if (at === undefined) return "";
  const value = valueText(lang, row.kind, at);
  return metricsText(lang, row.most !== undefined ? "atMost" : "atLeast", { value });
};

const verdictText = (lang: Language, week: Reading): string =>
  metricsText(lang, `verdict.${week.verdict}` as MetricsKey);

/** The group, and what stops it following changes made elsewhere. */
export function mountMetricsSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  commands: Pick<Commands, "has" | "run">,
  lang: Language,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: MetricsKey) => metricsText(lang, key);
  const on = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    "aria-label": tr("on"),
    "data-key": "eris-metrics",
    onChange: () => settings.set(METRICS_SETTING, on.checked),
  });
  on.checked = countingOn(settings);
  let sure = false;
  const erase = h(
    "button",
    {
      class: "btn btn-xs btn-outline",
      type: "button",
      "data-key": "eris-metrics-erase",
      onClick: () => {
        if (!sure) {
          sure = true;
          erase.textContent = tr("eraseSure");
          return;
        }
        sure = false;
        erase.textContent = tr("erase");
        if (commands.has(ERASE)) void commands.run(ERASE).then(show, () => {});
      },
    },
    tr("erase"),
  );
  const head = h(
    "div",
    { class: "settings-row", "data-setting": METRICS_SETTING },
    h("div", { class: "settings-row-label" }, h("span", {}, tr("on")), h("p", {}, tr("onHint"))),
    h("div", { class: "settings-declared-control" }, erase, on),
  );
  const box = h("div", { class: "settings-group-rows" }, head);

  const rowOf = (row: ReportRow) => {
    const name = `measure.${row.id}` as MetricsKey;
    const hint = `measure.${row.id}Hint` as MetricsKey;
    return h(
      "div",
      { class: "settings-row", "data-measure": row.id, "data-verdict": row.week.verdict },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, tr(name)),
        h("p", {}, `${tr(hint)} ${targetText(lang, row)}`),
        h("p", { "data-role": "verdict" }, verdictText(lang, row.week)),
      ),
      h(
        "div",
        { class: "settings-declared-control", "data-role": "values" },
        metricsText(lang, "windows", {
          week: valueText(lang, row.kind, row.week.value),
          month: valueText(lang, row.kind, row.month.value),
        }),
      ),
    );
  };

  let shown = 0;
  async function show(): Promise<void> {
    const mine = ++shown;
    on.checked = countingOn(settings);
    const read = commands.has(READ)
      ? ((await commands.run(READ).catch(() => null)) as MetricsRead | null)
      : null;
    if (mine !== shown) return;
    const measures = read?.rows ?? [];
    const off = countingOn(settings)
      ? []
      : [h("p", { class: "settings-row", "data-role": "off" }, tr("off"))];
    box.replaceChildren(head, ...off, ...measures.map(rowOf));
  }
  void show();
  const offChange = settings.onChange((keys) => {
    if (keys.includes(METRICS_SETTING)) void show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-metrics" },
    h("h3", {}, tr("group")),
    box,
  );
  return { el, dispose: offChange };
}
