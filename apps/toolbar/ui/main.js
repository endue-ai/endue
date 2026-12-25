// The right status panel: a list of drawers, one open at a time. It uses only the public bridge
// API (app.list and app.changed), exactly as a community app with app:manage would.
import { defineUiApp } from "@endue-ai/app-sdk";
// The desk's elements too: <desk-icon> for the drawers' chevrons.
import { errorPanel } from "@endue-ai/ui";
import { drawers } from "./drawers.js";
import { label } from "./words.js";

/** @typedef {import("./drawers.js").Drawer} Drawer */

const scope = /** @type {const} */ ({ permission: "app:manage" });

defineUiApp({
  async mount({ bridge, state, messages }) {
    await messages.ready;
    const { t, onChange } = messages;
    const list = /** @type {HTMLElement} */ (document.getElementById("drawers"));
    /** The open drawer's id; kept by the runtime, so a reload keeps it open. */
    let open = /** @type {{ open?: string | null } | undefined} */ (state.get())?.open ?? null;
    /** What app.list last answered. @type {import("@endue-ai/bridge").AppInfo[]} */
    let apps = [];
    /** @type {Drawer[]} */
    let shown = [];

    const span = (/** @type {string} */ className, /** @type {string} */ text) => {
      const el = document.createElement("span");
      el.className = className;
      el.textContent = text;
      return el;
    };

    const body = (/** @type {Drawer} */ drawer) => {
      const region = document.createElement("div");
      region.id = `drawer-${drawer.id}-body`;
      region.className = "body";
      region.setAttribute("role", "region");
      region.setAttribute("aria-labelledby", `drawer-${drawer.id}`);
      region.hidden = drawer.id !== open;
      if (drawer.note) {
        const note = document.createElement("p");
        note.className = "note";
        note.textContent = drawer.note;
        region.append(note);
      }
      if (drawer.rows.length === 0) {
        const empty = document.createElement("p");
        empty.textContent = drawer.empty;
        region.append(empty);
        return region;
      }
      const rows = document.createElement("ul");
      rows.className = "rows";
      for (const row of drawer.rows) {
        const item = document.createElement("li");
        item.append(
          span("label", row.label),
          " ",
          row.failure
            ? errorPanel(document, { look: "compact", ...row.failure })
            : span("detail", row.detail ?? ""),
        );
        rows.append(item);
      }
      region.append(rows);
      return region;
    };

    const entry = (/** @type {Drawer} */ drawer) => {
      const item = document.createElement("li");
      item.className = "drawer";
      const heading = document.createElement("h2");
      const head = document.createElement("button");
      head.type = "button";
      head.id = `drawer-${drawer.id}`;
      head.className = "desk-row head";
      if (drawer.warning) head.classList.add("warning");
      head.setAttribute("aria-expanded", String(drawer.id === open));
      head.setAttribute("aria-controls", `drawer-${drawer.id}-body`);
      const chevron = document.createElement("desk-icon");
      chevron.className = "chevron";
      chevron.setAttribute("name", "chevron-down");
      chevron.setAttribute("size", "16");
      head.append(span("title", drawer.title), " ", span("summary", drawer.summary));
      // Something needs a look: a dot after the summary's words.
      if (drawer.warning) {
        const dot = span("desk-dot", "");
        dot.dataset.tone = "warning";
        head.append(dot);
      }
      head.append(chevron);
      head.addEventListener("click", () => {
        open = open === drawer.id ? null : drawer.id;
        state.set({ open });
        render();
      });
      heading.append(head);
      item.append(heading, body(drawer));
      return item;
    };

    const render = () => {
      const focused = list.contains(document.activeElement)
        ? /** @type {Element} */ (document.activeElement).id
        : "";
      list.replaceChildren(...shown.map(entry));
      if (focused) document.getElementById(focused)?.focus();
    };

    const draw = () => {
      label(document, t);
      shown = drawers(apps, t);
      render();
    };

    const refresh = async () => {
      ({ apps } = await bridge.call("app.list", { scope }));
      draw();
    };

    bridge.onEvent((event) => {
      if (event.event === "app.changed") void refresh();
    });
    onChange(draw);
    await refresh();
  },
});
