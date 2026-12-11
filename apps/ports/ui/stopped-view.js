// "Stopped": every stop the app recorded, the newest first, with who asked, gently or forced, and how
// it ended. Command lines are only ever the masked ones the table gave.
import { h } from "./dom.js";

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "stops">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 * }} deps
 */
export function mountStopped({ doc, app, say }) {
  const { t } = say;
  const list = /** @type {HTMLElement} */ (doc.querySelector("#stopped ul"));
  const empty = /** @type {HTMLElement} */ (doc.querySelector("#stopped .desk-empty"));

  /** @param {ReturnType<typeof app.stops.records>[number]} record */
  function rowOf(record) {
    const format = new Intl.DateTimeFormat(say.language(), {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const what = record.processes.map(({ name, pid, ports = [] }) =>
      ports.length
        ? t("stopped.process", { name, pid, ports: ports.join(", ") })
        : `${name} (${pid})`,
    );
    const outcome = record.reason
      ? app.stops.sentence(record.reason, record.processes[0])
      : t(`stopped.outcome.${record.outcome}`);
    const by = t("stopped.by", {
      asker: say.asker(record.asker),
      way: t(`stopped.way.${record.way}`),
    });
    const commands = record.processes.flatMap(({ command }) => (command ? [command] : []));
    return h(
      doc,
      "li",
      { class: "desk-list-row" },
      h(
        doc,
        "div",
        { class: "desk-list-text" },
        h(doc, "p", { class: "desk-list-title" }, say.list(what)),
        h(doc, "p", { class: "desk-list-desc" }, `${by} ${outcome}`),
        ...commands.map((command) => h(doc, "code", {}, command)),
      ),
      h(doc, "span", { class: "desk-list-meta" }, format.format(Date.parse(record.at))),
    );
  }

  return {
    show() {
      const records = app.stops.records();
      empty.hidden = records.length > 0;
      list.replaceChildren(...records.map(rowOf));
    },
  };
}
