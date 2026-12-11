// The stop review: what will get the signal, what is refused and why, then what came of it, with
// Force stop and the direct signal only as their own presses. One filled button at a time.
import { h } from "./dom.js";

/** @typedef {NonNullable<ReturnType<typeof import("./stops.js").createStops>["review"]>} Review */

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "state" | "stops">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 * }} deps
 */
export function mountStop({ doc, app, say }) {
  const { t } = say;
  const { stops, state } = app;
  const dialog = /** @type {HTMLDialogElement} */ (doc.querySelector("#stop"));
  const opener = /** @type {HTMLElement} */ (doc.querySelector("#stop-open"));

  opener.addEventListener("click", () => {
    const row = state.rows.find(({ id }) => id === state.selected);
    if (row?.pid && row.started) void stops.open([{ pid: row.pid, started: row.started }]);
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    stops.cancel();
  });

  /** A button; `filled` is the one action the review leads to. */
  const button = (/** @type {string} */ words, /** @type {() => void} */ press, filled = false) => {
    const el = h(
      doc,
      "button",
      { type: "button", class: `desk-btn${filled ? " desk-btn-danger" : ""}` },
      words,
    );
    el.addEventListener("click", press);
    return el;
  };

  /** What one process is: its owner, ports and memory, and how it is asked to end. */
  function entryOf(/** @type {Review["entries"][number]} */ entry, /** @type {Review} */ review) {
    const ports = entry.ports.length
      ? t("stop.ports", { ports: entry.ports.join(", ") })
      : t("stop.noPorts");
    const facts = t("stop.entry", {
      owner: say.owner(entry.owner),
      ports,
      memory: say.memory(entry.memory),
    });
    const after = review.phase === "after" && entry.via;
    const status = !after
      ? undefined
      : review.running.includes(entry)
        ? t("stop.running")
        : t("stop.ended");
    return h(
      doc,
      "li",
      { class: "desk-list-row" },
      h(
        doc,
        "div",
        { class: "desk-list-text" },
        h(doc, "p", { class: "desk-list-title" }, `${entry.name} (${entry.pid})`),
        h(doc, "p", { class: "desk-list-desc" }, facts),
        ...(entry.way === "signal"
          ? []
          : [h(doc, "p", { class: "desk-list-desc" }, t("stop.through"))]),
      ),
      ...(status ? [h(doc, "span", { class: "desk-list-meta" }, status)] : []),
    );
  }

  /** The sentences under the list: refusals, what changed, what joined, and the ports after. */
  function notesOf(/** @type {Review} */ review) {
    const said = [
      ...review.refused.map((one) => stops.sentence(one.reason, one)),
      ...review.skipped.map((one) => stops.sentence(one.reason, one)),
      ...review.joined.map(({ name, pid }) => t("stop.joined", { name, pid })),
      ...(review.trouble ? [t("stop.trouble")] : []),
    ];
    if (review.phase === "review")
      said.push(
        review.free.length ? t("stop.free", { ports: review.free.join(", ") }) : t("stop.freeNone"),
      );
    for (const port of review.ports?.free ?? []) said.push(t("stop.portFree", { port }));
    for (const { port, pid, process } of review.ports?.held ?? [])
      said.push(
        pid === null
          ? t("stop.portHeldOther", { port })
          : t("stop.portHeld", { port, pid, process: process ?? "" }),
      );
    return said.map((text) => h(doc, "p", {}, text));
  }

  /** Start again, for each stopped process the review was opened for. */
  function againOf(/** @type {Review} */ review) {
    return review.stopped.flatMap(({ pid }) => {
      const again = stops.again(pid);
      if (!again) return [];
      const lead = t("stop.againLead", { folder: again.folder ?? "~" });
      const start = button(t("stop.again"), () => void stops.startAgain(pid));
      return [
        h(
          doc,
          "div",
          { class: "again" },
          h(doc, "p", {}, lead),
          h(doc, "pre", {}, again.line),
          start,
        ),
      ];
    });
  }

  function titleOf(/** @type {Review} */ review) {
    const { phase, entries, running } = review;
    if (phase === "refused") return t("stop.refusedTitle");
    if (phase === "stopping" || phase === "waiting") return t("stop.stopping");
    if (phase === "after") return running.length ? t("stop.partly") : t("stop.done");
    const [one] = entries;
    return entries.length === 1 && one
      ? t("stop.title", { name: one.name })
      : t("stop.titleMany", { count: entries.length });
  }

  function leadOf(/** @type {Review} */ review) {
    const seconds = stops.grace();
    if (review.phase === "waiting") return t("stop.waiting");
    if (review.phase === "after" && review.force) return t("stop.forceLead");
    if (review.phase === "after" && review.direct) return t("stop.directLead");
    if (review.phase !== "review") return "";
    const lead = t("stop.lead", { seconds });
    return review.asker === "person"
      ? lead
      : `${t("stop.agent", { agent: say.asker(review.asker) })} ${lead}`;
  }

  function actionsOf(/** @type {Review} */ review) {
    if (review.phase === "review")
      return [
        button(t("stop.cancel"), () => stops.cancel()),
        button(t("stop.confirm"), () => void stops.confirm(), true),
      ];
    const close = button(t("stop.close"), () => stops.cancel());
    if (review.phase !== "after") return [close];
    return [
      close,
      ...(review.direct ? [button(t("stop.direct"), () => void stops.direct())] : []),
      ...(review.force ? [button(t("stop.force"), () => void stops.force(), true)] : []),
    ];
  }

  function treeOf(/** @type {Review} */ review) {
    if (review.phase !== "review" || review.family === 0) return [];
    const box = /** @type {HTMLInputElement} */ (
      h(doc, "input", { type: "checkbox", class: "desk-check" })
    );
    box.checked = review.tree;
    box.addEventListener("change", () => stops.tree(box.checked));
    return [h(doc, "label", { class: "family" }, box, t("stop.tree", { count: review.family }))];
  }

  return {
    /** Show the review as it stands, or close it. */
    show() {
      const review = stops.review;
      if (!review) {
        if (dialog.open) dialog.close?.();
        dialog.removeAttribute("open");
        return;
      }
      const inside = dialog.contains(doc.activeElement);
      const lead = leadOf(review);
      const busy = review.phase === "stopping" || review.phase === "waiting";
      dialog.replaceChildren(
        h(doc, "h2", { id: "stop-title" }, titleOf(review)),
        ...(busy ? [h(doc, "span", { class: "desk-spinner", "aria-hidden": "true" })] : []),
        ...(lead ? [h(doc, "p", { class: "lead" }, lead)] : []),
        ...treeOf(review),
        h(doc, "ul", { class: "desk-list" }, ...review.entries.map((one) => entryOf(one, review))),
        h(doc, "div", { class: "notes", role: "status" }, ...notesOf(review)),
        ...againOf(review),
        h(doc, "div", { class: "actions" }, ...actionsOf(review)),
      );
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
      }
      if (inside || doc.activeElement === doc.body)
        /** @type {HTMLElement | null} */ (
          dialog.querySelector(".actions button:last-child")
        )?.focus();
    },
  };
}
