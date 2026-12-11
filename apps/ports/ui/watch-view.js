// The watches: each with its switch, those the person added with Remove, and beside them how often
// Ports looks out of sight, that it looks only while its page is loaded, and since when it did not.
import { h, write } from "./dom.js";

/**
 * @param {{
 *   doc: Document,
 *   app: Pick<ReturnType<typeof import("./app.js").createPorts>, "watches" | "watching">,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 * }} deps
 */
export function mountWatches({ doc, app, say }) {
  const { t } = say;
  const { watches, watching } = app;
  const section = /** @type {HTMLElement} */ (doc.querySelector("#watches"));
  const list = /** @type {HTMLElement} */ (section.querySelector("ul"));
  const [note, gap] = /** @type {HTMLElement[]} */ ([...section.querySelectorAll("p")]);

  /** A watch in words. @param {import("./watches.js").Watch} one */
  function name(one) {
    if (one.kind === "network") return t("watch.network");
    if (one.kind === "port") return t("watch.port", { port: one.port ?? "" });
    if (one.kind === "project") return t("watch.project", { project: one.project ?? "" });
    return one.minutes !== undefined
      ? t("watch.age", { count: one.minutes })
      : t("watch.memory", { megabytes: one.megabytes ?? "" });
  }

  /** @param {import("./watches.js").Watch} one */
  function rowOf(one) {
    const box = /** @type {HTMLInputElement} */ (
      h(doc, "input", { type: "checkbox", class: "desk-check", role: "switch" })
    );
    box.checked = one.on;
    box.addEventListener("change", () => void watches.turn(one.id, box.checked));
    const offered = ["network", "left-age", "left-memory"].includes(one.id);
    const remove = offered
      ? undefined
      : h(
          doc,
          "button",
          { type: "button", class: "desk-btn desk-btn-quiet", "data-remove": one.id },
          t("watch.remove"),
        );
    remove?.addEventListener("click", () => void watches.remove(one.id));
    return h(
      doc,
      "li",
      { class: "desk-list-row" },
      h(doc, "label", { class: "desk-list-text" }, box, ` ${name(one)}`),
      remove,
    );
  }

  return {
    show() {
      const focused = doc.activeElement;
      const at = [...list.querySelectorAll("input, button")].indexOf(
        /** @type {Element} */ (focused),
      );
      write(note, t("watches.note", { seconds: watching.seconds() }));
      const since = watching.gap();
      gap.hidden = !since;
      if (since) {
        const time = new Intl.DateTimeFormat(say.language(), {
          dateStyle: "medium",
          timeStyle: "short",
        });
        write(gap, t("watches.gap", { since: time.format(since.from) }));
      }
      list.replaceChildren(...watches.list().map(rowOf));
      if (at >= 0)
        /** @type {HTMLElement | undefined} */ (
          [...list.querySelectorAll("input, button")][at]
        )?.focus();
    },
  };
}
