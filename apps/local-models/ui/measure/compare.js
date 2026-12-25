// The records side by side: the same rows on screen, as a Markdown table and as CSV.
import { formatContext } from "../models.js";
import { speedsOf } from "./words.js";

/**
 * @typedef {import("./words.js").Words} Words
 * @typedef {ReturnType<typeof import("./records.js").rowsOf>} Rows
 * @typedef {{ head: string[], body: string[][] }} Table
 */

/** @param {Words} words @param {Rows} rows @returns {Table} */
export function tableOf({ t, bytes, speed, date }, rows) {
  const peak = (/** @type {Rows[number]["record"]} */ { outcome, memory: { peakBytes } }) => {
    const memory = peakBytes === null ? "—" : bytes(peakBytes);
    return outcome === "stopped" ? t("measure.row.stopped", { memory }) : memory;
  };
  return {
    head: [
      t("measure.column.model"),
      t("measure.column.quant"),
      t("measure.column.context"),
      t("measure.column.prompt"),
      t("measure.column.generation"),
      t("measure.column.peak"),
      t("measure.column.date"),
    ],
    body: rows.map(({ model, settings, record }) => [
      model.name,
      model.quant ?? "—",
      formatContext(settings.ctx),
      speed(speedsOf(record).prompt),
      speed(speedsOf(record).generation),
      peak(record),
      date(record.at),
    ]),
  };
}

/** @param {Table} table */
export function markdownOf({ head, body }) {
  const row = (/** @type {string[]} */ cells) =>
    `| ${cells.map((cell) => cell.replace(/\s+/g, " ").replaceAll("|", "\\|")).join(" | ")} |`;
  return `${[head, head.map(() => "---"), ...body].map(row).join("\n")}\n`;
}

/** As RFC 4180 has it. @param {Table} table */
export function csvOf({ head, body }) {
  const field = (/** @type {string} */ text) =>
    /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  return [head, ...body].map((cells) => `${cells.map(field).join(",")}\r\n`).join("");
}
