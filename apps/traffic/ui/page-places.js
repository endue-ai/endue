// The page's part about places: the sentence that offers a database when there is none, the credit and
// the date of the files in use wherever places show, a word when one is old, the review a download
// starts from, and the files in use at the foot of the window, each with Remove.

import { caught, showStatus } from "@endue-ai/ui";
import { h, write } from "./dom.js";
import { addressOf, SOURCES } from "./download.js";
import { KINDS } from "./places-files.js";

/** A database older than this says so. */
export const STALE_MS = 90 * 24 * 3_600_000;
/** What a refusal is said as; any other code is a failure. */
const CODES = [
  "unreadable",
  "noMetadata",
  "metadata",
  "recordSize",
  "cut",
  "damaged",
  "empty",
  "lost",
];

/**
 * @param {{
 *   doc: Document,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   files: ReturnType<typeof import("./places-files.js").createPlaceFiles>,
 *   download: ReturnType<typeof import("./download.js").createDownload>,
 *   clock: { now(): number },
 * }} deps
 */
export function mountPlaces({ doc, say, files, download, clock }) {
  const { t } = say;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));

  /** The files in use, each once, places first. */
  const inUse = () => [
    ...new Map(
      KINDS.flatMap((kind) => {
        const used = files.state.using[kind];
        return used ? [[used.path, used]] : [];
      }),
    ).values(),
  ];

  const holdsText = (/** @type {import("./places-files.js").Used} */ used) =>
    say.list(used.holds.map((kind) => t(`db.holds.${kind}`)));
  const creditText = (/** @type {import("./places-files.js").Used} */ used) =>
    used.attribution ?? t("credit.yours", { description: used.description || used.type });

  /** The sentence beside the destinations: their places are approximate, from what and when. */
  function credit() {
    const used = inUse();
    const said = used.map((one) =>
      t("credit", { what: holdsText(one), date: say.day(one.built), credit: creditText(one) }),
    );
    find("#credit").hidden = said.length === 0;
    write(find("#credit"), said.join(" "));
    find("#unplaced").hidden = files.state.using.places !== undefined;
  }

  /** A word when a file in use is older than 90 days, with the way to a newer one. */
  function stale() {
    const old = inUse().find((one) => clock.now() - one.built > STALE_MS);
    find("#stale").hidden = !old;
    if (!old) return;
    write(find("#stale p"), t("db.stale", { what: holdsText(old), date: say.day(old.built) }));
    const button = find("#stale button");
    write(button, old.source ? t("db.newer") : t("db.chooseNewer"));
    button.dataset.source = old.source ?? "";
  }

  /** The files in use at the foot of the window. */
  function about() {
    const rows = inUse().map((used) => {
      const remove = h(
        doc,
        "button",
        { type: "button", class: "desk-btn desk-btn-quiet" },
        t("db.remove"),
      );
      remove.setAttribute("aria-label", t("db.removeNamed", { name: used.type }));
      remove.addEventListener("click", () => void files.remove(used.path));
      return h(
        doc,
        "li",
        { class: "desk-list-row" },
        h(
          doc,
          "div",
          { class: "desk-list-text" },
          h(doc, "div", { class: "desk-list-title" }, used.type),
          h(
            doc,
            "div",
            { class: "desk-list-desc" },
            t("db.file", { what: holdsText(used), date: say.day(used.built) }),
          ),
          h(doc, "div", { class: "desk-list-desc" }, creditText(used)),
        ),
        h(doc, "div", { class: "desk-list-meta" }, remove),
      );
    });
    find("#files").replaceChildren(...rows);
    find("#files").hidden = rows.length === 0;
    const { busy, problem } = files.state;
    const said = busy ? t("db.busy") : rows.length === 0 ? t("db.empty") : "";
    const failed = problem && {
      ...(CODES.includes(problem.code)
        ? { text: t(`db.refused.${problem.code}`) }
        : caught(problem.error, t("db.refused.failed"))),
      dismiss: files.settle,
    };
    find("#db-state").hidden = said === "" && !failed;
    showStatus(find("#db-state"), failed ?? said);
    /** @type {HTMLButtonElement} */ for (const button of doc.querySelectorAll("[data-act]"))
      button.disabled = busy;
  }

  /** The review: what each download is, before anything is fetched. */
  function review() {
    const { open, phase, offered, source, error } = download.state;
    const panel = find("#review");
    panel.hidden = !open;
    if (!open) return;
    const shown = SOURCES.filter((one) => offered === null || one.id === offered);
    const key = shown.map((one) => one.id).join() + say.language();
    if (panel.dataset.key !== key) {
      panel.dataset.key = key;
      find("#offers").replaceChildren(...shown.map(offer));
    }
    const busy = phase === "asking" || phase === "fetching";
    /** @type {HTMLButtonElement} */ for (const button of panel.querySelectorAll("[data-source]"))
      button.disabled = busy;
    const name = SOURCES.find((one) => one.id === source)?.name ?? "";
    const hosts = say.list(SOURCES.find((one) => one.id === source)?.hosts ?? []);
    const state = find("#review-state");
    state.hidden = !phase || phase === "review";
    showStatus(state, stage(phase, { name, hosts, error }));
  }

  /**
   * How far the download is, or why it stopped.
   * @param {import("./download.js").Phase | null} phase
   * @param {{ name: string, hosts: string, error: unknown }} it
   * @returns {import("@endue-ai/ui").Status}
   */
  function stage(phase, { name, hosts, error }) {
    if (!phase || phase === "review") return "";
    const dismiss = () => download.review(download.state.offered ?? undefined);
    if (phase === "failed")
      return { ...caught(error, t("review.failed")), also: t("review.failed.also"), dismiss };
    const text = t(`review.${phase}`, { name, hosts });
    if (phase === "refused") return { text, tone: "attention", icon: "lock", dismiss };
    if (phase === "asking") return text;
    const spinner = h(doc, "span", { class: "desk-spinner", "aria-hidden": "true" });
    return h(doc, "span", { class: "fetching" }, spinner, text);
  }

  /** One source as the review shows it. @param {typeof SOURCES[number]} one */
  function offer(one) {
    const fact = (/** @type {string} */ id, /** @type {string} */ value) => [
      h(doc, "dt", {}, t(id)),
      h(doc, "dd", {}, value),
    ];
    const button = h(
      doc,
      "button",
      { type: "button", class: "desk-btn desk-btn-primary", "data-source": one.id },
      t("review.download"),
    );
    button.setAttribute("aria-label", t("review.downloadNamed", { name: one.name }));
    button.addEventListener("click", () => void download.start(one.id));
    return h(
      doc,
      "li",
      { "data-id": one.id },
      h(doc, "p", { class: "offer-name" }, one.name),
      h(
        doc,
        "dl",
        {},
        ...fact("review.holds", t(`review.detail.${one.detail}`)),
        ...fact("review.address", addressOf(one, clock.now())),
        ...fact("review.size", t("review.about", { size: say.bytes(one.size) })),
        ...fact("review.licence", one.licence),
        ...fact("review.attribution", one.attribution),
      ),
      button,
    );
  }

  function show() {
    credit();
    stale();
    about();
    review();
  }

  for (const button of doc.querySelectorAll("[data-act]"))
    button.addEventListener("click", () => {
      const act = /** @type {HTMLElement} */ (button).dataset.act;
      if (act === "choose") void files.choose(t("db.dialog"));
      else download.review();
    });
  find("#stale button").addEventListener("click", (event) => {
    const source = /** @type {HTMLElement} */ (event.currentTarget).dataset.source;
    if (source) download.review(source);
    else void files.choose(t("db.dialog"));
  });
  find("#review-cancel").addEventListener("click", () => download.cancel());
  find("#review").addEventListener("keydown", (event) => {
    if (event.key === "Escape") download.cancel();
  });
  files.on(show);
  download.on(show);
  show();
  return {
    show,
    restyle() {
      find("#review").dataset.key = "";
      show();
    },
  };
}
