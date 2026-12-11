// What the open destination offers: Mark as usual, which the rules then leave alone; Stop this process,
// which opens Ports' review of the stop (endue.ports.stop); and Stop this run, the runtime's
// desk.agents.stop, for a destination a local run owns. Traffic itself stops nothing, and a stop is
// offered only while the desk lists its command.
import { h, write } from "./dom.js";

const STOPS = ["endue.ports.stop", "desk.agents.stop"];
/** How long what cmd.list answered is believed. */
const FRESH_MS = 10_000;

/**
 * @param {{
 *   ctx: any,
 *   doc: Document,
 *   view: import("./view.js").View,
 *   rows: () => import("./view.js").Row[],
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   marked: import("./usual.js").Marked,
 *   setOf: (owner: import("@endue-ai/owners/types.js").Owner) => string,
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 * }} deps `rows` are the rows the stage shows now
 */
export function mountActions({ ctx, doc, view, rows, say, marked, setOf, clock }) {
  const { t } = say;
  const box = /** @type {HTMLElement} */ (doc.querySelector("#detail-actions"));
  const said = /** @type {HTMLElement} */ (doc.querySelector("#detail-said"));
  /** The stops the desk offers now. @type {Set<string>} */
  let offered = new Set();
  let asked = Number.NEGATIVE_INFINITY;
  let shown = "";

  /** Ask the desk which stops it has, now and then. */
  async function offers() {
    if (clock.now() - asked < FRESH_MS) return;
    asked = clock.now();
    const { commands = [] } = await ctx.bridge
      .call("cmd.list", { scope: { permission: "cmd:invoke", ids: STOPS } })
      .catch(() => ({}));
    const next = new Set(commands.map((/** @type {{ id: string }} */ one) => one.id));
    if ([...next].join() === [...offered].join()) return;
    offered = next;
    show();
  }

  const button = (/** @type {string} */ text, /** @type {() => unknown} */ act) => {
    const el = h(doc, "button", { type: "button", class: "desk-btn" }, text);
    el.addEventListener("click", () => void act());
    return el;
  };

  /** Say what came of a press. @param {string} text */
  const tell = (text) => {
    said.hidden = text === "";
    write(said, text);
  };

  /** Run a command of another app or of the desk, and say that it was handed over. */
  async function hand(/** @type {string} */ id, /** @type {object} */ args) {
    tell(id === "desk.agents.stop" ? t("stop.runAsked") : t("stop.asked"));
    try {
      await ctx.commands.run(id, args);
    } catch (error) {
      tell(t("stop.failed", { why: String(/** @type {Error} */ (error)?.message ?? error) }));
    }
  }

  function show() {
    const row = rows().find((one) => one.id === view.state.selected);
    const key = row ? `${row.id} ${[...offered].join()} ${row.processes.length}` : "";
    if (key === shown) return;
    shown = key;
    if (!row) return box.replaceChildren();
    const set = setOf(row.owner);
    const where = row.where && typeof row.where === "object" ? row.where : undefined;
    const network = where?.network?.number ? `AS${where.network.number}` : undefined;
    const value = network ?? row.address;
    const label = `${say.owner(row.owner)} · ${say.network(where) ?? row.address}`;
    const buttons = [];
    if (!marked.covers(set, [network, row.address]))
      buttons.push(button(t("usual.mark"), () => marked.mark({ set, value, label })));
    if (offered.has("endue.ports.stop"))
      for (const { pid, process, started } of row.processes)
        if (pid && started)
          buttons.push(
            button(t("stop.process", { name: `${process} (${pid})` }), () =>
              hand("endue.ports.stop", { pid, started }),
            ),
          );
    if (offered.has("desk.agents.stop") && row.owner.kind === "run" && row.owner.runId)
      buttons.push(
        button(t("stop.run"), () => hand("desk.agents.stop", { runId: row.owner.runId })),
      );
    box.replaceChildren(...buttons);
  }

  view.on(() => {
    if (view.state.selected === null) tell("");
    show();
    if (view.state.selected !== null) void offers();
  });
  marked.on(() => {
    shown = "";
    show();
  });

  return {
    restyle() {
      shown = "";
      show();
    },
  };
}
