// A destination's detail: its processes and ports, its journal of the last day as a sparkline per
// owner, the caveat that the place is the database's answer, and "What is this?", which shows what it
// would send and sends it only on the person's yes.

import { showStatus } from "@endue-ai/ui";
import { h, write } from "./dom.js";
import { payloadOf } from "./explain.js";
import { MINUTE, placeOf } from "./journal-lines.js";

const DAY = 24 * 60 * MINUTE;
const [WIDE, TALL] = [240, 28];
const SVG = "http://www.w3.org/2000/svg";

/** @typedef {import("@endue-ai/ui").Status} Status */

/**
 * @param {{
 *   doc: Document,
 *   view: import("./view.js").View,
 *   app: Pick<ReturnType<typeof import("./app.js").createTraffic>, "lines">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 *   built: () => number | undefined,
 *   explainer: ReturnType<typeof import("./explain.js").createExplainer>,
 * }} deps `built` is when the database of places was built
 */
export function mountDetail({ doc, view, app, say, clock, built, explainer }) {
  const { t } = say;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const panel = find("#detail");
  /** @type {import("./view.js").Row | null} */
  let row = null;
  /** What "What is this?" is at: nothing, the four values shown, asking, or an answer. */
  let ask = /** @type {{ step: "none" | "review" | "asking" | "said", said?: Status }} */ ({
    step: "none",
  });

  /** The journal of the day at this address, a line per owner. */
  function sparks(/** @type {import("./view.js").Row} */ one) {
    const now = clock.now();
    /** @type {Map<string, { owner: any, minutes: Map<number, number> }>} */
    const owners = new Map();
    for (const line of app.lines(now - DAY, now + MINUTE)) {
      if (line.address !== one.address) continue;
      const key = placeOf(line.owner, "");
      const entry = owners.get(key) ?? { owner: line.owner, minutes: new Map() };
      const at = Date.parse(line.minute);
      entry.minutes.set(
        at,
        (entry.minutes.get(at) ?? 0) + (line.bytesIn ?? 0) + (line.bytesOut ?? 0),
      );
      owners.set(key, entry);
    }
    return [...owners.values()].map(({ owner, minutes }) => {
      const most = Math.max(1, ...minutes.values());
      const points = [...minutes]
        .sort(([a], [b]) => a - b)
        .map(
          ([at, bytes]) =>
            `${(((at - (now - DAY)) / DAY) * WIDE).toFixed(1)},${(TALL - (bytes / most) * (TALL - 2)).toFixed(1)}`,
        );
      // icon: own: an owner's traffic over the day.
      const svg = doc.createElementNS(SVG, "svg");
      svg.setAttribute("viewBox", `0 0 ${WIDE} ${TALL}`);
      svg.setAttribute("class", "traffic-spark");
      svg.setAttribute("data-colour", String(one.colour % 8));
      svg.setAttribute("aria-hidden", "true");
      const line = doc.createElementNS(SVG, "polyline");
      line.setAttribute("points", points.join(" "));
      svg.append(line);
      const total = [...minutes.values()].reduce((sum, bytes) => sum + bytes, 0);
      const said = t("spark", { owner: say.owner(owner), total: say.bytes(total) });
      return h(
        doc,
        "li",
        {},
        h(doc, "span", { class: "desk-muted" }, `${say.letters(owner)} · ${said}`),
        svg,
      );
    });
  }

  function show() {
    panel.hidden = row === null;
    if (!row) return;
    const one = row;
    const where = one.where && typeof one.where === "object" ? one.where : undefined;
    write(find("#detail-title"), one.name ?? one.address);
    const live = view.state.at === null;
    const facts = [
      [t("detail.owner"), `${say.letters(one.owner)} · ${say.owner(one.owner)}`],
      [t("detail.place"), say.place(one.where)],
      [t("detail.network"), say.network(one.where) ?? t("detail.unknown")],
      [
        t("detail.processes"),
        !live
          ? t("detail.notKept")
          : one.processes.length > 0
            ? one.processes
                .map(({ pid, process }) => (pid ? `${process} (${pid})` : process))
                .join(", ")
            : t("detail.unknown"),
      ],
      [t("detail.ports"), one.ports.join(", ")],
    ];
    find("#detail-facts").replaceChildren(
      ...facts.flatMap(([term, value]) => [h(doc, "dt", {}, term), h(doc, "dd", {}, value)]),
    );
    find("#detail-sparks").replaceChildren(...sparks(one));
    const date = built();
    write(
      find("#detail-caveat"),
      where?.country && date !== undefined
        ? t("caveat", { date: say.day(date) })
        : t("caveat.none"),
    );
    const payload = payloadOf(one);
    find("#explain-review").hidden = ask.step !== "review" && ask.step !== "asking";
    find("#explain-values").replaceChildren(
      ...[
        [t("explain.program"), payload.program ?? t("detail.unknown")],
        [t("explain.owner"), t(`owner.${payload.owner}`)],
        [t("explain.network"), payload.network ?? t("detail.unknown")],
        [
          t("explain.country"),
          payload.country ? say.country(payload.country) : t("detail.unknown"),
        ],
      ].flatMap(([term, value]) => [h(doc, "dt", {}, term), h(doc, "dd", {}, value)]),
    );
    /** @type {HTMLButtonElement} */ (find("#explain-send")).disabled = ask.step === "asking";
    const answer = find("#explain-answer");
    answer.hidden = ask.step !== "said" && ask.step !== "asking";
    showStatus(answer, ask.step === "asking" ? t("explain.asking") : (ask.said ?? ""));
  }

  find("#detail-close").addEventListener("click", () => {
    row = null;
    view.set({ selected: null });
  });
  find("#explain").addEventListener("click", () => {
    ask = { step: "review" };
    show();
  });
  const close = () => {
    ask = { step: "none" };
    show();
  };
  find("#explain-cancel").addEventListener("click", close);
  find("#explain-send").addEventListener("click", async () => {
    if (!row || ask.step === "asking") return;
    const asked = row;
    ask = { step: "asking" };
    show();
    /** @type {Status} */
    const said = await explainer
      .explain(payloadOf(asked), say.language(), t("explain.reason"))
      .catch((error) => ({ text: t("explain.none"), error, tone: "warning", dismiss: close }));
    if (row?.id !== asked.id) return;
    ask = { step: "said", said };
    show();
  });

  return {
    /** Open a row's detail. @param {import("./view.js").Row} one */
    open(one) {
      if (row?.id !== one.id) ask = { step: "none" };
      row = one;
      view.open(one);
      show();
    },
    /** The rows now: the one open is kept up to date, and closed when it is gone. @param {import("./view.js").Row[]} rows */
    show(rows) {
      if (row) row = rows.find((one) => one.id === row?.id) ?? row;
      if (view.state.selected === null) row = null;
      show();
    },
    restyle: show,
  };
}
