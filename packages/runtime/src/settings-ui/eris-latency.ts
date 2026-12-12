/**
 * Settings › Eris voice › Response time (ADR 0611): how long after the person's last word her
 * first sound came, over the spoken turns Eris keeps on this computer (`eris/latency.ts`): the last run
 * and the median, for her short ack and for her answer. A time a voice could only give from when it
 * was handed the line reads as about. It shows; nothing here changes.
 */
import { type LatencyRun, latencyRuns, summaryOf } from "../eris/latency";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** The group, filled once the runs are read. */
export function erisLatency(
  language: SettingsLanguage,
  runs: () => Promise<LatencyRun[]> = latencyRuns,
): HTMLElement {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const values = {
    ack: h("output", { "data-key": "eris-latency-ack" }, "–"),
    answer: h("output", { "data-key": "eris-latency-answer" }, "–"),
  };
  const row = (key: "ack" | "answer", title: SettingsCopy) =>
    h(
      "div",
      { class: "settings-row", "data-setting": `eris-latency-${key}` },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title))),
      values[key],
    );
  const hint = h("p", { class: "settings-footnote" }, tr("erisLatencyNone"));
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-latency" },
    h("h3", {}, tr("erisLatency")),
    h("div", { class: "settings-group-rows" }, [
      row("ack", "erisLatencyAck"),
      row("answer", "erisLatencyAnswer"),
    ]),
    hint,
  );
  const ms = (n: number | undefined, about = false) =>
    n === undefined
      ? "–"
      : tr(about ? "erisLatencyAbout" : "erisLatencyMs").replace("{n}", String(n));
  const show = (runs: LatencyRun[]) => {
    const summary = summaryOf(runs);
    if (!summary.runs) return;
    hint.textContent = tr("erisLatencyHint").replace("{n}", String(summary.runs));
    const about = summary.last?.approximate === true;
    for (const key of ["ack", "answer"] as const)
      values[key].textContent = tr("erisLatencyValue")
        .replace("{last}", ms(summary.last?.[key], about))
        .replace("{median}", ms(summary[key]));
  };
  void runs().then(show, () => {});
  return el;
}
