// Measurements, in My models: every record as a table, the finished ones as a chart, and both copies.
import { copyText, fill, h, icon } from "../dom.js";
import { createTip } from "../live/tip.js";
import { createChart } from "./chart.js";
import { csvOf, markdownOf, tableOf } from "./compare.js";
import { rowsOf } from "./records.js";
import { speedsOf } from "./words.js";

/** @param {import("./panel.js").App} app */
export function measurementsView(app) {
  const { S, measure } = app;
  const { words } = measure;
  const { t } = words;
  const el = h("div.lm-page-body.lm-measurements");
  const chart = createChart({ tip: createTip() });

  /** @param {string} text */
  const copy = async (text) =>
    (await copyText(text))
      ? app.toast(t("measure.copied"), "success")
      : app.toast(t("measure.copyFailed"), "error");

  function draw() {
    const rows = rowsOf(S.get().measurements);
    if (!rows.length) {
      fill(
        el,
        h(
          "div.desk-card.lm-lib-empty",
          null,
          h("div.lm-empty-mark", null, icon("gauge", "", 20)),
          h("h2.lm-card-title", null, t("measure.none")),
          h("p.lm-muted", null, t("measure.noneHint")),
        ),
      );
      return;
    }
    const table = tableOf(words, rows);
    const copyButton = (/** @type {string} */ label, /** @type {() => string} */ text) =>
      h(
        "button.desk-btn.desk-btn-quiet",
        { type: "button", onClick: () => void copy(text()) },
        icon("copy"),
        label,
      );
    const points = rows.flatMap(({ model, record }, i) => {
      const [speed, memory] = [speedsOf(record).generation, record.memory.peakBytes];
      const [name = "", , , , generation = "", peak = ""] = table.body[i] ?? [];
      return record.outcome === "done" && speed !== null && memory !== null
        ? [{ name: model.name, speed, memory, cells: [name, generation, peak] }]
        : [];
    });
    const [model = "", , , , generation = "", peak = ""] = table.head;
    fill(
      el,
      points.length
        ? h(
            "figure.desk-card.lm-chart-card",
            null,
            h("figcaption.lm-card-title", null, t("measure.chart")),
            chart.el,
          )
        : null,
      h(
        "div.lm-measurements-bar",
        null,
        copyButton(t("measure.copyMarkdown"), () => markdownOf(table)),
        copyButton(t("measure.copyCsv"), () => csvOf(table)),
      ),
      h(
        "div.desk-card.lm-server-card.lm-table-scroll",
        null,
        h(
          "table.desk-table.lm-model-table.lm-measurement-table",
          null,
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              table.head.map((text) => h("th", null, text)),
            ),
          ),
          h(
            "tbody",
            null,
            table.body.map((cells) =>
              h(
                "tr",
                null,
                cells.map((text) => h("td", null, text)),
              ),
            ),
          ),
        ),
      ),
    );
    if (points.length)
      chart.show({
        points,
        head: [model, generation, peak],
        label: t("measure.chart"),
        x: t("measure.chart.x"),
        y: t("measure.chart.y"),
      });
  }

  S.on(["measurements"], draw);
  draw();
  return { el };
}
