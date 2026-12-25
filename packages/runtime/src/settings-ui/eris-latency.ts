/**
 * Settings › Eris voice › Response time (ADR 0611): how long after the person's last word her
 * first sound came, over the spoken turns Eris keeps on this computer (`eris/latency.ts`): the last run
 * and the median, for her short ack and for her answer, and where the time to her answer went: the
 * median of each of its parts. A time a voice could only give from when it was handed the line
 * reads as about. How often the recogniser's final words changed the words that stood shows too
 * (ADR 0878). It shows; nothing here changes.
 */
import { type LatencyRun, latencyRuns, SEGMENTS, type Segment, summaryOf } from "../eris/latency";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** Each part's name, with `{t}` for its time. */
const PART: Record<Segment, SettingsCopy> = {
  pause: "erisLatencyPause",
  words: "erisLatencyWords",
  commands: "erisLatencyCommands",
  brain: "erisLatencyBrain",
  sentence: "erisLatencySentence",
  voice: "erisLatencyVoice",
};

/**
 * `out` says `text`, whose parts between " · " each wrap as one, with the dot after them: a time
 * never leaves its word and no line starts with a dot on a narrow window. The text stays the same.
 */
function said(out: HTMLElement, text: string): void {
  const items = text.split(" · ");
  out.replaceChildren(
    ...items.flatMap((item, i) =>
      i === items.length - 1 ? [h("span", {}, item)] : [h("span", {}, `${item} ·`), " "],
    ),
  );
}

/** The group, filled once the runs are read. */
export function erisLatency(
  language: SettingsLanguage,
  runs: () => Promise<LatencyRun[]> = latencyRuns,
): HTMLElement {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const values = {
    ack: h("output", { "data-key": "eris-latency-ack" }, "–"),
    answer: h("output", { "data-key": "eris-latency-answer" }, "–"),
    stages: h("output", { "data-key": "eris-latency-stages" }, "–"),
    finals: h("output", { "data-key": "eris-latency-finals" }, "–"),
  };
  const row = (key: keyof typeof values, title: SettingsCopy) =>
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
      row("stages", "erisLatencyStages"),
      row("finals", "erisLatencyFinals"),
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
      said(
        values[key],
        tr("erisLatencyValue")
          .replace("{last}", ms(summary.last?.[key], about))
          .replace("{median}", ms(summary[key])),
      );
    const parts = SEGMENTS.flatMap((segment) => {
      const n = summary.segments[segment];
      return n === undefined ? [] : [tr(PART[segment]).replace("{t}", ms(n))];
    });
    if (parts.length) said(values.stages, parts.join(" · "));
    const { lines, changed } = summary.finals;
    if (lines)
      values.finals.textContent = tr("erisLatencyFinalsValue")
        .replace("{changed}", String(changed))
        .replace("{n}", String(lines));
  };
  void runs().then(show, () => {});
  return el;
}
